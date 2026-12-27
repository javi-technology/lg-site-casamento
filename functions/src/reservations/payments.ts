import { Timestamp, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import {
  MercadoPagoRequestError,
  type MercadoPagoClient,
  type MpPayment,
} from '../mercadopago/client';
import {
  COLLECTIONS,
  PIX_EXPIRATION_MINUTES,
  ReservationError,
  paymentInFlight,
  reservationIdFor,
  type GiftDoc,
  type PaymentRecord,
  type ReservationDoc,
  type ReservationView,
} from './model';
import { cancelReservation, donorRef, getReservation, releaseInTx, reservationRef } from './store';

/**
 * Logger estruturado. Só recebe ids (reserva com hash, pagamento do Mercado Pago), status e nomes
 * de erro: nunca nome, e-mail, mensagem, CPF, token do cartão ou chave do cliente.
 */
export interface Logger {
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

export interface PaymentDeps {
  db: Firestore;
  mp: MercadoPagoClient;
  logger: Logger;
  /** URL pública do webhook, enviada em cada pagamento. */
  notificationUrl?: string;
}

interface Payer {
  email?: string;
  /** CPF do titular: vai direto ao Mercado Pago e nunca é gravado nem registrado. */
  identification?: { type: string; number: string };
}

export type PaymentInput =
  | { clientKey: string; method: 'pix'; payer?: Payer }
  | {
      clientKey: string;
      method: 'card';
      card: { token: string; paymentMethodId: string; issuerId?: string };
      payer?: Payer;
    };

export type UpdateOutcome = 'ignored' | 'unchanged' | 'updated' | 'confirmed' | 'refunded';

/** Tempo sem resposta do Mercado Pago antes de procurar o pagamento pela referência. */
export const RECONCILE_AFTER_MS = 30_000;
/** Intervalo mínimo entre consultas de um pagamento pendente ao Mercado Pago. */
const RECHECK_AFTER_MS = 15_000;
/**
 * Enquanto o pedido ao Mercado Pago está em voo, a cota fica segura por pelo menos este tempo,
 * acima do timeout do cliente mais a espera da conferência por referência. Sem isso, a expiração
 * poderia soltar a cota de um Pix ou cartão que o Mercado Pago acabou de criar.
 */
export const CREATE_HOLD_MS = 2 * 60_000;

const IN_ANALYSIS = ['in_process', 'authorized', 'in_mediation'];
const TERMINAL = ['approved', 'rejected', 'cancelled', 'refunded', 'charged_back'];

function giftRef(db: Firestore, id: string): DocumentReference<GiftDoc> {
  return db.collection(COLLECTIONS.gifts).doc(id) as DocumentReference<GiftDoc>;
}

function refundRef(db: Firestore, paymentId: string): DocumentReference {
  return db.collection(COLLECTIONS.refunds).doc(paymentId);
}

function mpDate(ms: number): string {
  return new Date(ms).toISOString().replace('Z', '+00:00');
}

function buildBody(
  reservationId: string,
  res: ReservationDoc,
  donorEmail: string,
  input: PaymentInput,
  now: Date,
  notificationUrl: string | undefined,
): Record<string, unknown> {
  const payer: Record<string, unknown> = { email: input.payer?.email ?? donorEmail };
  if (input.payer?.identification) {
    payer['identification'] = {
      type: input.payer.identification.type,
      number: input.payer.identification.number,
    };
  }
  const body: Record<string, unknown> = {
    transaction_amount: res.amountCents / 100,
    description: `Presente: ${res.giftName}`,
    external_reference: reservationId,
    payer,
    ...(notificationUrl ? { notification_url: notificationUrl } : {}),
  };
  if (input.method === 'pix') {
    const pixEnd = Math.max(
      res.expiresAt.toMillis(),
      now.getTime() + PIX_EXPIRATION_MINUTES * 60_000,
    );
    body['payment_method_id'] = 'pix';
    body['date_of_expiration'] = mpDate(pixEnd);
  } else {
    body['token'] = input.card.token;
    body['payment_method_id'] = input.card.paymentMethodId;
    body['installments'] = 1;
    if (input.card.issuerId) {
      body['issuer_id'] = /^\d+$/.test(input.card.issuerId)
        ? Number(input.card.issuerId)
        : input.card.issuerId;
    }
  }
  return body;
}

/**
 * Envia o pagamento ao Mercado Pago. Uma tentativa por vez: com pagamento em andamento, devolve o
 * estado atual sem cobrar de novo. O valor vem sempre da reserva.
 */
export async function startPayment(
  deps: PaymentDeps,
  input: PaymentInput,
  now: Date,
): Promise<ReservationView> {
  const { db, mp, logger } = deps;
  const id = reservationIdFor(input.clientKey);
  const resRef = reservationRef(db, id);

  const claim = await db.runTransaction(async (tx) => {
    const snap = await tx.get(resRef);
    if (!snap.exists) throw new ReservationError('reservation_not_found');
    const res = snap.data() as ReservationDoc;
    const donorSnap = await tx.get(donorRef(db, id));
    if (res.status !== 'active' || paymentInFlight(res.payment, now)) return null;
    if (res.holdUntil && res.holdUntil.toMillis() <= now.getTime()) {
      const gRef = giftRef(db, res.giftId);
      const giftSnap = await tx.get(gRef);
      releaseInTx(tx, resRef, 'expired', { ref: gRef, data: giftSnap.data() as GiftDoc });
      return null;
    }
    const attempt = res.attempt + 1;
    const payment: PaymentRecord = {
      id: null,
      method: input.method,
      status: 'creating',
      attempt,
      createdAt: Timestamp.fromDate(now),
      pix: null,
    };
    const holdMs = Math.max(
      res.holdUntil?.toMillis() ?? res.expiresAt.toMillis(),
      now.getTime() + CREATE_HOLD_MS,
    );
    tx.update(resRef, { attempt, payment, holdUntil: Timestamp.fromMillis(holdMs) });
    return { attempt, res, donorEmail: donorSnap.data()?.email ?? '' };
  });

  if (claim) {
    const body = buildBody(id, claim.res, claim.donorEmail, input, now, deps.notificationUrl);
    try {
      const payment = await mp.createPayment(body, `${id}-${String(claim.attempt)}`);
      logger.info('pagamento criado', {
        reservationId: id,
        paymentId: payment.id,
        method: input.method,
        status: payment.status,
      });
      await applyPaymentUpdate(deps, payment, now);
    } catch (error) {
      if (error instanceof MercadoPagoRequestError) {
        logger.warn('Mercado Pago recusou o pagamento', {
          reservationId: id,
          httpStatus: error.status,
        });
        await failAttempt(db, resRef, claim.attempt, now);
      } else {
        logger.warn('sem resposta do Mercado Pago ao criar o pagamento', {
          reservationId: id,
          error: error instanceof Error ? error.name : 'unknown',
        });
      }
    }
  }

  const view = await getReservation(db, input.clientKey, now);
  if (!view) throw new ReservationError('reservation_not_found');
  return view;
}

/**
 * A tentativa não chegou ao Mercado Pago: a reserva volta ao fim original dos 15 minutos e, se
 * ele já passou, a cota é liberada.
 */
async function failAttempt(
  db: Firestore,
  resRef: DocumentReference<ReservationDoc>,
  attempt: number,
  now: Date,
): Promise<void> {
  await db.runTransaction(async (tx) => {
    const res = (await tx.get(resRef)).data();
    if (res?.status !== 'active' || res.payment?.status !== 'creating') return;
    if (res.payment.attempt !== attempt) return;
    const gRef = giftRef(db, res.giftId);
    const giftSnap = await tx.get(gRef);
    tx.update(resRef, { payment: { ...res.payment, status: 'failed' }, holdUntil: res.expiresAt });
    if (res.expiresAt.toMillis() <= now.getTime()) {
      releaseInTx(tx, resRef, 'expired', { ref: gRef, data: giftSnap.data() as GiftDoc });
    }
  });
}

function pixData(
  payment: MpPayment,
  current: PaymentRecord | null,
): NonNullable<PaymentRecord['pix']> | null {
  if (!payment.pix) return current?.pix ?? null;
  const expires = payment.dateOfExpiration ? Date.parse(payment.dateOfExpiration) : NaN;
  const expiresAt = Number.isNaN(expires)
    ? (current?.pix?.expiresAt ?? Timestamp.now())
    : Timestamp.fromMillis(expires);
  return { qrCode: payment.pix.qrCode, qrCodeBase64: payment.pix.qrCodeBase64, expiresAt };
}

/**
 * Aplica o status de um pagamento consultado na API do Mercado Pago (webhook, resposta da criação
 * ou conferência). Atômico e idempotente: o aprovado baixa a cota uma vez só, notificações fora
 * de ordem não desfazem um aprovado, e o aprovado sem cota vira estorno.
 */
export async function applyPaymentUpdate(
  deps: PaymentDeps,
  payment: MpPayment,
  now: Date,
): Promise<UpdateOutcome> {
  const { db, logger } = deps;
  const reservationId = payment.externalReference;
  if (!reservationId || !/^[0-9a-f]{40}$/.test(reservationId) || !payment.id) return 'ignored';
  const resRef = reservationRef(db, reservationId);
  const rRef = refundRef(db, payment.id);
  const mismatch: { amounts: { expectedCents: number; receivedCents: number } | null } = {
    amounts: null,
  };

  const outcome = await db.runTransaction(async (tx): Promise<UpdateOutcome | 'refund'> => {
    mismatch.amounts = null;
    const resSnap = await tx.get(resRef);
    if (!resSnap.exists) return 'ignored';
    const res = resSnap.data() as ReservationDoc;
    const gRef = giftRef(db, res.giftId);
    const [giftSnap, refundSnap] = await Promise.all([tx.get(gRef), tx.get(rRef)]);
    const gift = giftSnap.data() as GiftDoc;
    const current = res.payment;
    const known = res.paymentIds.includes(payment.id);
    const paymentIds = known ? res.paymentIds : [...res.paymentIds, payment.id];
    const method = payment.paymentMethodId === 'pix' ? 'pix' : 'card';
    const record: PaymentRecord = {
      id: payment.id,
      method: current?.method ?? method,
      status: payment.status,
      attempt: current?.attempt ?? res.attempt,
      ...(current?.createdAt ? { createdAt: current.createdAt } : {}),
      pix: pixData(payment, current),
    };

    if (payment.status === 'approved') {
      if (res.confirmedPaymentId === payment.id) return 'unchanged';
      if (payment.amountCents !== res.amountCents) {
        // Valor diferente do da reserva: nunca confirma. Fica para os noivos conferirem.
        mismatch.amounts = { expectedCents: res.amountCents, receivedCents: payment.amountCents };
        return 'ignored';
      }
      if (refundSnap.exists) {
        return refundSnap.data()?.['status'] === 'done' ? 'unchanged' : 'refund';
      }
      const free = gift.quantityRemaining - gift.quantityReserved;
      if (res.status === 'active' || (res.status === 'released' && free >= 1)) {
        tx.update(gRef, {
          quantityRemaining: gift.quantityRemaining - 1,
          ...(res.status === 'active'
            ? { quantityReserved: Math.max(0, gift.quantityReserved - 1) }
            : {}),
        });
        tx.update(resRef, {
          status: 'confirmed',
          confirmedPaymentId: payment.id,
          holdUntil: null,
          payment: record,
          paymentIds,
        });
        return 'confirmed';
      }
      tx.create(rRef, {
        reservationId,
        paymentId: payment.id,
        amountCents: payment.amountCents,
        status: 'pending',
        createdAt: Timestamp.fromDate(now),
      });
      if (res.status !== 'confirmed') {
        tx.update(resRef, { status: 'refund_pending', refundPaymentId: payment.id, paymentIds });
      }
      return 'refund';
    }

    const isCurrent = current?.id === payment.id || (current?.status === 'creating' && !known);
    if (res.status !== 'active' || !isCurrent) return 'unchanged';
    if (current.id === payment.id && TERMINAL.includes(current.status)) return 'unchanged';

    if (payment.status === 'pending' || IN_ANALYSIS.includes(payment.status)) {
      let holdUntil: Timestamp | null = res.expiresAt;
      if (record.method === 'card' || IN_ANALYSIS.includes(payment.status)) holdUntil = null;
      else if (record.pix && record.pix.expiresAt.toMillis() > res.expiresAt.toMillis()) {
        holdUntil = record.pix.expiresAt;
      }
      tx.update(resRef, { payment: record, paymentIds, holdUntil });
      return 'updated';
    }

    // Recusado, cancelado ou vencido: a tentativa acabou. Dentro dos 15 minutos a reserva segue
    // para uma nova tentativa; depois deles, a cota é liberada.
    tx.update(resRef, { payment: record, paymentIds, holdUntil: res.expiresAt });
    if (res.expiresAt.toMillis() <= now.getTime()) {
      releaseInTx(tx, resRef, 'expired', { ref: gRef, data: gift });
    }
    return 'updated';
  });

  if (mismatch.amounts) {
    logger.warn('valor do pagamento diverge da reserva', {
      reservationId,
      paymentId: payment.id,
      ...mismatch.amounts,
    });
  }
  logger.info('pagamento aplicado', {
    reservationId,
    paymentId: payment.id,
    status: payment.status,
    outcome,
  });
  if (outcome !== 'refund') return outcome;
  await refund(deps, reservationId, payment.id);
  return 'refunded';
}

/** Estorno total, com chave de idempotência fixa por pagamento: repetir nunca devolve duas vezes. */
async function refund(deps: PaymentDeps, reservationId: string, paymentId: string): Promise<void> {
  const { db, mp, logger } = deps;
  try {
    const result = await mp.refundPayment(paymentId, `refund-${paymentId}`);
    await db.runTransaction(async (tx) => {
      const resRef = reservationRef(db, reservationId);
      const res = (await tx.get(resRef)).data();
      tx.update(refundRef(db, paymentId), { status: 'done', refundId: result.id });
      if (res?.status === 'refund_pending' && res.refundPaymentId === paymentId) {
        tx.update(resRef, { status: 'refunded' });
      }
    });
    logger.info('pagamento estornado', { reservationId, paymentId, refundStatus: result.status });
  } catch (error) {
    logger.error('falha ao estornar; a próxima notificação tenta de novo', {
      reservationId,
      paymentId,
      error: error instanceof Error ? error.name : 'unknown',
    });
    throw error;
  }
}

/**
 * Estado da reserva para a tela, conferindo no Mercado Pago quando a criação ficou sem resposta
 * ou quando o pagamento pendente não teve notificação recente.
 */
export async function refreshReservation(
  deps: PaymentDeps,
  clientKey: string,
  now: Date,
): Promise<ReservationView | null> {
  const { db, mp, logger } = deps;
  const id = reservationIdFor(clientKey);
  const resRef = reservationRef(db, id);
  const res = (await resRef.get()).data();
  const payment = res?.payment;

  if (res?.status === 'active' && payment) {
    const since = now.getTime() - (payment.createdAt?.toMillis() ?? 0);
    try {
      if (payment.status === 'creating' && since >= RECONCILE_AFTER_MS) {
        const found = (await mp.searchByExternalReference(id)).find(
          (p) => !res.paymentIds.includes(p.id),
        );
        if (found) await applyPaymentUpdate(deps, found, now);
        else await failAttempt(db, resRef, payment.attempt, now);
      } else if (payment.id && paymentInFlight(payment, now) && payment.status !== 'creating') {
        const checkedAt = (payment as PaymentRecord & { checkedAt?: Timestamp }).checkedAt;
        const lastCheck = checkedAt?.toMillis() ?? payment.createdAt?.toMillis() ?? 0;
        if (now.getTime() - lastCheck >= RECHECK_AFTER_MS) {
          await resRef.update({ 'payment.checkedAt': Timestamp.fromDate(now) });
          await applyPaymentUpdate(deps, await mp.getPayment(payment.id), now);
        }
      }
    } catch (error) {
      logger.warn('falha ao conferir o pagamento no Mercado Pago', {
        reservationId: id,
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }
  return getReservation(db, clientKey, now);
}

/**
 * Cancela a reserva a pedido de quem presenteia. Um Pix pendente é cancelado antes no Mercado
 * Pago; se ele já tiver sido pago, o presente é confirmado em vez de cancelado.
 */
export async function cancelWithPayment(
  deps: PaymentDeps,
  clientKey: string,
  now: Date,
): Promise<ReservationView> {
  const { db, mp } = deps;
  const id = reservationIdFor(clientKey);
  const res = (await reservationRef(db, id).get()).data();
  const payment = res?.payment;
  if (
    res?.status === 'active' &&
    payment?.id &&
    payment.method === 'pix' &&
    payment.status === 'pending'
  ) {
    let latest: MpPayment;
    try {
      latest = await mp.cancelPayment(payment.id);
    } catch (error) {
      if (!(error instanceof MercadoPagoRequestError)) throw error;
      latest = await mp.getPayment(payment.id);
    }
    await applyPaymentUpdate(deps, latest, now);
    const after = (await reservationRef(db, id).get()).data();
    if (after?.status !== 'active') {
      const view = await getReservation(db, clientKey, now);
      if (view) return view;
    }
  }
  return cancelReservation(db, clientKey, now);
}
