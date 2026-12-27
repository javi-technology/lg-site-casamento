import { emulatorFirestore, seedGift } from '../testing/firestore';
import { FakeMercadoPago, recordingLogger } from '../testing/fake-mercadopago';
import { fakeRequest, fakeResponse, type FakeRequestInit } from '../testing/http';
import { createRateLimiter } from './rate-limit';
import { createApiHandler, type ApiDeps } from './api';

const { db, clear, close } = emulatorFirestore('demo-api-spec');

const NOW = new Date('2026-12-27T15:00:00.000Z');
const KEY = '0b6f8a3e-6a0c-4a8e-9a65-1f0d7e1d2c3a';
const KEY_B = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';

let mp: FakeMercadoPago;
let log: ReturnType<typeof recordingLogger>;
let deps: ApiDeps;

async function call(init: FakeRequestInit) {
  const handler = createApiHandler(deps);
  const { res, out } = fakeResponse();
  await handler(fakeRequest(init), res);
  return out;
}

const reservation = (over: Record<string, unknown> = {}) => ({
  method: 'POST',
  path: '/api/reservas',
  body: {
    giftId: 'tacas',
    clientKey: KEY,
    name: 'Ana',
    message: 'Felicidades!',
    email: 'ana@example.com',
    ...over,
  },
});

beforeEach(async () => {
  await clear();
  mp = new FakeMercadoPago();
  log = recordingLogger();
  deps = {
    db,
    mercadoPago: () => mp,
    logger: log.logger,
    publicKey: () => 'TEST-public-key',
    notificationUrl: () => 'https://exemplo.test/webhook',
    now: () => NOW,
    rateLimiter: createRateLimiter({ limit: 100, windowMs: 60_000 }),
    donorFields: { name: true, message: true },
  };
  await seedGift(db, 'tacas', { quantityTotal: 2 });
});
afterAll(close);

describe('GET /api/presentes', () => {
  it('lista os presentes sem cache', async () => {
    const out = await call({ path: '/api/presentes' });

    expect(out.statusCode).toBe(200);
    expect(out.headers['cache-control']).toBe('no-store');
    expect(out.body).toEqual({
      gifts: [expect.objectContaining({ id: 'tacas', priceCents: 12000, quantityAvailable: 2 })],
    });
  });

  it('também responde sem o prefixo /api (função chamada direto)', async () => {
    const out = await call({ path: '/presentes' });

    expect(out.statusCode).toBe(200);
  });
});

describe('GET /api/config', () => {
  it('entrega a public key, os campos ligados e as durações da reserva e do Pix', async () => {
    deps.donorFields = { name: true, message: false };

    const out = await call({ path: '/api/config' });

    expect(out.body).toEqual({
      publicKey: 'TEST-public-key',
      donorFields: { name: true, message: false },
      durations: { reservationMinutes: 15, pixMinutes: 31 },
    });
  });
});

describe('POST /api/reservas', () => {
  it('cria a reserva e responde 201 com o estado', async () => {
    const out = await call(reservation());

    expect(out.statusCode).toBe(201);
    expect(out.body).toMatchObject({ state: 'active', gift: { id: 'tacas' } });
  });

  it.each([
    ['sem e-mail', { email: undefined }],
    ['e-mail inválido', { email: 'ana' }],
    ['sem nome', { name: '   ' }],
    ['nome longo demais', { name: 'a'.repeat(81) }],
    ['mensagem com mais de 200 caracteres', { message: 'a'.repeat(201) }],
    ['chave que não é UUID', { clientKey: 'abc' }],
    ['id de presente com barra', { giftId: '../x' }],
  ])('recusa %s com 400, sem ecoar a entrada', async (_caso, over) => {
    const out = await call(reservation(over));

    expect(out.statusCode).toBe(400);
    expect(out.body).toEqual({ error: 'invalid_request' });
  });

  it('aceita mensagem de exatamente 200 caracteres e sem mensagem', async () => {
    expect((await call(reservation({ message: 'a'.repeat(200) }))).statusCode).toBe(201);
    expect((await call(reservation({ clientKey: KEY_B, message: undefined }))).statusCode).toBe(
      201,
    );
  });

  it('com o campo nome desligado na configuração, não exige nome nem guarda mensagem', async () => {
    deps.donorFields = { name: false, message: false };

    const out = await call(reservation({ name: undefined, message: 'oi' }));

    expect(out.statusCode).toBe(201);
    expect(out.body).toMatchObject({ donor: { name: '', message: '' } });
  });

  it('responde 409 com o motivo quando o que resta está reservado ou esgotado', async () => {
    await seedGift(db, 'tacas', { quantityTotal: 1 });
    await call(reservation());

    const reserved = await call(reservation({ clientKey: KEY_B }));
    await seedGift(db, 'tacas', { quantityTotal: 1, quantityRemaining: 0 });
    const soldOut = await call(reservation({ clientKey: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' }));

    expect(reserved).toMatchObject({ statusCode: 409, body: { error: 'reserved_by_other' } });
    expect(soldOut).toMatchObject({ statusCode: 409, body: { error: 'sold_out' } });
  });

  it('responde 404 para presente que não existe', async () => {
    const out = await call(reservation({ giftId: 'nada' }));

    expect(out).toMatchObject({ statusCode: 404, body: { error: 'gift_not_found' } });
  });

  it('limita reservas por IP com 429', async () => {
    deps.rateLimiter = createRateLimiter({ limit: 1, windowMs: 60_000 });

    await call(reservation());
    const out = await call(reservation({ clientKey: KEY_B }));

    expect(out).toMatchObject({ statusCode: 429, body: { error: 'rate_limited' } });
  });

  it('limita a consulta de estado e o cancelamento por IP, cada um na sua janela', async () => {
    deps.rateLimiter = createRateLimiter({
      limit: 100,
      windowMs: 60_000,
      routes: { status: { limit: 1, windowMs: 60_000 }, cancelar: { limit: 1, windowMs: 60_000 } },
    });
    await call(reservation());
    const status = () =>
      call({ method: 'POST', path: '/api/reservas/status', body: { clientKey: KEY } });
    const cancel = () =>
      call({ method: 'POST', path: '/api/reservas/cancelar', body: { clientKey: KEY } });

    expect((await status()).statusCode).toBe(200);
    expect(await status()).toMatchObject({ statusCode: 429, body: { error: 'rate_limited' } });
    expect((await cancel()).statusCode).toBe(200);
    expect(await cancel()).toMatchObject({ statusCode: 429, body: { error: 'rate_limited' } });
  });

  it('não deixa um x-forwarded-for forjado no primeiro item escapar do limite', async () => {
    deps.rateLimiter = createRateLimiter({ limit: 1, windowMs: 60_000 });

    await call({ ...reservation(), headers: { 'x-forwarded-for': '1.1.1.1, 198.51.100.7' } });
    const forged = await call({
      ...reservation({ clientKey: KEY_B }),
      headers: { 'x-forwarded-for': '2.2.2.2, 198.51.100.7' },
    });

    expect(forged).toMatchObject({ statusCode: 429, body: { error: 'rate_limited' } });
  });

  it('conta pelo fastly-client-ip, mesmo com x-forwarded-for diferente', async () => {
    deps.rateLimiter = createRateLimiter({ limit: 1, windowMs: 60_000 });

    await call({
      ...reservation(),
      headers: { 'fastly-client-ip': '198.51.100.7', 'x-forwarded-for': '1.1.1.1' },
    });
    const forged = await call({
      ...reservation({ clientKey: KEY_B }),
      headers: { 'fastly-client-ip': '198.51.100.7', 'x-forwarded-for': '2.2.2.2' },
    });
    const other = await call({
      ...reservation({ clientKey: KEY_B }),
      headers: { 'fastly-client-ip': '198.51.100.8' },
    });

    expect(forged.statusCode).toBe(429);
    expect(other.statusCode).toBe(201);
  });
});

describe('POST /api/reservas/status e /cancelar', () => {
  it('devolve o estado da reserva pela chave', async () => {
    await call(reservation());

    const out = await call({
      method: 'POST',
      path: '/api/reservas/status',
      body: { clientKey: KEY },
    });

    expect(out).toMatchObject({ statusCode: 200, body: { state: 'active' } });
  });

  it('só quem tem a chave vê a reserva: outra chave recebe 404, sem dados', async () => {
    await call(reservation());

    const out = await call({
      method: 'POST',
      path: '/api/reservas/status',
      body: { clientKey: KEY_B },
    });

    expect(out).toEqual(
      expect.objectContaining({ statusCode: 404, body: { error: 'reservation_not_found' } }),
    );
  });

  it('responde 404 para chave desconhecida', async () => {
    const out = await call({
      method: 'POST',
      path: '/api/reservas/status',
      body: { clientKey: KEY },
    });

    expect(out).toMatchObject({ statusCode: 404, body: { error: 'reservation_not_found' } });
  });

  it('cancela a reserva', async () => {
    await call(reservation());

    const out = await call({
      method: 'POST',
      path: '/api/reservas/cancelar',
      body: { clientKey: KEY },
    });

    expect(out).toMatchObject({ statusCode: 200, body: { state: 'cancelled' } });
  });
});

describe('POST /api/pagamentos', () => {
  const pixBody = {
    clientKey: KEY,
    method: 'pix',
    payer: { email: 'ana@example.com', identification: { type: 'CPF', number: '12345678909' } },
  };

  it('cobra sempre o valor do servidor, ignorando valor vindo do navegador', async () => {
    await call(reservation());

    const out = await call({
      method: 'POST',
      path: '/api/pagamentos',
      body: { ...pixBody, transaction_amount: 1, amount: 1, amountCents: 100 },
    });

    expect(out).toMatchObject({ statusCode: 200, body: { state: 'pix_pending' } });
    expect(mp.createCalls[0]?.body['transaction_amount']).toBe(120);
    expect(mp.createCalls[0]?.body['notification_url']).toBe('https://exemplo.test/webhook');
  });

  it('cobra cartão com o token do Brick', async () => {
    await call(reservation());

    const out = await call({
      method: 'POST',
      path: '/api/pagamentos',
      body: {
        clientKey: KEY,
        method: 'card',
        card: {
          token: 'ff8080814c11e237014c1ff593b57b4d',
          paymentMethodId: 'master',
          issuerId: '24',
        },
        payer: { email: 'ana@example.com', identification: { type: 'CPF', number: '12345678909' } },
      },
    });

    expect(out).toMatchObject({ statusCode: 200, body: { state: 'approved' } });
  });

  it.each([
    ['meio de pagamento desconhecido', { ...pixBody, method: 'boleto' }],
    ['cartão sem token', { clientKey: KEY, method: 'card', card: { paymentMethodId: 'visa' } }],
    ['CPF com letras', { ...pixBody, payer: { identification: { type: 'CPF', number: 'abc' } } }],
  ])('recusa %s com 400', async (_caso, body) => {
    await call(reservation());

    const out = await call({ method: 'POST', path: '/api/pagamentos', body });

    expect(out).toMatchObject({ statusCode: 400, body: { error: 'invalid_request' } });
    expect(mp.createCalls).toHaveLength(0);
  });

  it('limita pagamentos por IP com 429', async () => {
    deps.rateLimiter = createRateLimiter({ limit: 1, windowMs: 60_000 });
    await call({ ...reservation(), ip: '198.51.100.1' });

    const first = await call({ method: 'POST', path: '/api/pagamentos', body: pixBody });
    const second = await call({ method: 'POST', path: '/api/pagamentos', body: pixBody });

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(429);
  });
});

describe('rotas e erros', () => {
  it('responde 404 para rota desconhecida e 405 para método errado', async () => {
    expect((await call({ path: '/api/nada' })).statusCode).toBe(404);
    expect((await call({ method: 'DELETE', path: '/api/presentes' })).statusCode).toBe(405);
  });

  it('responde 500 sem detalhes quando algo quebra', async () => {
    deps.publicKey = () => {
      throw new Error('segredo ausente ana@example.com');
    };

    const out = await call({ path: '/api/config' });

    expect(out).toMatchObject({ statusCode: 500, body: { error: 'internal' } });
    expect(log.dump()).not.toContain('ana@example.com');
  });

  it('nunca registra dados pessoais nos logs', async () => {
    await call(reservation());
    await call({ method: 'POST', path: '/api/reservas', body: { email: 'ana@example.com' } });
    await call({
      method: 'POST',
      path: '/api/pagamentos',
      body: {
        clientKey: KEY,
        method: 'pix',
        payer: { identification: { type: 'CPF', number: '12345678909' } },
      },
    });

    const logs = log.dump();
    for (const secret of ['ana@example.com', '12345678909', 'Felicidades', KEY]) {
      expect(logs).not.toContain(secret);
    }
  });
});
