import { emulatorFirestore, seedGift } from '../testing/firestore';
import { FakeMercadoPago, recordingLogger } from '../testing/fake-mercadopago';
import { TIMEOUT_MS } from '../mercadopago/client';
import {
  CREATE_HOLD_MS,
  RECONCILE_AFTER_MS,
  applyPaymentUpdate,
  cancelWithPayment,
  refreshReservation,
  startPayment,
  type PaymentDeps,
  type PaymentInput,
} from './payments';
import { expireReservations, getReservation, reservationIdFor, reserveGift } from './store';

const { db, clear, close } = emulatorFirestore('demo-payments-spec');

const NOW = new Date('2026-12-27T15:00:00.000Z');
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);
const donor = { name: 'Ana', message: 'Felicidades!', email: 'ana@example.com' };
const KEY_A = '0b6f8a3e-6a0c-4a8e-9a65-1f0d7e1d2c3a';
const KEY_B = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
const CPF = '12345678909';
const CARD_TOKEN = 'ff8080814c11e237014c1ff593b57b4d';

let mp: FakeMercadoPago;
let log: ReturnType<typeof recordingLogger>;
let deps: PaymentDeps;

const pix = (clientKey = KEY_A): PaymentInput => ({
  clientKey,
  method: 'pix',
  payer: { email: 'ana@example.com', identification: { type: 'CPF', number: CPF } },
});
const card = (clientKey = KEY_A): PaymentInput => ({
  clientKey,
  method: 'card',
  card: { token: CARD_TOKEN, paymentMethodId: 'visa', issuerId: '25' },
  payer: { email: 'ana@example.com', identification: { type: 'CPF', number: CPF } },
});

async function gift(id = 'tacas') {
  return (await db.collection('gifts').doc(id).get()).data() as Record<string, unknown>;
}

async function reserve(clientKey = KEY_A, at = NOW) {
  return reserveGift(db, { giftId: 'tacas', clientKey, donor }, at);
}

async function allStoredData(): Promise<string> {
  const out: unknown[] = [];
  for (const name of ['gifts', 'reservations', 'donors', 'refunds']) {
    const snap = await db.collection(name).get();
    out.push(...snap.docs.map((d) => d.data()));
  }
  return JSON.stringify(out);
}

beforeEach(async () => {
  await clear();
  mp = new FakeMercadoPago();
  log = recordingLogger();
  deps = { db, mp, logger: log.logger, notificationUrl: 'https://exemplo.test/webhook' };
  await seedGift(db, 'tacas', { quantityTotal: 1 });
});
afterAll(close);

describe('startPayment com Pix', () => {
  it('cria o Pix com o valor do servidor, a referência da reserva e a chave de idempotência', async () => {
    await reserve();

    const view = await startPayment(deps, pix(), minutes(1));

    expect(mp.createCalls).toHaveLength(1);
    const call = mp.createCalls[0];
    expect(call?.idempotencyKey).toBe(`${reservationIdFor(KEY_A)}-1`);
    expect(call?.body).toMatchObject({
      transaction_amount: 120,
      payment_method_id: 'pix',
      external_reference: reservationIdFor(KEY_A),
      notification_url: 'https://exemplo.test/webhook',
      description: 'Presente: Par de taças',
      payer: { email: 'ana@example.com', identification: { type: 'CPF', number: CPF } },
    });
    expect(view.state).toBe('pix_pending');
    expect(view.pix?.qrCode).toMatch(/^00020126pix/);
  });

  it('faz o Pix vencer junto com a reserva, estendida ao mínimo de 30 minutos do Mercado Pago', async () => {
    await reserve();

    const view = await startPayment(deps, pix(), minutes(1));

    const expiration = mp.createCalls[0]?.body['date_of_expiration'];
    expect(expiration).toBe('2026-12-27T15:32:00.000+00:00');
    expect(view.pix?.expiresAt).toBe(minutes(32).toISOString());
    expect(view.expiresAt).toBe(minutes(32).toISOString());
  });

  it('mantém a cota segura enquanto o Pix não vence, mesmo depois dos 15 minutos', async () => {
    await reserve();
    await startPayment(deps, pix(), minutes(1));

    expect(await expireReservations(db, minutes(20))).toBe(0);
    expect(await gift()).toMatchObject({ quantityReserved: 1 });
    expect(await expireReservations(db, minutes(33))).toBe(1);
  });

  it('não cria um segundo Pix enquanto o primeiro vale', async () => {
    await reserve();

    await startPayment(deps, pix(), minutes(1));
    const again = await startPayment(deps, pix(), minutes(2));

    expect(mp.createCalls).toHaveLength(1);
    expect(again.state).toBe('pix_pending');
  });
});

describe('startPayment com cartão', () => {
  it('cobra à vista, com o token do navegador e o valor da reserva', async () => {
    await reserve();

    await startPayment(deps, card(), minutes(1));

    expect(mp.createCalls[0]?.body).toMatchObject({
      transaction_amount: 120,
      token: CARD_TOKEN,
      installments: 1,
      payment_method_id: 'visa',
      issuer_id: 25,
      external_reference: reservationIdFor(KEY_A),
    });
  });

  it('aprovado na hora: baixa a cota e fecha a reserva', async () => {
    await reserve();

    const view = await startPayment(deps, card(), minutes(1));

    expect(view.state).toBe('approved');
    expect(await gift()).toMatchObject({ quantityRemaining: 0, quantityReserved: 0 });
  });

  it('recusado: mantém a reserva e aceita nova tentativa com outra chave de idempotência', async () => {
    await reserve();
    mp.willCreate({ status: 'rejected', statusDetail: 'cc_rejected_other_reason' });

    const rejected = await startPayment(deps, card(), minutes(1));
    const retry = await startPayment(deps, card(), minutes(2));

    expect(rejected).toMatchObject({ state: 'active', lastResult: 'rejected' });
    expect(rejected.expiresAt).toBe(minutes(15).toISOString());
    expect(mp.createCalls.map((c) => c.idempotencyKey)).toEqual([
      `${reservationIdFor(KEY_A)}-1`,
      `${reservationIdFor(KEY_A)}-2`,
    ]);
    expect(retry.state).toBe('approved');
  });

  it('dados recusados pelo Mercado Pago (4xx) contam como recusa', async () => {
    await reserve();
    mp.willCreate({ error: 'request' });

    const view = await startPayment(deps, card(), minutes(1));

    expect(view).toMatchObject({ state: 'active', lastResult: 'rejected' });
  });

  it('em análise: some a opção de pagar e a cota fica segura depois do prazo', async () => {
    await reserve();
    mp.willCreate({ status: 'in_process' });

    const view = await startPayment(deps, card(), minutes(1));

    expect(view).toMatchObject({ state: 'in_process', expiresAt: null });
    expect(await expireReservations(db, minutes(120))).toBe(0);
    expect(await gift()).toMatchObject({ quantityReserved: 1 });
  });

  it('falha de rede: fica "processando" e não deixa pagar de novo', async () => {
    await reserve();
    mp.willCreate({ error: 'unavailable' });

    const view = await startPayment(deps, card(), minutes(1));
    const again = await startPayment(deps, card(), minutes(1));

    expect(view.state).toBe('processing');
    expect(again.state).toBe('processing');
    expect(mp.createCalls).toHaveLength(1);
  });
});

describe('startPayment fora do prazo', () => {
  it('não cobra reserva vencida', async () => {
    await reserve();

    const view = await startPayment(deps, pix(), minutes(15));

    expect(view.state).toBe('expired');
    expect(mp.createCalls).toHaveLength(0);
  });

  it('dá "não encontrada" para chave desconhecida', async () => {
    await expect(startPayment(deps, pix(), NOW)).rejects.toMatchObject({
      code: 'reservation_not_found',
    });
  });
});

describe('criação em voo perto do fim da reserva', () => {
  const at = (min: number, sec: number) => new Date(NOW.getTime() + (min * 60 + sec) * 1000);

  /** O Mercado Pago criou o Pix, mas a resposta se perdeu (timeout). */
  async function lostPix(when: Date) {
    mp.willCreate({ error: 'unavailable' });
    const view = await startPayment(deps, pix(), when);
    await mp.createPayment(
      {
        external_reference: reservationIdFor(KEY_A),
        transaction_amount: 120,
        payment_method_id: 'pix',
        date_of_expiration: new Date(when.getTime() + 31 * 60_000)
          .toISOString()
          .replace('Z', '+00:00'),
      },
      'resposta-perdida',
    );
    return view;
  }

  it('segura a cota por mais tempo que o timeout do Mercado Pago somado à conferência', () => {
    expect(CREATE_HOLD_MS).toBeGreaterThan(TIMEOUT_MS + RECONCILE_AFTER_MS);
  });

  it('o job de expiração não solta a cota com a criação em voo', async () => {
    await reserve();
    await lostPix(at(14, 55));

    expect(await expireReservations(db, at(15, 1))).toBe(0);
    expect(await gift()).toMatchObject({ quantityReserved: 1 });
  });

  it('outra reserva não solta a cota com a criação em voo (liberação preguiçosa)', async () => {
    await reserve();
    await lostPix(at(14, 55));

    await expect(reserve(KEY_B, at(15, 1))).rejects.toMatchObject({ code: 'reserved_by_other' });
  });

  it('a conferência acha o Pix perdido depois dos 15 minutos e mantém a cota até ele vencer', async () => {
    await reserve();
    await lostPix(at(14, 55));
    await expireReservations(db, at(15, 1));

    const view = await refreshReservation(deps, KEY_A, at(15, 30));

    expect(view?.state).toBe('pix_pending');
    expect(await expireReservations(db, at(20, 0))).toBe(0);
    expect(await gift()).toMatchObject({ quantityReserved: 1 });
  });

  it('se a conferência não acha nada depois do prazo, solta a cota', async () => {
    await reserve();
    mp.willCreate({ error: 'unavailable' });
    await startPayment(deps, card(), at(14, 55));

    const view = await refreshReservation(deps, KEY_A, at(15, 30));

    expect(view?.state).toBe('expired');
    expect(await gift()).toMatchObject({ quantityReserved: 0 });
  });

  it('se o Mercado Pago recusa o pedido dentro do prazo, a reserva volta ao fim original', async () => {
    await reserve();
    mp.willCreate({ error: 'request' });

    const view = await startPayment(deps, card(), at(14, 0));

    expect(view).toMatchObject({ state: 'active', expiresAt: minutes(15).toISOString() });
  });
});

describe('applyPaymentUpdate confere o valor', () => {
  it('não confirma aprovado com valor diferente da reserva e registra só ids e centavos', async () => {
    await reserve();
    const forged = await mp.createPayment(
      {
        external_reference: reservationIdFor(KEY_A),
        transaction_amount: 1,
        payment_method_id: 'visa',
      },
      'valor-errado',
    );

    const outcome = await applyPaymentUpdate(deps, forged, minutes(2));

    expect(outcome).not.toBe('confirmed');
    expect(await gift()).toMatchObject({ quantityRemaining: 1, quantityReserved: 1 });
    expect((await getReservation(db, KEY_A, minutes(2)))?.state).toBe('active');
    const warn = log.lines.find((line) => line[0] === 'valor do pagamento diverge da reserva');
    expect(warn?.[1]).toEqual({
      reservationId: reservationIdFor(KEY_A),
      paymentId: forged.id,
      expectedCents: 12000,
      receivedCents: 100,
    });
    expect(log.dump()).not.toMatch(new RegExp(`ana@example|Ana|Felicidades|${CPF}`));
  });
});

describe('applyPaymentUpdate (webhook)', () => {
  async function pendingPix() {
    await reserve();
    await startPayment(deps, pix(), minutes(1));
    return [...mp.payments.keys()][0] as string;
  }

  it('aprovado baixa a cota uma vez só, mesmo com a notificação repetida', async () => {
    await seedGift(db, 'tacas', { quantityTotal: 2 });
    const id = await pendingPix();
    const approved = mp.setStatus(id, 'approved');

    await applyPaymentUpdate(deps, approved, minutes(3));
    await applyPaymentUpdate(deps, approved, minutes(4));

    expect(await gift()).toMatchObject({ quantityRemaining: 1, quantityReserved: 0 });
    expect((await getReservation(db, KEY_A, minutes(5)))?.state).toBe('approved');
    expect(mp.refundCalls).toHaveLength(0);
    expect((await db.collection('refunds').get()).empty).toBe(true);
  });

  it('aprovado em notificações simultâneas baixa a cota uma vez só', async () => {
    await seedGift(db, 'tacas', { quantityTotal: 2 });
    const id = await pendingPix();
    const approved = mp.setStatus(id, 'approved');

    await Promise.all([
      applyPaymentUpdate(deps, approved, minutes(3)),
      applyPaymentUpdate(deps, approved, minutes(3)),
      applyPaymentUpdate(deps, approved, minutes(3)),
    ]);

    expect(await gift()).toMatchObject({ quantityRemaining: 1, quantityReserved: 0 });
    expect(mp.refundCalls).toHaveLength(0);
  });

  it('fora de ordem: "pendente" depois de "aprovado" não desfaz nada', async () => {
    const id = await pendingPix();
    const pending = mp.payments.get(id);
    const approved = mp.setStatus(id, 'approved');

    await applyPaymentUpdate(deps, approved, minutes(3));
    await applyPaymentUpdate(deps, { ...approved, ...pending, status: 'pending' }, minutes(4));

    expect(await gift()).toMatchObject({ quantityRemaining: 0, quantityReserved: 0 });
    expect((await getReservation(db, KEY_A, minutes(5)))?.state).toBe('approved');
  });

  it('rejeitado dentro do prazo mantém a reserva para nova tentativa', async () => {
    await reserve();
    mp.willCreate({ status: 'in_process' });
    await startPayment(deps, card(), minutes(1));
    const id = [...mp.payments.keys()][0] as string;

    await applyPaymentUpdate(deps, mp.setStatus(id, 'rejected'), minutes(3));

    const view = await getReservation(db, KEY_A, minutes(3));
    expect(view).toMatchObject({ state: 'active', lastResult: 'rejected' });
    expect(await gift()).toMatchObject({ quantityReserved: 1 });
  });

  it('rejeitado depois do prazo libera a cota', async () => {
    await reserve();
    mp.willCreate({ status: 'in_process' });
    await startPayment(deps, card(), minutes(1));
    const id = [...mp.payments.keys()][0] as string;

    await applyPaymentUpdate(deps, mp.setStatus(id, 'rejected'), minutes(40));

    expect(await getReservation(db, KEY_A, minutes(40))).toMatchObject({
      state: 'expired',
      lastResult: 'rejected',
    });
    expect(await gift()).toMatchObject({ quantityRemaining: 1, quantityReserved: 0 });
  });

  it('Pix cancelado (vencido) depois do prazo libera a cota', async () => {
    const id = await pendingPix();

    await applyPaymentUpdate(deps, mp.setStatus(id, 'cancelled'), minutes(33));

    expect(await gift()).toMatchObject({ quantityRemaining: 1, quantityReserved: 0 });
    expect(await getReservation(db, KEY_A, minutes(33))).toMatchObject({
      state: 'expired',
      lastResult: 'pix_expired',
    });
  });

  it('em análise e depois aprovado: baixa a cota', async () => {
    await reserve();
    mp.willCreate({ status: 'in_process' });
    await startPayment(deps, card(), minutes(1));
    const id = [...mp.payments.keys()][0] as string;

    await applyPaymentUpdate(deps, mp.setStatus(id, 'approved'), minutes(90));

    expect(await gift()).toMatchObject({ quantityRemaining: 0, quantityReserved: 0 });
  });

  it('ignora notificação de tentativa antiga já recusada', async () => {
    await reserve();
    mp.willCreate({ status: 'rejected' }, { status: 'in_process' });
    await startPayment(deps, card(), minutes(1));
    await startPayment(deps, card(), minutes(2));
    const [oldId] = [...mp.payments.keys()] as [string];

    await applyPaymentUpdate(deps, mp.payments.get(oldId) as never, minutes(3));

    expect((await getReservation(db, KEY_A, minutes(3)))?.state).toBe('in_process');
  });

  it('ignora pagamento sem reserva correspondente', async () => {
    const result = await applyPaymentUpdate(
      deps,
      {
        id: '1',
        status: 'approved',
        statusDetail: null,
        externalReference: 'nao-existe',
        amountCents: 12000,
        paymentMethodId: 'pix',
        dateOfExpiration: null,
        pix: null,
      },
      NOW,
    );

    expect(result).toBe('ignored');
    expect(await gift()).toMatchObject({ quantityRemaining: 1 });
  });

  describe('Pix pago depois de a reserva vencer', () => {
    it('com cota ainda livre: confirma o presente', async () => {
      await seedGift(db, 'tacas', { quantityTotal: 2 });
      const id = await pendingPix();
      await expireReservations(db, minutes(33));

      await applyPaymentUpdate(deps, mp.setStatus(id, 'approved'), minutes(34));

      expect((await getReservation(db, KEY_A, minutes(34)))?.state).toBe('approved');
      expect(await gift()).toMatchObject({ quantityRemaining: 1, quantityReserved: 0 });
      expect(mp.refundCalls).toHaveLength(0);
    });

    it('com a cota esgotada: estorna uma vez só, mesmo com notificações repetidas', async () => {
      const id = await pendingPix();
      await expireReservations(db, minutes(33));
      await reserve(KEY_B, minutes(33));
      await startPayment(deps, card(KEY_B), minutes(34));
      const approved = mp.setStatus(id, 'approved');

      const first = await applyPaymentUpdate(deps, approved, minutes(35));
      await applyPaymentUpdate(deps, approved, minutes(36));
      await applyPaymentUpdate(deps, mp.payments.get(id) as never, minutes(37));

      expect(first).toBe('refunded');
      expect(mp.refundCalls).toEqual([{ id, idempotencyKey: `refund-${id}` }]);
      expect((await getReservation(db, KEY_A, minutes(37)))?.state).toBe('refund');
      expect(await gift()).toMatchObject({ quantityRemaining: 0, quantityReserved: 0 });
    });

    it('se o estorno falha, a próxima notificação tenta de novo com a mesma chave', async () => {
      const id = await pendingPix();
      await expireReservations(db, minutes(33));
      await reserve(KEY_B, minutes(33));
      await startPayment(deps, card(KEY_B), minutes(34));
      const approved = mp.setStatus(id, 'approved');
      mp.refundFailures = 1;

      await expect(applyPaymentUpdate(deps, approved, minutes(35))).rejects.toThrow();
      await applyPaymentUpdate(deps, approved, minutes(36));

      expect(mp.refundCalls.map((c) => c.idempotencyKey)).toEqual([`refund-${id}`, `refund-${id}`]);
      const refund = (await db.collection('refunds').doc(id).get()).data();
      expect(refund).toMatchObject({ status: 'done', reservationId: reservationIdFor(KEY_A) });
    });
  });
});

describe('refreshReservation', () => {
  it('confere no Mercado Pago o pagamento que ficou sem resposta', async () => {
    await reserve();
    mp.willCreate({ error: 'unavailable' });
    await startPayment(deps, card(), minutes(1));
    await mp.createPayment(
      {
        external_reference: reservationIdFor(KEY_A),
        transaction_amount: 120,
        payment_method_id: 'visa',
      },
      'chave-que-o-servidor-nao-viu',
    );

    const view = await refreshReservation(deps, KEY_A, minutes(2));

    expect(view?.state).toBe('approved');
    expect(await gift()).toMatchObject({ quantityRemaining: 0 });
  });

  it('se o Mercado Pago não tem o pagamento, libera nova tentativa', async () => {
    await reserve();
    mp.willCreate({ error: 'unavailable' });
    await startPayment(deps, card(), minutes(1));

    const view = await refreshReservation(deps, KEY_A, minutes(2));

    expect(view).toMatchObject({ state: 'active', lastResult: 'rejected' });
  });

  it('não consulta o Mercado Pago antes de 30 segundos', async () => {
    await reserve();
    mp.willCreate({ error: 'unavailable' });
    await startPayment(deps, card(), minutes(1));

    const view = await refreshReservation(deps, KEY_A, new Date(minutes(1).getTime() + 10_000));

    expect(view?.state).toBe('processing');
  });

  it('respeita o intervalo entre consultas: dois polls em 5 s consultam o Mercado Pago uma vez', async () => {
    await reserve();
    await startPayment(deps, pix(), minutes(1));
    const getPayment = vi.spyOn(mp, 'getPayment');
    const at = (sec: number) => new Date(minutes(1).getTime() + sec * 1000);

    await refreshReservation(deps, KEY_A, at(20));
    await refreshReservation(deps, KEY_A, at(25));

    expect(getPayment).toHaveBeenCalledTimes(1);
    await refreshReservation(deps, KEY_A, at(36));
    expect(getPayment).toHaveBeenCalledTimes(2);
  });

  it('confere o Pix pendente no Mercado Pago quando o webhook atrasa', async () => {
    await reserve();
    await startPayment(deps, pix(), minutes(1));
    const id = [...mp.payments.keys()][0] as string;
    mp.setStatus(id, 'approved');

    const view = await refreshReservation(deps, KEY_A, minutes(2));

    expect(view?.state).toBe('approved');
  });
});

describe('cancelWithPayment', () => {
  it('cancela o Pix pendente no Mercado Pago antes de liberar a cota', async () => {
    await reserve();
    await startPayment(deps, pix(), minutes(1));
    const id = [...mp.payments.keys()][0] as string;

    const view = await cancelWithPayment(deps, KEY_A, minutes(2));

    expect(mp.cancelCalls).toEqual([id]);
    expect(view.state).toBe('cancelled');
    expect(await gift()).toMatchObject({ quantityReserved: 0 });
  });

  it('se o Pix já foi pago, confirma em vez de cancelar', async () => {
    await reserve();
    await startPayment(deps, pix(), minutes(1));
    const id = [...mp.payments.keys()][0] as string;
    mp.setStatus(id, 'approved');

    const view = await cancelWithPayment(deps, KEY_A, minutes(2));

    expect(view.state).toBe('approved');
  });
});

describe('dados pessoais', () => {
  it('nunca grava CPF nem token do cartão no Firestore', async () => {
    await reserve();
    mp.willCreate({ status: 'rejected' });
    await startPayment(deps, card(), minutes(1));
    await startPayment(deps, pix(), minutes(2));

    const stored = await allStoredData();
    expect(stored).not.toContain(CPF);
    expect(stored).not.toContain(CARD_TOKEN);
  });

  it('nunca registra nome, e-mail, mensagem, CPF ou token nos logs', async () => {
    await reserve();
    mp.willCreate({ status: 'rejected' }, { error: 'unavailable' });
    await startPayment(deps, card(), minutes(1));
    await startPayment(deps, card(), minutes(2));
    await refreshReservation(deps, KEY_A, minutes(3));
    await startPayment(deps, pix(), minutes(4));
    const id = [...mp.payments.keys()].at(-1) as string;
    await applyPaymentUpdate(deps, mp.setStatus(id, 'approved'), minutes(5));

    expect(log.lines.length).toBeGreaterThan(0);
    const logs = log.dump();
    for (const secret of [CPF, CARD_TOKEN, 'ana@example.com', 'Felicidades', '"Ana"', KEY_A]) {
      expect(logs).not.toContain(secret);
    }
  });
});
