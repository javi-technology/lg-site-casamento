import type { PublicGift, ReservationState } from './gift-api';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** "R$ 120,00", com espaço inseparável entre o símbolo e o valor. */
export function formatPrice(cents: number): string {
  return BRL.format(cents / 100).replace(/\s/g, '\u00a0');
}

/** Texto do card quando todas as unidades que restam estão em pagamento (aprovado pela Ateliê). */
export const RESERVED_BY_OTHER_TEXT =
  'Em pagamento por outra pessoa. Se o pagamento não sair, o presente volta a ficar disponível. Volte mais tarde.';

/**
 * Texto de cota do card. Cota única disponível: nada. Várias: "Restam N de M" (só as livres;
 * M é o total) ou "Resta 1". Todas em pagamento: o aviso acima. Esgotado: nada (o card mostra
 * "Já presenteado").
 */
export function quotaText(gift: PublicGift): string | null {
  if (gift.status === 'sold_out') return null;
  if (gift.status === 'reserved') return RESERVED_BY_OTHER_TEXT;
  if (gift.quantityTotal <= 1) return null;
  if (gift.quantityAvailable === 1) return 'Resta 1';
  return `Restam ${String(gift.quantityAvailable)} de ${String(gift.quantityTotal)}`;
}

/**
 * Texto do card para quem tem a própria reserva neste aparelho. Reserva que já acabou (vencida ou
 * cancelada) não muda o card.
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
    case 'refund':
      return 'Seu pagamento será devolvido.';
    case 'expired':
    case 'cancelled':
      return null;
  }
}

/**
 * A reserva própria troca o "Presentear" por "Ver meu pagamento" enquanto o pagamento pode ainda
 * sair (evita pagar duas vezes) e no estorno. Confirmado mantém o card normal.
 */
export function ownReservationBlocks(state: ReservationState): boolean {
  return ['active', 'pix_pending', 'processing', 'in_process', 'refund'].includes(state);
}

export function giftAccessibleName(gift: PublicGift): string {
  return `Presentear: ${gift.name}, ${formatPrice(gift.priceCents)}`;
}

/** Esgotados no fim, o resto na ordem do catálogo. */
export function sortSoldOutLast(gifts: readonly PublicGift[]): PublicGift[] {
  return [
    ...gifts.filter((g) => g.status !== 'sold_out'),
    ...gifts.filter((g) => g.status === 'sold_out'),
  ];
}
