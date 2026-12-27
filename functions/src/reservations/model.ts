import { createHash } from 'node:crypto';
import type { Timestamp } from 'firebase-admin/firestore';
import type { MpPaymentStatus } from '../mercadopago/client';

/** Tempo da reserva de uma unidade, a partir do passo "Seus dados". */
export const RESERVATION_MINUTES = 15;

/**
 * Validade do Pix. O Mercado Pago só aceita de 30 minutos a 30 dias, então o Pix vale 30 minutos
 * (com folga de 1) e a reserva se estende até o vencimento do Pix: com Pix gerado, a cota só é
 * liberada quando o Pix é pago, cancelado ou vence.
 */
export const PIX_EXPIRATION_MINUTES = 31;

export const COLLECTIONS = {
  gifts: 'gifts',
  reservations: 'reservations',
  donors: 'donors',
  refunds: 'refunds',
} as const;

export interface GiftDoc {
  name: string;
  imageUrl: string;
  priceCents: number;
  quantityTotal: number;
  quantityRemaining: number;
  quantityReserved: number;
  order: number;
  example?: boolean;
}

export type GiftStatus = 'available' | 'reserved' | 'sold_out';

/** O que a lista pública mostra de cada presente. */
export interface PublicGift {
  id: string;
  name: string;
  imageUrl: string;
  priceCents: number;
  quantityTotal: number;
  quantityAvailable: number;
  status: GiftStatus;
}

export type PaymentMethod = 'pix' | 'card';

export interface PaymentRecord {
  /** null enquanto o pedido ao Mercado Pago não voltou. */
  id: string | null;
  method: PaymentMethod;
  status: 'creating' | 'failed' | MpPaymentStatus;
  attempt: number;
  createdAt?: Timestamp;
  pix?: { qrCode: string; qrCodeBase64: string; expiresAt: Timestamp } | null;
}

export type ReservationStatus = 'active' | 'confirmed' | 'released' | 'refund_pending' | 'refunded';

export interface ReservationDoc {
  giftId: string;
  giftName: string;
  giftImageUrl: string;
  /** Valor cobrado, copiado do catálogo na hora da reserva. Nunca vem do navegador. */
  amountCents: number;
  status: ReservationStatus;
  releaseReason: 'expired' | 'cancelled' | null;
  createdAt: Timestamp;
  /** Fim dos 15 minutos da reserva. */
  expiresAt: Timestamp;
  /** Até quando a unidade fica segura; null enquanto um cartão está em análise. */
  holdUntil: Timestamp | null;
  attempt: number;
  payment: PaymentRecord | null;
  /** Todos os pagamentos já vistos desta reserva, para ignorar notificações de tentativas antigas. */
  paymentIds: string[];
  confirmedPaymentId: string | null;
  refundPaymentId: string | null;
  /** Última consulta do pagamento ao Mercado Pago, fora do objeto `payment` que o webhook troca. */
  lastCheckedAt?: Timestamp;
}

/** Dados de quem presenteia. Coleção sem leitura pública; só os noivos veem. */
export interface DonorDoc {
  giftId: string;
  name: string;
  message: string;
  email: string;
}

export interface Donor {
  name: string;
  message: string;
  email: string;
}

export type ReservationState =
  | 'active'
  | 'processing'
  | 'pix_pending'
  | 'in_process'
  | 'approved'
  | 'expired'
  | 'cancelled'
  | 'refund';

/** O que o navegador recebe sobre a própria reserva. */
export interface ReservationView {
  state: ReservationState;
  gift: { id: string; name: string; imageUrl: string; priceCents: number };
  /** Até quando a unidade está segura (ISO); null com cartão em análise. */
  expiresAt: string | null;
  donor: Donor;
  pix: { qrCode: string; qrCodeBase64: string; expiresAt: string } | null;
  /** Resultado da última tentativa, para a tela pedir outra. */
  lastResult: 'rejected' | 'pix_expired' | null;
}

export type ReservationErrorCode =
  | 'gift_not_found'
  | 'sold_out'
  | 'reserved_by_other'
  | 'reservation_not_found'
  | 'key_conflict'
  | 'payment_in_progress'
  | 'reservation_closed';

export class ReservationError extends Error {
  constructor(readonly code: ReservationErrorCode) {
    super(code);
    this.name = 'ReservationError';
  }
}

/**
 * Id da reserva derivado da chave secreta que o navegador gera (UUID v4). Só quem tem a chave
 * consulta, paga ou cancela; o servidor guarda apenas o hash.
 */
export function reservationIdFor(clientKey: string): string {
  return createHash('sha256').update(clientKey).digest('hex').slice(0, 40);
}

const IN_ANALYSIS: readonly string[] = ['in_process', 'authorized', 'in_mediation'];

/** Pagamento que impede um novo envio e o cancelamento da reserva. */
export function paymentInFlight(payment: PaymentRecord | null, now: Date): boolean {
  if (!payment) return false;
  if (payment.status === 'creating' || payment.status === 'approved') return true;
  if (IN_ANALYSIS.includes(payment.status)) return true;
  if (payment.status === 'pending') {
    if (payment.method === 'card') return true;
    return !!payment.pix && payment.pix.expiresAt.toMillis() > now.getTime();
  }
  return false;
}

export function toView(res: ReservationDoc, donor: Donor, now: Date): ReservationView {
  const payment = res.payment;
  const base = {
    gift: {
      id: res.giftId,
      name: res.giftName,
      imageUrl: res.giftImageUrl,
      priceCents: res.amountCents,
    },
    expiresAt: res.holdUntil ? res.holdUntil.toDate().toISOString() : null,
    donor,
    pix: null,
    lastResult: null,
  };

  switch (res.status) {
    case 'confirmed':
      return { ...base, state: 'approved' };
    case 'refund_pending':
    case 'refunded':
      return { ...base, state: 'refund' };
    case 'released':
      return {
        ...base,
        state: res.releaseReason === 'cancelled' ? 'cancelled' : 'expired',
        lastResult: lastResultOf(payment),
      };
    case 'active':
      break;
  }

  if (payment?.status === 'creating' || payment?.status === 'approved') {
    return { ...base, state: 'processing' };
  }
  if (
    payment &&
    (IN_ANALYSIS.includes(payment.status) ||
      (payment.method === 'card' && payment.status === 'pending'))
  ) {
    return { ...base, state: 'in_process' };
  }
  if (payment?.method === 'pix' && payment.status === 'pending' && payment.pix) {
    if (payment.pix.expiresAt.toMillis() > now.getTime()) {
      return {
        ...base,
        state: 'pix_pending',
        pix: {
          qrCode: payment.pix.qrCode,
          qrCodeBase64: payment.pix.qrCodeBase64,
          expiresAt: payment.pix.expiresAt.toDate().toISOString(),
        },
      };
    }
  }
  if (res.holdUntil && res.holdUntil.toMillis() <= now.getTime()) {
    return { ...base, state: 'expired' };
  }

  return { ...base, state: 'active', lastResult: lastResultOf(payment) };
}

/** Como terminou a última tentativa que não deu certo (Pix vencido ou cartão recusado). */
function lastResultOf(payment: ReservationDoc['payment']): ReservationView['lastResult'] {
  if (
    payment?.method === 'pix' &&
    (payment.status === 'pending' || payment.status === 'cancelled')
  ) {
    return 'pix_expired';
  }
  if (payment && ['rejected', 'cancelled', 'failed'].includes(payment.status)) return 'rejected';
  return null;
}
