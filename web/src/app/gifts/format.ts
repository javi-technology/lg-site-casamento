import type { PublicGift, ReservationState } from './gift-api';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** "R$ 120,00", com espaço inseparável entre o símbolo e o valor. */
export function formatPrice(cents: number): string {
  return BRL.format(cents / 100).replace(/\s/g, '\u00a0');
}

/**
 * Linha do card para quem tem o próprio pagamento neste aparelho. Pedido cancelado não muda o
 * card.
 */
export function ownReservationText(state: ReservationState): string | null {
  switch (state) {
    case 'active':
    case 'pix_pending':
    case 'processing':
      return 'Seu pagamento está em andamento.';
    case 'in_process':
      return 'Seu pagamento está em análise.';
    case 'approved':
      return 'Seu presente foi confirmado.';
    case 'refunded':
      return 'Seu pagamento foi devolvido pelo Mercado Pago.';
    case 'cancelled':
      return null;
  }
}

/**
 * O pagamento próprio troca o "Presentear" por "Ver meu pagamento" enquanto pode ainda sair, para
 * ninguém pagar duas vezes sem querer. Confirmado ou devolvido, o "Presentear" volta: sem cota,
 * dá para presentear de novo.
 */
export function ownReservationBlocks(state: ReservationState): boolean {
  return ['active', 'pix_pending', 'processing', 'in_process'].includes(state);
}

export function giftAccessibleName(gift: PublicGift): string {
  return `Presentear: ${gift.name}, ${formatPrice(gift.priceCents)}`;
}
