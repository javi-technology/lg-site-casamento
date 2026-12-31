import {
  FieldValue,
  Timestamp,
  type DocumentReference,
  type Firestore,
} from 'firebase-admin/firestore';
import {
  MercadoPagoRequestError,
  type MercadoPagoClient,
  type MpPayment,
} from '../mercadopago/client';
import {
  PIX_EXPIRATION_MINUTES,
  ReservationError,
  paymentInFlight,
  reservationIdFor,
  type PaymentRecord,
  type ReservationDoc,
  type ReservationView,
} from './model';
import { cancelReservation, donorRef, getReservation, reservationRef } from './store';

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

/**
 * `duplicate`: aprovado além do confirmado no mesmo pedido (registrado, sem estorno automático).
 * `refunded`: o Mercado Pago devolveu ou estornou (contestação) o pagamento confirmado.
 */
export type UpdateOutcome =
  'ignored' | 'unchanged' | 'updated' | 'confirmed' | 'duplicate' | 'refunded';

/** Tempo sem resposta do Mercado Pago antes de procurar o pagamento pela referência. */
export const RECONCILE_AFTER_MS = 30_000;
/** Intervalo mínimo entre consultas de um pagamento pendente ao Mercado Pago. */
const RECHECK_AFTER_MS = 15_000;
const TERMINAL = ['approved', 'rejected', 'cancelled', 'refunded', 'charged_back'];

/** Devolução ou contestação concluída no Mercado Pago. */
const GIVEN_BACK = ['refunded', 'charged_back'];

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
    body['payment_method_id'] = 'pix';
    body['date_of_expiration'] = mpDate(now.getTime() + PIX_EXPIRATION_MINUTES * 60_000);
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
    const attempt = res.attempt + 1;
    const payment: PaymentRecord = {
      id: null,
      method: input.method,
      status: 'creating',
      attempt,
      createdAt: Timestamp.fromDate(now),
      pix: null,
    };
    tx.update(resRef, { attempt, payment });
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
      await applyPaymentUpdate(deps, payment);
    } catch (error) {
      if (error instanceof MercadoPagoRequestError) {
        logger.warn('Mercado Pago recusou o pagamento', {
          reservationId: id,
          httpStatus: error.status,
        });
        await failAttempt(db, resRef, claim.attempt);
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

/** A tentativa não chegou ao Mercado Pago: o pedido segue aberto para uma nova tentativa. */
async function failAttempt(
  db: Firestore,
  resRef: DocumentReference<ReservationDoc>,
  attempt: number,
): Promise<void> {
  await db.runTransaction(async (tx) => {
    const res = (await tx.get(resRef)).data();
    if (res?.status !== 'active' || res.payment?.status !== 'creating') return;
    if (res.payment.attempt !== attempt) return;
    tx.update(resRef, { payment: { ...res.payment, status: 'failed' } });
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
 * ou conferência). Atômico e idempotente, sem cota: o aprovado confirma o pedido uma vez só,
 * notificações fora de ordem não desfazem um aprovado nem uma devolução, um segundo aprovado no
 * mesmo pedido só é registrado (sem estorno automático) e a devolução ou contestação concluída no
 * Mercado Pago marca o pedido como devolvido.
 */
export async function applyPaymentUpdate(
  deps: PaymentDeps,
  payment: MpPayment,
): Promise<UpdateOutcome> {
  const { db, logger } = deps;
  const reservationId = payment.externalReference;
  if (!reservationId || !/^[0-9a-f]{40}$/.test(reservationId) || !payment.id) return 'ignored';
  const resRef = reservationRef(db, reservationId);
  const notes: {
    amounts: { expectedCents: number; receivedCents: number } | null;
    confirmedPaymentId: string | null;
  } = { amounts: null, confirmedPaymentId: null };

  const outcome = await db.runTransaction(async (tx): Promise<UpdateOutcome> => {
    notes.amounts = null;
    notes.confirmedPaymentId = null;
    const resSnap = await tx.get(resRef);
    if (!resSnap.exists) return 'ignored';
    const res = resSnap.data() as ReservationDoc;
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
    const isCurrent = current?.id === payment.id || (current?.status === 'creating' && !known);

    if (payment.status === 'approved') {
      if (res.confirmedPaymentId === payment.id) return 'unchanged';
      if (payment.amountCents !== res.amountCents) {
        // Valor diferente do da reserva: nunca confirma. Fica para os noivos conferirem.
        notes.amounts = { expectedCents: res.amountCents, receivedCents: payment.amountCents };
        return 'ignored';
      }
      if (res.status === 'refunded' && (known || isCurrent)) return 'unchanged';
      if (res.status === 'active' || res.status === 'cancelled') {
        tx.update(resRef, {
          status: 'confirmed',
          confirmedPaymentId: payment.id,
          payment: record,
          paymentIds,
        });
        return 'confirmed';
      }
      // Já confirmado com outro pagamento: registra o extra, sem estorno automático.
      if (res.duplicatePaymentIds?.includes(payment.id)) return 'unchanged';
      notes.confirmedPaymentId = res.confirmedPaymentId;
      tx.update(resRef, {
        paymentIds,
        duplicatePaymentIds: FieldValue.arrayUnion(payment.id),
      });
      return 'duplicate';
    }

    if (GIVEN_BACK.includes(payment.status)) {
      const ofConfirmed = res.status === 'confirmed' && res.confirmedPaymentId === payment.id;
      const ofCurrent = res.status === 'active' && isCurrent;
      if (!ofConfirmed && !ofCurrent) return 'unchanged';
      tx.update(resRef, {
        status: 'refunded',
        confirmedPaymentId: payment.id,
        payment: record,
        paymentIds,
      });
      return 'refunded';
    }

    if (res.status !== 'active' || !isCurrent) return 'unchanged';
    if (current.id === payment.id && TERMINAL.includes(current.status)) return 'unchanged';

    // Pendente, em análise, recusado, cancelado ou vencido: só acompanha a tentativa. O pedido
    // segue aberto; a tela decide se mostra o Pix, a análise ou uma nova tentativa.
    tx.update(resRef, { payment: record, paymentIds });
    return 'updated';
  });

  if (notes.amounts) {
    logger.warn('valor do pagamento diverge da reserva', {
      reservationId,
      paymentId: payment.id,
      ...notes.amounts,
    });
  }
  if (outcome === 'duplicate') {
    logger.warn('pagamento em duplicidade', {
      reservationId,
      paymentId: payment.id,
      confirmedPaymentId: notes.confirmedPaymentId,
    });
  }
  logger.info('pagamento aplicado', {
    reservationId,
    paymentId: payment.id,
    status: payment.status,
    outcome,
  });
  return outcome;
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
        if (found) await applyPaymentUpdate(deps, found);
        else await failAttempt(db, resRef, payment.attempt);
      } else if (payment.id && paymentInFlight(payment, now) && payment.status !== 'creating') {
        const lastCheck = Math.max(
          res.lastCheckedAt?.toMillis() ?? 0,
          payment.createdAt?.toMillis() ?? 0,
        );
        if (now.getTime() - lastCheck >= RECHECK_AFTER_MS) {
          await resRef.update({ lastCheckedAt: Timestamp.fromDate(now) });
          await applyPaymentUpdate(deps, await mp.getPayment(payment.id));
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
    await applyPaymentUpdate(deps, latest);
    const after = (await reservationRef(db, id).get()).data();
    if (after?.status !== 'active') {
      const view = await getReservation(db, clientKey, now);
      if (view) return view;
    }
  }
  return cancelReservation(db, clientKey, now);
}
