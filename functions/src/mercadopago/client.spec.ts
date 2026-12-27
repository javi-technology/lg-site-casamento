import {
  MercadoPagoRequestError,
  MercadoPagoUnavailableError,
  createMercadoPagoClient,
} from './client';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function fakeFetch(responses: { status: number; body: unknown }[]) {
  const calls: Call[] = [];
  const fetchFn = ((input: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: input instanceof Request ? input.url : input.toString(),
      method: init?.method ?? 'GET',
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    const next = responses.shift();
    if (!next) return Promise.reject(new TypeError('fetch failed'));
    return Promise.resolve(new Response(JSON.stringify(next.body), { status: next.status }));
  }) as typeof fetch;
  return { fetchFn, calls };
}

const pixResponse = {
  id: 1234567890,
  status: 'pending',
  status_detail: 'pending_waiting_transfer',
  external_reference: 'res-1',
  transaction_amount: 120,
  payment_method_id: 'pix',
  date_of_expiration: '2026-12-27T18:30:00.000-03:00',
  payer: { email: 'ana@example.com', identification: { type: 'CPF', number: '12345678909' } },
  point_of_interaction: {
    transaction_data: { qr_code: '000201pix', qr_code_base64: 'iVBORw0KGgo=' },
  },
};

describe('cliente do Mercado Pago', () => {
  it('cria o pagamento com o token de acesso e a chave de idempotência', async () => {
    const { fetchFn, calls } = fakeFetch([{ status: 201, body: pixResponse }]);
    const client = createMercadoPagoClient({ accessToken: 'TEST-token', fetchFn });

    const payment = await client.createPayment({ transaction_amount: 120 }, 'res-1-1');

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://api.mercadopago.com/v1/payments');
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.headers['authorization']).toBe('Bearer TEST-token');
    expect(calls[0]?.headers['x-idempotency-key']).toBe('res-1-1');
    expect(calls[0]?.body).toEqual({ transaction_amount: 120 });
    expect(payment).toEqual({
      id: '1234567890',
      status: 'pending',
      statusDetail: 'pending_waiting_transfer',
      externalReference: 'res-1',
      amountCents: 12000,
      paymentMethodId: 'pix',
      dateOfExpiration: '2026-12-27T18:30:00.000-03:00',
      pix: { qrCode: '000201pix', qrCodeBase64: 'iVBORw0KGgo=' },
    });
  });

  it('não devolve dados do pagador na forma normalizada', async () => {
    const { fetchFn } = fakeFetch([{ status: 200, body: pixResponse }]);
    const client = createMercadoPagoClient({ accessToken: 't', fetchFn });

    const payment = await client.getPayment('1234567890');

    expect(JSON.stringify(payment)).not.toContain('ana@example.com');
    expect(JSON.stringify(payment)).not.toContain('12345678909');
  });

  it('consulta o pagamento pelo id', async () => {
    const { fetchFn, calls } = fakeFetch([
      { status: 200, body: { ...pixResponse, status: 'approved' } },
    ]);
    const client = createMercadoPagoClient({ accessToken: 't', fetchFn });

    const payment = await client.getPayment('1234567890');

    expect(calls[0]?.url).toBe('https://api.mercadopago.com/v1/payments/1234567890');
    expect(calls[0]?.method).toBe('GET');
    expect(payment.status).toBe('approved');
  });

  it('procura pagamentos pela referência externa', async () => {
    const { fetchFn, calls } = fakeFetch([{ status: 200, body: { results: [pixResponse] } }]);
    const client = createMercadoPagoClient({ accessToken: 't', fetchFn });

    const payments = await client.searchByExternalReference('res-1');

    expect(calls[0]?.url).toBe(
      'https://api.mercadopago.com/v1/payments/search?external_reference=res-1&sort=date_created&criteria=desc',
    );
    expect(payments.map((p) => p.id)).toEqual(['1234567890']);
  });

  it('estorna o valor total com chave de idempotência própria', async () => {
    const { fetchFn, calls } = fakeFetch([{ status: 201, body: { id: 77, status: 'approved' } }]);
    const client = createMercadoPagoClient({ accessToken: 't', fetchFn });

    const refund = await client.refundPayment('1234567890', 'refund-1234567890');

    expect(calls[0]?.url).toBe('https://api.mercadopago.com/v1/payments/1234567890/refunds');
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.headers['x-idempotency-key']).toBe('refund-1234567890');
    expect(calls[0]?.headers['x-render-in-process-refunds']).toBe('true');
    expect(calls[0]?.body).toEqual({});
    expect(refund).toEqual({ id: '77', status: 'approved' });
  });

  it('cancela um pagamento pendente', async () => {
    const { fetchFn, calls } = fakeFetch([
      { status: 200, body: { ...pixResponse, status: 'cancelled' } },
    ]);
    const client = createMercadoPagoClient({ accessToken: 't', fetchFn });

    const payment = await client.cancelPayment('1234567890');

    expect(calls[0]?.url).toBe('https://api.mercadopago.com/v1/payments/1234567890');
    expect(calls[0]?.method).toBe('PUT');
    expect(calls[0]?.body).toEqual({ status: 'cancelled' });
    expect(payment.status).toBe('cancelled');
  });

  it('transforma 4xx em erro de requisição, sem copiar o corpo da resposta', async () => {
    const { fetchFn } = fakeFetch([
      { status: 400, body: { message: 'invalid cpf 12345678909', cause: [{ code: 2067 }] } },
    ]);
    const client = createMercadoPagoClient({ accessToken: 't', fetchFn });

    const error = await client.createPayment({}, 'k').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(MercadoPagoRequestError);
    expect((error as MercadoPagoRequestError).status).toBe(400);
    expect((error as Error).message).not.toContain('12345678909');
  });

  it('transforma 5xx e falha de rede em indisponibilidade', async () => {
    const server = fakeFetch([{ status: 502, body: {} }]);
    const network = fakeFetch([]);

    await expect(
      createMercadoPagoClient({ accessToken: 't', fetchFn: server.fetchFn }).getPayment('1'),
    ).rejects.toBeInstanceOf(MercadoPagoUnavailableError);
    await expect(
      createMercadoPagoClient({ accessToken: 't', fetchFn: network.fetchFn }).getPayment('1'),
    ).rejects.toBeInstanceOf(MercadoPagoUnavailableError);
  });

  it('recusa id de pagamento que não é numérico', async () => {
    const { fetchFn, calls } = fakeFetch([]);
    const client = createMercadoPagoClient({ accessToken: 't', fetchFn });

    await expect(client.getPayment('../users')).rejects.toBeInstanceOf(MercadoPagoRequestError);
    expect(calls).toHaveLength(0);
  });
});
