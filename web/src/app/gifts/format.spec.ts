import * as format from './format';
import {
  formatPrice,
  giftAccessibleName,
  ownReservationBlocks,
  ownReservationText,
} from './format';
import type { ReservationState } from './gift-api';
import { gift } from '../testing';

const plain = (text: string | null) => text?.replace(/\u00a0/g, ' ') ?? null;

describe('formatPrice', () => {
  it.each([
    [12000, 'R$ 120,00'],
    [18000, 'R$ 180,00'],
    [35000, 'R$ 350,00'],
    [123456, 'R$ 1.234,56'],
    [5, 'R$ 0,05'],
  ])('%i centavos viram "%s"', (cents, text) => {
    expect(plain(formatPrice(cents))).toBe(text);
  });

  it('usa espaço inseparável entre R$ e o valor, para não quebrar a linha', () => {
    expect(formatPrice(12000)).toBe('R$\u00a0120,00');
  });
});

describe('sem cota (#24)', () => {
  it('não tem texto de cota, "Já presenteado" nem ordenação de esgotados', () => {
    expect('quotaText' in format).toBe(false);
    expect('sortSoldOutLast' in format).toBe(false);
    expect('RESERVED_BY_OTHER_TEXT' in format).toBe(false);
  });
});

describe('ownReservationText e ownReservationBlocks', () => {
  it.each([
    ['active', 'Seu pagamento está em andamento.', true],
    ['pix_pending', 'Seu pagamento está em andamento.', true],
    ['processing', 'Seu pagamento está em andamento.', true],
    ['in_process', 'Seu pagamento está em análise.', true],
    ['approved', 'Seu presente foi confirmado.', false],
    ['refunded', 'Seu pagamento foi devolvido pelo Mercado Pago.', false],
    ['cancelled', null, false],
  ] as const)('%s: "%s", troca o Presentear: %s', (state: ReservationState, line, blocks) => {
    expect(ownReservationText(state)).toBe(line);
    expect(ownReservationBlocks(state)).toBe(blocks);
  });
});

describe('giftAccessibleName', () => {
  it('é "Presentear: <nome>, <preço>"', () => {
    expect(plain(giftAccessibleName(gift()))).toBe('Presentear: Um pedido de iFood, R$ 100,00');
  });
});
