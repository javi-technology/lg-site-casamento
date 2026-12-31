import { FieldValue } from 'firebase-admin/firestore';
import { emulatorFirestore, seedGift } from '../testing/firestore';
import { FakeMercadoPago, recordingLogger } from '../testing/fake-mercadopago';
import * as payments from './payments';
import {
  applyPaymentUpdate,
  cancelWithPayment,
  refreshReservation,
  startPayment,
  type PaymentDeps,
  type PaymentInput,
} from './payments';
import { getReservation, reservationIdFor, reserveGift } from './store';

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

async function gift(id = 'ifood') {
  return (await db.collection('gifts').doc(id).get()).data() as Record<string, unknown>;
}

async function reserve(clientKey = KEY_A, at = NOW) {
  return reserveGift(db, { giftId: 'ifood', clientKey, donor }, at);
}

async function reservationDoc(clientKey = KEY_A) {
  const snap = await db.collection('reservations').doc(reservationIdFor(clientKey)).get();
  return snap.data() as Record<string, unknown>;
}

async function allStoredData(): Promise<string> {
  const out: unknown[] = [];
  for (const name of ['gifts', 'reservations', 'donors']) {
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
  await seedGift(db, 'ifood', { name: 'Um pedido de iFood', priceCents: 10000 });
});
afterAll(close);

it('não tem estorno automático nem trava de reserva', () => {
  expect('CREATE_HOLD_MS' in payments).toBe(false);
  expect('refundPayment' in mp).toBe(false);
});

describe('startPayment com Pix', () => {
  it('cria o Pix com o valor do servidor, a referência da reserva e a chave de idempotência', async () => {
    await reserve();

    const view = await startPayment(deps, pix(), minutes(1));

    expect(mp.createCalls).toHaveLength(1);
    const call = mp.createCalls[0];
    expect(call?.idempotencyKey).toBe(`${reservationIdFor(KEY_A)}-1`);
    expect(call?.body).toMatchObject({
      transaction_amount: 100,
      payment_method_id: 'pix',
      external_reference: reservationIdFor(KEY_A),
      notification_url: 'https://exemplo.test/webhook',
      description: 'Presente: Um pedido de iFood',
      payer: { email: 'ana@example.com', identification: { type: 'CPF', number: CPF } },
    });
    expect(view.state).toBe('pix_pending');
    expect(view.pix?.qrCode).toMatch(/^00020126pix/);
  });

  it('o Pix vale 31 minutos a partir de quando é gerado (mínimo de 30 do Mercado Pago)', async () => {
    await reserve();

    const view = await startPayment(deps, pix(), minutes(40));

    expect(mp.createCalls[0]?.body['date_of_expiration']).toBe('2026-12-27T16:11:00.000+00:00');
    expect(view.pix?.expiresAt).toBe(minutes(71).toISOString());
    expect(view).not.toHaveProperty('expiresAt');
  });

  it('não cria um segundo Pix enquanto o primeiro vale', async () => {
    await reserve();

    await startPayment(deps, pix(), minutes(1));
    const again = await startPayment(deps, pix(), minutes(2));

    expect(mp.createCalls).toHaveLength(1);
    expect(again.state).toBe('pix_pending');
  });

  it('Pix vencido no Mercado Pago: a tela pode gerar outro, com nova chave de idempotência', async () => {
    await reserve();
    await startPayment(deps, pix(), minutes(1));

    expect(await getReservation(db, KEY_A, minutes(33))).toMatchObject({
      state: 'active',
      lastResult: 'pix_expired',
    });
    const again = await startPayment(deps, pix(), minutes(33));

    expect(again.state).toBe('pix_pending');
    expect(mp.createCalls.map((c) => c.idempotencyKey)).toEqual([
      `${reservationIdFor(KEY_A)}-1`,
      `${reservationIdFor(KEY_A)}-2`,
    ]);
  });
});

describe('startPayment com cartão', () => {
  it('cobra à vista, com o token do navegador e o valor da reserva', async () => {
    await reserve();

    await startPayment(deps, card(), minutes(1));

    expect(mp.createCalls[0]?.body).toMatchObject({
      transaction_amount: 100,
      token: CARD_TOKEN,
      installments: 1,
      payment_method_id: 'visa',
      issuer_id: 25,
      external_reference: reservationIdFor(KEY_A),
    });
  });

  it('aprovado na hora: confirma o presente sem mexer no catálogo', async () => {
    await reserve();
    const before = await gift();

    const view = await startPayment(deps, card(), minutes(1));

    expect(view.state).toBe('approved');
    expect(await gift()).toEqual(before);
  });

  it('recusado: mantém o pedido e aceita nova tentativa com outra chave de idempotência', async () => {
    await reserve();
    mp.willCreate({ status: 'rejected', statusDetail: 'cc_rejected_other_reason' });

    const rejected = await startPayment(deps, card(), minutes(1));
    const retry = await startPayment(deps, card(), minutes(2));

    expect(rejected).toMatchObject({ state: 'active', lastResult: 'rejected' });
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

  it('em análise: some a opção de pagar de novo', async () => {
    await reserve();
    mp.willCreate({ status: 'in_process' });

    const view = await startPayment(deps, card(), minutes(1));
    const again = await startPayment(deps, card(), minutes(120));

    expect(view.state).toBe('in_process');
    expect(again.state).toBe('in_process');
    expect(mp.createCalls).toHaveLength(1);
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

describe('startPayment sem prazo de reserva', () => {
  it('cobra um pedido aberto há horas', async () => {
    await reserve();

    const view = await startPayment(deps, card(), minutes(300));

    expect(view.state).toBe('approved');
  });

  it('não cobra pedido cancelado', async () => {
    await reserve();
    await cancelWithPayment(deps, KEY_A, minutes(1));

    const view = await startPayment(deps, card(), minutes(2));

    expect(view.state).toBe('cancelled');
    expect(mp.createCalls).toHaveLength(0);
  });

  it('dá "não encontrada" para chave desconhecida', async () => {
    await expect(startPayment(deps, pix(), NOW)).rejects.toMatchObject({
      code: 'reservation_not_found',
    });
  });
});

describe('o mesmo presente pago por várias pessoas', () => {
  it('confirma todos os pagamentos simultâneos, sem bloqueio nem estorno', async () => {
    const keys = Array.from({ length: 5 }, () => crypto.randomUUID());
    for (const key of keys) await reserve(key);

    const views = await Promise.all(keys.map((key) => startPayment(deps, card(key), minutes(1))));

    expect(views.map((v) => v.state)).toEqual(keys.map(() => 'approved'));
    expect(mp.createCalls).toHaveLength(keys.length);
  });

  it('confirma Pix pagos ao mesmo tempo pelo webhook', async () => {
    await reserve(KEY_A);
    await reserve(KEY_B);
    await startPayment(deps, pix(KEY_A), minutes(1));
    await startPayment(deps, pix(KEY_B), minutes(1));
    const ids = [...mp.payments.keys()];

    await Promise.all(ids.map((id) => applyPaymentUpdate(deps, mp.setStatus(id, 'approved'))));

    expect((await getReservation(db, KEY_A, minutes(3)))?.state).toBe('approved');
    expect((await getReservation(db, KEY_B, minutes(3)))?.state).toBe('approved');
  });
});

describe('refreshReservation com a criação sem resposta', () => {
  /** O Mercado Pago criou o Pix, mas a resposta se perdeu (timeout). */
  async function lostPix(when: Date) {
    mp.willCreate({ error: 'unavailable' });
    const view = await startPayment(deps, pix(), when);
    await mp.createPayment(
      {
        external_reference: reservationIdFor(KEY_A),
        transaction_amount: 100,
        payment_method_id: 'pix',
        date_of_expiration: new Date(when.getTime() + 31 * 60_000)
          .toISOString()
          .replace('Z', '+00:00'),
      },
      'resposta-perdida',
    );
    return view;
  }

  it('a conferência acha o Pix perdido', async () => {
    await reserve();
    await lostPix(minutes(1));

    const view = await refreshReservation(deps, KEY_A, minutes(2));

    expect(view?.state).toBe('pix_pending');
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

    const outcome = await applyPaymentUpdate(deps, forged);

    expect(outcome).not.toBe('confirmed');
    expect((await getReservation(db, KEY_A, minutes(2)))?.state).toBe('active');
    const warn = log.lines.find((line) => line[0] === 'valor do pagamento diverge da reserva');
    expect(warn?.[1]).toEqual({
      reservationId: reservationIdFor(KEY_A),
      paymentId: forged.id,
      expectedCents: 10000,
      receivedCents: 100,
    });
    expect(log.dump()).not.toMatch(new RegExp(`ana@example|Ana|Felicidades|${CPF}`));
  });
});

describe('applyPaymentUpdate (webhook)', () => {
  async function pendingPix(clientKey = KEY_A) {
    await reserve(clientKey);
    await startPayment(deps, pix(clientKey), minutes(1));
    return [...mp.payments.keys()].at(-1) as string;
  }

  async function confirmedCard() {
    await reserve();
    await startPayment(deps, card(), minutes(1));
    return [...mp.payments.keys()].at(-1) as string;
  }

  it('aprovado confirma uma vez só, mesmo com a notificação repetida', async () => {
    const id = await pendingPix();
    const approved = mp.setStatus(id, 'approved');

    const first = await applyPaymentUpdate(deps, approved);
    const second = await applyPaymentUpdate(deps, approved);

    expect([first, second]).toEqual(['confirmed', 'unchanged']);
    expect(await reservationDoc()).toMatchObject({ status: 'confirmed', confirmedPaymentId: id });
  });

  it('aprovado em notificações simultâneas confirma uma vez só', async () => {
    const id = await pendingPix();
    const approved = mp.setStatus(id, 'approved');

    const outcomes = await Promise.all([
      applyPaymentUpdate(deps, approved),
      applyPaymentUpdate(deps, approved),
      applyPaymentUpdate(deps, approved),
    ]);

    expect(outcomes.filter((o) => o === 'confirmed')).toHaveLength(1);
    expect((await getReservation(db, KEY_A, minutes(4)))?.state).toBe('approved');
  });

  it('fora de ordem: "pendente" depois de "aprovado" não desfaz nada', async () => {
    const id = await pendingPix();
    const pending = mp.payments.get(id);
    const approved = mp.setStatus(id, 'approved');

    await applyPaymentUpdate(deps, approved);
    await applyPaymentUpdate(deps, { ...approved, ...pending, status: 'pending' });

    expect((await getReservation(db, KEY_A, minutes(5)))?.state).toBe('approved');
  });

  it('rejeitado mantém o pedido aberto para nova tentativa, a qualquer hora', async () => {
    await reserve();
    mp.willCreate({ status: 'in_process' });
    await startPayment(deps, card(), minutes(1));
    const id = [...mp.payments.keys()][0] as string;

    await applyPaymentUpdate(deps, mp.setStatus(id, 'rejected'));

    expect(await getReservation(db, KEY_A, minutes(600))).toMatchObject({
      state: 'active',
      lastResult: 'rejected',
    });
  });

  it('Pix cancelado (vencido) no Mercado Pago deixa gerar outro', async () => {
    const id = await pendingPix();

    await applyPaymentUpdate(deps, mp.setStatus(id, 'cancelled'));

    expect(await getReservation(db, KEY_A, minutes(33))).toMatchObject({
      state: 'active',
      lastResult: 'pix_expired',
    });
  });

  it('em análise e depois aprovado: confirma', async () => {
    await reserve();
    mp.willCreate({ status: 'in_process' });
    await startPayment(deps, card(), minutes(1));
    const id = [...mp.payments.keys()][0] as string;

    await applyPaymentUpdate(deps, mp.setStatus(id, 'approved'));

    expect((await getReservation(db, KEY_A, minutes(90)))?.state).toBe('approved');
  });

  it('ignora notificação de tentativa antiga já recusada', async () => {
    await reserve();
    mp.willCreate({ status: 'rejected' }, { status: 'in_process' });
    await startPayment(deps, card(), minutes(1));
    await startPayment(deps, card(), minutes(2));
    const [oldId] = [...mp.payments.keys()] as [string];

    await applyPaymentUpdate(deps, mp.payments.get(oldId) as never);

    expect((await getReservation(db, KEY_A, minutes(3)))?.state).toBe('in_process');
  });

  it('ignora pagamento sem reserva correspondente', async () => {
    const result = await applyPaymentUpdate(deps, {
      id: '1',
      status: 'approved',
      statusDetail: null,
      externalReference: 'nao-existe',
      amountCents: 10000,
      paymentMethodId: 'pix',
      dateOfExpiration: null,
      pix: null,
    });

    expect(result).toBe('ignored');
  });

  it('Pix pago depois de o pedido ser cancelado: confirma o presente, sem estorno', async () => {
    const id = await pendingPix();
    await db
      .collection('reservations')
      .doc(reservationIdFor(KEY_A))
      .update({ status: 'cancelled' });

    const outcome = await applyPaymentUpdate(deps, mp.setStatus(id, 'approved'));

    expect(outcome).toBe('confirmed');
    expect((await getReservation(db, KEY_A, minutes(20)))?.state).toBe('approved');
  });

  describe('pagamento aprovado em duplicidade no mesmo pedido', () => {
    async function duplicate() {
      const first = await confirmedCard();
      const extra = await mp.createPayment(
        {
          external_reference: reservationIdFor(KEY_A),
          transaction_amount: 100,
          payment_method_id: 'pix',
        },
        'segundo-pagamento',
      );
      return { first, extra: mp.setStatus(extra.id, 'approved') };
    }

    it('registra o pagamento extra, mantém o confirmado e não estorna', async () => {
      const { first, extra } = await duplicate();

      const outcome = await applyPaymentUpdate(deps, extra);

      expect(outcome).toBe('duplicate');
      expect(await reservationDoc()).toMatchObject({
        status: 'confirmed',
        confirmedPaymentId: first,
        duplicatePaymentIds: [extra.id],
      });
      expect((await getReservation(db, KEY_A, minutes(5)))?.state).toBe('approved');
      expect((await db.collection('refunds').get()).empty).toBe(true);
    });

    it('avisa no log só com ids, para os noivos devolverem pelo painel do Mercado Pago', async () => {
      const { first, extra } = await duplicate();

      await applyPaymentUpdate(deps, extra);

      const warn = log.lines.find((line) => line[0] === 'pagamento em duplicidade');
      expect(warn?.[1]).toEqual({
        reservationId: reservationIdFor(KEY_A),
        paymentId: extra.id,
        confirmedPaymentId: first,
      });
      expect(log.dump()).not.toMatch(new RegExp(`ana@example|Ana|Felicidades|${CPF}`));
    });

    it('é idempotente: notificações repetidas registram o extra uma vez só', async () => {
      const { extra } = await duplicate();

      await applyPaymentUpdate(deps, extra);
      const again = await applyPaymentUpdate(deps, extra);

      expect(again).toBe('unchanged');
      expect((await reservationDoc())['duplicatePaymentIds']).toEqual([extra.id]);
      expect(log.lines.filter((line) => line[0] === 'pagamento em duplicidade')).toHaveLength(1);
    });

    it('a devolução do pagamento extra no painel não muda o presente confirmado', async () => {
      const { extra } = await duplicate();
      await applyPaymentUpdate(deps, extra);

      const outcome = await applyPaymentUpdate(deps, mp.setStatus(extra.id, 'refunded'));

      expect(outcome).toBe('unchanged');
      expect((await getReservation(db, KEY_A, minutes(6)))?.state).toBe('approved');
    });
  });

  describe('reembolso ou contestação vindos do Mercado Pago', () => {
    it.each(['refunded', 'charged_back'] as const)(
      '%s do pagamento confirmado marca o pedido como devolvido',
      async (status) => {
        const id = await confirmedCard();

        const outcome = await applyPaymentUpdate(deps, mp.setStatus(id, status));

        expect(outcome).toBe('refunded');
        expect(await reservationDoc()).toMatchObject({
          status: 'refunded',
          confirmedPaymentId: id,
          payment: { id, status },
        });
        expect((await getReservation(db, KEY_A, minutes(60)))?.state).toBe('refunded');
      },
    );

    it('in_mediation (contestação em andamento) mantém o presente confirmado', async () => {
      const id = await confirmedCard();

      const outcome = await applyPaymentUpdate(deps, mp.setStatus(id, 'in_mediation'));

      expect(outcome).toBe('unchanged');
      expect((await getReservation(db, KEY_A, minutes(60)))?.state).toBe('approved');
    });

    it('é idempotente: a notificação repetida não muda nada', async () => {
      const id = await confirmedCard();
      const refunded = mp.setStatus(id, 'refunded');

      await applyPaymentUpdate(deps, refunded);
      const again = await applyPaymentUpdate(deps, refunded);

      expect(again).toBe('unchanged');
      expect((await getReservation(db, KEY_A, minutes(61)))?.state).toBe('refunded');
    });

    it('fora de ordem: "aprovado" atrasado depois da devolução não confirma de novo', async () => {
      const id = await confirmedCard();
      const approved = mp.payments.get(id);
      await applyPaymentUpdate(deps, mp.setStatus(id, 'refunded'));

      const outcome = await applyPaymentUpdate(deps, approved as never);

      expect(outcome).toBe('unchanged');
      expect((await getReservation(db, KEY_A, minutes(61)))?.state).toBe('refunded');
    });

    it('fora de ordem: devolução antes do "aprovado" ser visto marca o pedido como devolvido', async () => {
      const id = await pendingPix();
      const approved = mp.setStatus(id, 'approved');

      const first = await applyPaymentUpdate(deps, mp.setStatus(id, 'refunded'));
      const late = await applyPaymentUpdate(deps, approved);

      expect([first, late]).toEqual(['refunded', 'unchanged']);
      expect((await getReservation(db, KEY_A, minutes(11)))?.state).toBe('refunded');
    });

    it.each([
      ['já conhecido do pedido', true],
      ['novo', false],
    ] as const)(
      'outro pagamento aprovado (%s) depois da devolução fica em duplicidade, sem confirmar de novo',
      async (_label, known) => {
        const id = await confirmedCard();
        await applyPaymentUpdate(deps, mp.setStatus(id, 'refunded'));
        const extra = await mp.createPayment(
          {
            external_reference: reservationIdFor(KEY_A),
            transaction_amount: 100,
            payment_method_id: 'pix',
          },
          'pagamento-depois-da-devolucao',
        );
        if (known) {
          await db
            .collection('reservations')
            .doc(reservationIdFor(KEY_A))
            .update({ paymentIds: FieldValue.arrayUnion(extra.id) });
        }

        const outcome = await applyPaymentUpdate(deps, mp.setStatus(extra.id, 'approved'));

        expect(outcome).toBe('duplicate');
        expect(await reservationDoc()).toMatchObject({
          status: 'refunded',
          confirmedPaymentId: id,
          duplicatePaymentIds: [extra.id],
        });
        expect((await getReservation(db, KEY_A, minutes(61)))?.state).toBe('refunded');
        const warn = log.lines.find((line) => line[0] === 'pagamento em duplicidade');
        expect(warn?.[1]).toEqual({
          reservationId: reservationIdFor(KEY_A),
          paymentId: extra.id,
          confirmedPaymentId: id,
        });
        expect(log.dump()).not.toMatch(new RegExp(`ana@example|Ana|Felicidades|${CPF}`));
      },
    );

    it('a devolução de um pedido não afeta outro do mesmo presente', async () => {
      const id = await confirmedCard();
      await reserve(KEY_B);
      await startPayment(deps, card(KEY_B), minutes(2));

      await applyPaymentUpdate(deps, mp.setStatus(id, 'refunded'));

      expect((await getReservation(db, KEY_B, minutes(60)))?.state).toBe('approved');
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
        transaction_amount: 100,
        payment_method_id: 'visa',
      },
      'chave-que-o-servidor-nao-viu',
    );

    const view = await refreshReservation(deps, KEY_A, minutes(2));

    expect(view?.state).toBe('approved');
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
  it('cancela o Pix pendente no Mercado Pago antes de cancelar o pedido', async () => {
    await reserve();
    await startPayment(deps, pix(), minutes(1));
    const id = [...mp.payments.keys()][0] as string;

    const view = await cancelWithPayment(deps, KEY_A, minutes(2));

    expect(mp.cancelCalls).toEqual([id]);
    expect(view.state).toBe('cancelled');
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
    await applyPaymentUpdate(deps, mp.setStatus(id, 'approved'));

    expect(log.lines.length).toBeGreaterThan(0);
    const logs = log.dump();
    for (const secret of [CPF, CARD_TOKEN, 'ana@example.com', 'Felicidades', '"Ana"', KEY_A]) {
      expect(logs).not.toContain(secret);
    }
  });
});
