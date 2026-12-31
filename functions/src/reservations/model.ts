import { createHash } from 'node:crypto';
import type { Timestamp } from 'firebase-admin/firestore';
import type { MpPaymentStatus } from '../mercadopago/client';

/**
 * Validade do Pix. O Mercado Pago só aceita de 30 minutos a 30 dias, então o Pix vale 30 minutos
 * (com folga de 1). Vencido, a tela oferece gerar outro: o pedido de pagamento não tem prazo.
 */
export const PIX_EXPIRATION_MINUTES = 31;

export const COLLECTIONS = {
  gifts: 'gifts',
  reservations: 'reservations',
  donors: 'donors',
} as const;

/**
 * Presente do catálogo. Sem cota (issue #24): cada um pode ser escolhido e pago por quantos
 * convidados quiserem, ao mesmo tempo.
 */
export interface GiftDoc {
  name: string;
  imageUrl: string;
  /** Texto alternativo da foto (mapa `catalog/photos.ts`). */
  imageAlt?: string;
  priceCents: number;
  order: number;
  example?: boolean;
}

/** O que a lista pública mostra de cada presente. */
export interface PublicGift {
  id: string;
  name: string;
  imageUrl: string;
  /** Vazio quando o documento não tem: a imagem vira decorativa. */
  imageAlt: string;
  priceCents: number;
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

/**
 * `active`: aberto até pagar ou cancelar (sem prazo). `refunded`: o pagamento confirmado foi
 * devolvido ou contestado no Mercado Pago.
 */
export type ReservationStatus = 'active' | 'confirmed' | 'cancelled' | 'refunded';

/**
 * Pedido de pagamento de um presente, criado no passo "Seus dados". Guarda o valor do catálogo
 * e acompanha as tentativas no Mercado Pago; não segura estoque.
 */
export interface ReservationDoc {
  giftId: string;
  giftName: string;
  giftImageUrl: string;
  /** Valor cobrado, copiado do catálogo na hora da reserva. Nunca vem do navegador. */
  amountCents: number;
  status: ReservationStatus;
  createdAt: Timestamp;
  attempt: number;
  payment: PaymentRecord | null;
  /** Todos os pagamentos já vistos desta reserva, para ignorar notificações de tentativas antigas. */
  paymentIds: string[];
  confirmedPaymentId: string | null;
  /**
   * Pagamentos aprovados além do confirmado (duplicidade). Não são estornados automaticamente:
   * os noivos devolvem pelo painel do Mercado Pago.
   */
  duplicatePaymentIds?: string[];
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
  'active' | 'processing' | 'pix_pending' | 'in_process' | 'approved' | 'cancelled' | 'refunded';

/** O que o navegador recebe sobre a própria reserva. */
export interface ReservationView {
  state: ReservationState;
  gift: { id: string; name: string; imageUrl: string; priceCents: number };
  donor: Donor;
  pix: { qrCode: string; qrCodeBase64: string; expiresAt: string } | null;
  /** Resultado da última tentativa, para a tela pedir outra. */
  lastResult: 'rejected' | 'pix_expired' | null;
}

export type ReservationErrorCode =
  | 'gift_not_found'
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
    donor,
    pix: null,
    lastResult: null,
  };

  switch (res.status) {
    case 'confirmed':
      return { ...base, state: 'approved' };
    case 'refunded':
      return { ...base, state: 'refunded' };
    case 'cancelled':
      return { ...base, state: 'cancelled' };
    case 'active':
      break;
    default:
      // Status fora do modelo (por exemplo, pedido antigo da época das cotas): trata como encerrado,
      // para a tela esquecer a chave e deixar presentear de novo.
      return { ...base, state: 'cancelled' };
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
