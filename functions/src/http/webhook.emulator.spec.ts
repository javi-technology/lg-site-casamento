import { createHmac } from 'node:crypto';
import { emulatorFirestore, seedGift } from '../testing/firestore';
import { FakeMercadoPago, recordingLogger } from '../testing/fake-mercadopago';
import { fakeRequest, fakeResponse } from '../testing/http';
import { startPayment } from '../reservations/payments';
import { reserveGift } from '../reservations/store';
import { createWebhookHandler, type WebhookDeps } from './webhook';

const { db, clear, close } = emulatorFirestore('demo-webhook-spec');

const NOW = new Date('2026-12-27T15:00:00.000Z');
const SECRET = 'segredo-do-webhook';
const KEY = '0b6f8a3e-6a0c-4a8e-9a65-1f0d7e1d2c3a';

let mp: FakeMercadoPago;
let deps: WebhookDeps;
let log: ReturnType<typeof recordingLogger>;

function signed(dataId: string, secret = SECRET) {
  const ts = '1766847600';
  const requestId = 'b2c3d4e5-req';
  const v1 = createHmac('sha256', secret)
    .update(`id:${dataId};request-id:${requestId};ts:${ts};`)
    .digest('hex');
  return {
    method: 'POST',
    path: '/',
    query: { 'data.id': dataId, type: 'payment' },
    headers: { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': requestId },
    body: { action: 'payment.updated', type: 'payment', data: { id: dataId } },
  };
}

async function notify(init: ReturnType<typeof signed>) {
  const { res, out } = fakeResponse();
  await createWebhookHandler(deps)(fakeRequest(init), res);
  return out;
}

async function gift() {
  return (await db.collection('gifts').doc('tacas').get()).data();
}

async function pendingPix(): Promise<string> {
  await reserveGift(
    db,
    {
      giftId: 'tacas',
      clientKey: KEY,
      donor: { name: 'Ana', message: '', email: 'ana@example.com' },
    },
    NOW,
  );
  await startPayment(
    { db, mp, logger: log.logger },
    { clientKey: KEY, method: 'pix', payer: { email: 'ana@example.com' } },
    NOW,
  );
  return [...mp.payments.keys()][0] as string;
}

beforeEach(async () => {
  await clear();
  mp = new FakeMercadoPago();
  log = recordingLogger();
  deps = { db, mercadoPago: () => mp, logger: log.logger, secret: () => SECRET, now: () => NOW };
  await seedGift(db, 'tacas', { quantityTotal: 1 });
});
afterAll(close);

describe('webhook do Mercado Pago', () => {
  it('com assinatura válida, consulta o pagamento na API e baixa a cota', async () => {
    const id = await pendingPix();
    mp.setStatus(id, 'approved');

    const out = await notify(signed(id));

    expect(out.statusCode).toBe(200);
    expect(await gift()).toMatchObject({ quantityRemaining: 0, quantityReserved: 0 });
  });

  it('confia só na consulta à API, não no corpo da notificação', async () => {
    const id = await pendingPix();
    const forged = signed(id);
    forged.body = { action: 'payment.updated', type: 'payment', data: { id } };

    await notify(forged);

    expect(await gift()).toMatchObject({ quantityRemaining: 1, quantityReserved: 1 });
  });

  it('com assinatura inválida responde 401 e nada muda', async () => {
    const id = await pendingPix();
    mp.setStatus(id, 'approved');
    const before = JSON.stringify(await gift());
    const getPayment = vi.spyOn(mp, 'getPayment');

    const out = await notify(signed(id, 'segredo-errado'));

    expect(out.statusCode).toBe(401);
    expect(getPayment).not.toHaveBeenCalled();
    expect(JSON.stringify(await gift())).toBe(before);
  });

  it('sem cabeçalho de assinatura responde 401', async () => {
    const id = await pendingPix();
    const init = signed(id);
    init.headers = { 'x-signature': '', 'x-request-id': 'x' };

    expect((await notify(init)).statusCode).toBe(401);
  });

  it('assinatura de outro pagamento não vale para este', async () => {
    const id = await pendingPix();
    mp.setStatus(id, 'approved');
    const init = signed('111');
    init.query['data.id'] = id;

    expect((await notify(init)).statusCode).toBe(401);
    expect(await gift()).toMatchObject({ quantityRemaining: 1 });
  });

  it('ignora com 200 notificações que não são de pagamento', async () => {
    const init = signed('123');
    init.query.type = 'merchant_order';
    const getPayment = vi.spyOn(mp, 'getPayment');

    const out = await notify(init);

    expect(out.statusCode).toBe(200);
    expect(getPayment).not.toHaveBeenCalled();
  });

  it('responde 500 quando o Mercado Pago não responde, para receber de novo', async () => {
    const id = await pendingPix();
    vi.spyOn(mp, 'getPayment').mockRejectedValueOnce(new Error('rede'));

    expect((await notify(signed(id))).statusCode).toBe(500);
  });

  it('recusa métodos diferentes de POST', async () => {
    const out = await notify({ ...signed('1'), method: 'GET' });

    expect(out.statusCode).toBe(405);
  });

  it('aceita o id no corpo quando a URL não traz data.id', async () => {
    const id = await pendingPix();
    mp.setStatus(id, 'approved');
    const init = signed(id);
    init.query = { 'data.id': '', type: '' };

    const out = await notify({ ...init, query: {} as never });

    expect(out.statusCode).toBe(200);
    expect(await gift()).toMatchObject({ quantityRemaining: 0 });
  });
});
