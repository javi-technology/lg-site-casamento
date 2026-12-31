import { createHmac } from 'node:crypto';
import { emulatorFirestore, seedGift } from '../testing/firestore';
import { FakeMercadoPago, recordingLogger } from '../testing/fake-mercadopago';
import { fakeRequest, fakeResponse, type FakeRequestInit } from '../testing/http';
import { FirestoreRateLimiter, FirestoreRsvpRepository } from '../rsvp/firestore-store';
import { giftsAvailable } from '../site/gifts-flag';
import { createRateLimiter } from './rate-limit';
import { reservationIdFor } from '../reservations/store';
import { createHttpApp, WEBHOOK_PATH, type HttpAppDeps } from './app';

// A função `api` consolidada (#18) contra o Firestore do emulador: RSVP, presentes e webhook
// passam pelo mesmo handler, como no Hosting.

const { db, clear, close } = emulatorFirestore('demo-app-spec');

const NOW = new Date('2027-01-10T12:00:00-03:00');
const SECRET = 'segredo-do-webhook-de-teste';
const KEY = '0b6f8a3e-6a0c-4a8e-9a65-1f0d7e1d2c3a';

let mp: FakeMercadoPago;
let log: ReturnType<typeof recordingLogger>;
let app: ReturnType<typeof createHttpApp>;

async function call(init: FakeRequestInit) {
  const { res, out } = fakeResponse();
  await app(fakeRequest(init), res);
  return out;
}

function signed(dataId: string): FakeRequestInit {
  const ts = '1766847600';
  const requestId = 'req-456';
  const v1 = createHmac('sha256', SECRET)
    .update(`id:${dataId};request-id:${requestId};ts:${ts};`)
    .digest('hex');
  return {
    method: 'POST',
    path: `/api${WEBHOOK_PATH}`,
    query: { 'data.id': dataId, type: 'payment' },
    headers: { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': requestId },
    body: { type: 'payment', data: { id: dataId } },
  };
}

/** Status do pedido de pagamento (o catálogo não muda: sem cota, #24). */
async function status() {
  const snap = await db.collection('reservations').doc(reservationIdFor(KEY)).get();
  return snap.get('status') as string | undefined;
}

beforeEach(async () => {
  await clear();
  mp = new FakeMercadoPago();
  log = recordingLogger();
  const deps: HttpAppDeps = {
    rsvp: () => ({
      repo: new FirestoreRsvpRepository(db),
      limiter: new FirestoreRateLimiter(db, { max: 20, windowMs: 60_000, key: 'chave-de-teste' }),
      now: () => NOW,
      newToken: () => 'token-app',
      log: { info: () => undefined, error: () => undefined },
    }),
    gifts: () => ({
      db,
      mercadoPago: () => mp,
      logger: log.logger,
      publicKey: () => 'TEST-public-key',
      notificationUrl: () => `https://lara-e-greg.web.app/api${WEBHOOK_PATH}`,
      now: () => NOW,
      rateLimiter: createRateLimiter({ limit: 100, windowMs: 60_000 }),
      donorFields: { name: true, message: true },
      giftsEnabled: () => giftsAvailable(db),
    }),
    webhook: () => ({
      db,
      mercadoPago: () => mp,
      logger: log.logger,
      secret: () => SECRET,
      now: () => NOW,
    }),
    logger: log.logger,
  };
  app = createHttpApp(deps);
  await seedGift(db, 'ifood');
  await db.doc('config/site').set({ giftsEnabled: true });
});
afterAll(close);

describe('função api consolidada no Firestore', () => {
  it('grava o RSVP em /api/rsvp e lê a sessão em /api/rsvp/session', async () => {
    const saved = await call({
      method: 'POST',
      path: '/api/rsvp',
      body: { name: 'Ana Souza', attending: true, document: '529.982.247-25' },
    });
    const session = await call({
      method: 'POST',
      path: '/api/rsvp/session',
      body: { editToken: 'token-app' },
    });

    expect(saved.statusCode).toBe(200);
    expect(session.body).toEqual({ ok: true, name: 'Ana Souza', attending: true });
  });

  it('lista os presentes, reserva, paga por Pix e o webhook assinado confirma o presente', async () => {
    const list = await call({ path: '/api/presentes' });
    expect(list.statusCode).toBe(200);

    const reserve = await call({
      method: 'POST',
      path: '/api/reservas',
      body: { giftId: 'ifood', clientKey: KEY, name: 'Ana', email: 'ana@example.com' },
    });
    expect(reserve.statusCode).toBe(201);

    const pay = await call({
      method: 'POST',
      path: '/api/pagamentos',
      body: { clientKey: KEY, method: 'pix', payer: { email: 'ana@example.com' } },
    });
    expect(pay.statusCode).toBe(200);
    const id = [...mp.payments.keys()][0] as string;
    expect(mp.createCalls[0]?.body).toMatchObject({
      notification_url: `https://lara-e-greg.web.app/api${WEBHOOK_PATH}`,
    });

    mp.setStatus(id, 'approved');
    const notified = await call(signed(id));

    expect(notified.statusCode).toBe(200);
    expect(await status()).toBe('confirmed');
  });

  it('desligar a flag (#20) bloqueia o site, mas o webhook assinado ainda confirma o pagamento', async () => {
    await call({
      method: 'POST',
      path: '/api/reservas',
      body: { giftId: 'ifood', clientKey: KEY, name: 'Ana', email: 'ana@example.com' },
    });
    await call({
      method: 'POST',
      path: '/api/pagamentos',
      body: { clientKey: KEY, method: 'pix', payer: { email: 'ana@example.com' } },
    });
    const id = [...mp.payments.keys()][0] as string;

    await db.doc('config/site').set({ giftsEnabled: false });
    mp.setStatus(id, 'approved');
    const notified = await call(signed(id));
    const list = await call({ path: '/api/presentes' });

    expect(notified.statusCode).toBe(200);
    expect(await status()).toBe('confirmed');
    expect(list.statusCode).toBe(404);
  });

  it('o webhook continua recusando notificação sem assinatura com a flag desligada', async () => {
    await db.doc('config/site').delete();

    const out = await call({ ...signed('1'), headers: {} });

    expect(out.statusCode).toBe(401);
  });
});
