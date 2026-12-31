import { createHmac } from 'node:crypto';
import { emulatorFirestore, seedGift } from '../testing/firestore';
import { FakeMercadoPago, recordingLogger } from '../testing/fake-mercadopago';
import { fakeRequest, fakeResponse } from '../testing/http';
import { startPayment } from '../reservations/payments';
import { reservationIdFor, reserveGift } from '../reservations/store';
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

/** Status do pedido de pagamento (o catálogo não muda: sem cota, #24). */
async function status() {
  const snap = await db.collection('reservations').doc(reservationIdFor(KEY)).get();
  return snap.get('status') as string | undefined;
}

async function pendingPix(): Promise<string> {
  await reserveGift(
    db,
    {
      giftId: 'ifood',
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
  await seedGift(db, 'ifood');
});
afterAll(close);

describe('webhook do Mercado Pago', () => {
  it('com assinatura válida, consulta o pagamento na API e confirma o presente', async () => {
    const id = await pendingPix();
    mp.setStatus(id, 'approved');

    const out = await notify(signed(id));

    expect(out.statusCode).toBe(200);
    expect(await status()).toBe('confirmed');
  });

  it('confia só na consulta à API, não no corpo da notificação', async () => {
    const id = await pendingPix();
    const forged = signed(id);
    forged.body = { action: 'payment.updated', type: 'payment', data: { id } };

    await notify(forged);

    expect(await status()).toBe('active');
  });

  it('com assinatura inválida responde 401 e nada muda', async () => {
    const id = await pendingPix();
    mp.setStatus(id, 'approved');
    const before = await status();
    const getPayment = vi.spyOn(mp, 'getPayment');

    const out = await notify(signed(id, 'segredo-errado'));

    expect(out.statusCode).toBe(401);
    expect(getPayment).not.toHaveBeenCalled();
    expect(await status()).toBe(before);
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
    expect(await status()).toBe('active');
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
    expect(await status()).toBe('confirmed');
  });

  it('notificações repetidas do mesmo aprovado confirmam uma vez só', async () => {
    const id = await pendingPix();
    mp.setStatus(id, 'approved');

    const outs = [await notify(signed(id)), await notify(signed(id)), await notify(signed(id))];

    expect(outs.map((o) => o.statusCode)).toEqual([200, 200, 200]);
    expect(await status()).toBe('confirmed');
    const outcomes = log.lines
      .filter((line) => line[0] === 'pagamento aplicado')
      .map((line) => (line[1] as { outcome: string }).outcome);
    expect(outcomes).toEqual(['updated', 'confirmed', 'unchanged', 'unchanged']);
  });

  it('reembolso feito no Mercado Pago marca o presente confirmado como devolvido', async () => {
    const id = await pendingPix();
    mp.setStatus(id, 'approved');
    await notify(signed(id));
    mp.setStatus(id, 'refunded');

    const out = await notify(signed(id));

    expect(out.statusCode).toBe(200);
    expect(await status()).toBe('refunded');
  });

  it('contestação concluída (charged_back) marca como devolvido; repetir não muda nada', async () => {
    const id = await pendingPix();
    mp.setStatus(id, 'approved');
    await notify(signed(id));
    mp.setStatus(id, 'charged_back');

    await notify(signed(id));
    await notify(signed(id));

    expect(await status()).toBe('refunded');
  });
});
