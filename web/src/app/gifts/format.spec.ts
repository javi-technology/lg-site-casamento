import type { PublicGift } from './gift-api';
import { formatPrice, giftAccessibleName, quotaText, sortSoldOutLast } from './format';

const gift = (over: Partial<PublicGift> = {}): PublicGift => ({
  id: 'tacas',
  name: 'Par de taças',
  imageUrl: '/presentes-exemplo/tacas.svg',
  priceCents: 12000,
  quantityTotal: 1,
  quantityAvailable: 1,
  status: 'available',
  ...over,
});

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

describe('quotaText', () => {
  it('cota única disponível: nada além do botão', () => {
    expect(quotaText(gift())).toBeNull();
  });

  it('com mais de uma livre: "Restam N de M"', () => {
    expect(quotaText(gift({ quantityTotal: 5, quantityAvailable: 3 }))).toBe('Restam 3 de 5');
  });

  it('com uma livre de várias: "Resta 1"', () => {
    expect(quotaText(gift({ quantityTotal: 5, quantityAvailable: 1 }))).toBe('Resta 1');
  });

  it('com todas as que restam em pagamento: o aviso, nunca "Restam 0"', () => {
    expect(quotaText(gift({ quantityTotal: 5, quantityAvailable: 0, status: 'reserved' }))).toBe(
      'Em pagamento por outra pessoa. Se o pagamento não sair, o presente volta a ficar disponível. Volte mais tarde.',
    );
    expect(quotaText(gift({ quantityAvailable: 0, status: 'reserved' }))).toContain(
      'Em pagamento por outra pessoa',
    );
  });

  it('esgotado: sem texto de cota (o card mostra "Já presenteado")', () => {
    expect(
      quotaText(gift({ quantityTotal: 5, quantityAvailable: 0, status: 'sold_out' })),
    ).toBeNull();
  });
});

describe('giftAccessibleName', () => {
  it('é "Presentear: <nome>, <preço>"', () => {
    expect(plain(giftAccessibleName(gift()))).toBe('Presentear: Par de taças, R$ 120,00');
  });
});

describe('sortSoldOutLast', () => {
  it('leva os esgotados para o fim e mantém a ordem do catálogo no resto', () => {
    const list = [
      gift({ id: 'a', status: 'sold_out' }),
      gift({ id: 'b' }),
      gift({ id: 'c', status: 'reserved' }),
      gift({ id: 'd', status: 'sold_out' }),
      gift({ id: 'e' }),
    ];

    expect(sortSoldOutLast(list).map((g) => g.id)).toEqual(['b', 'c', 'e', 'a', 'd']);
  });
});
