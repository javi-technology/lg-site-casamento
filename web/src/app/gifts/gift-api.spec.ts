import { TestBed } from '@angular/core/testing';
import { ApiError, FETCH, GiftApi } from './gift-api';

interface Call {
  url: string;
  method: string;
  body: unknown;
  headers: Record<string, string>;
}

function setup(responses: ({ status: number; body: unknown } | 'network')[]) {
  const calls: Call[] = [];
  const fetchFn = (input: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: input instanceof Request ? input.url : input.toString(),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
    });
    const next = responses.shift();
    if (!next || next === 'network') return Promise.reject(new TypeError('Failed to fetch'));
    return Promise.resolve(new Response(JSON.stringify(next.body), { status: next.status }));
  };
  TestBed.configureTestingModule({ providers: [{ provide: FETCH, useValue: fetchFn }] });
  return { api: TestBed.inject(GiftApi), calls };
}

const KEY = '0b6f8a3e-6a0c-4a8e-9a65-1f0d7e1d2c3a';

describe('GiftApi', () => {
  it('lista os presentes em GET /api/presentes', async () => {
    const { api, calls } = setup([{ status: 200, body: { gifts: [{ id: 'tacas' }] } }]);

    const gifts = await api.listGifts();

    expect(calls[0]).toMatchObject({ url: '/api/presentes', method: 'GET' });
    expect(gifts).toEqual([{ id: 'tacas' }]);
  });

  it('lê a configuração do pagamento em GET /api/config', async () => {
    const config = { publicKey: 'TEST-pk', donorFields: { name: true, message: true } };
    const { api, calls } = setup([{ status: 200, body: config }]);

    expect(await api.config()).toEqual(config);
    expect(calls[0]?.url).toBe('/api/config');
  });

  it('reserva com POST e JSON, sem dados na URL', async () => {
    const { api, calls } = setup([{ status: 201, body: { state: 'active' } }]);

    await api.reserve({
      giftId: 'tacas',
      clientKey: KEY,
      name: 'Ana',
      message: '',
      email: 'ana@example.com',
    });

    expect(calls[0]).toMatchObject({
      url: '/api/reservas',
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { giftId: 'tacas', clientKey: KEY, name: 'Ana', message: '', email: 'ana@example.com' },
    });
  });

  it('consulta, cancela e paga pela chave no corpo', async () => {
    const { api, calls } = setup([
      { status: 200, body: { state: 'active' } },
      { status: 200, body: { state: 'cancelled' } },
      { status: 200, body: { state: 'pix_pending' } },
    ]);

    await api.status(KEY);
    await api.cancel(KEY);
    await api.pay({ clientKey: KEY, method: 'pix', payer: { email: 'ana@example.com' } });

    expect(calls.map((c) => [c.url, c.method, c.body])).toEqual([
      ['/api/reservas/status', 'POST', { clientKey: KEY }],
      ['/api/reservas/cancelar', 'POST', { clientKey: KEY }],
      [
        '/api/pagamentos',
        'POST',
        { clientKey: KEY, method: 'pix', payer: { email: 'ana@example.com' } },
      ],
    ]);
  });

  it('transforma resposta de erro em ApiError com o código do servidor', async () => {
    const { api } = setup([{ status: 409, body: { error: 'sold_out' } }]);

    const error = await api.listGifts().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: 'sold_out' });
  });

  it('transforma falha de rede em ApiError "network"', async () => {
    const { api } = setup(['network']);

    await expect(api.status(KEY)).rejects.toMatchObject({ status: 0, code: 'network' });
  });
});
