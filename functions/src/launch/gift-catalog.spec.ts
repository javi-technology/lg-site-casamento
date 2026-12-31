import { GIFT_CATALOG, type GiftId } from '../catalog/gifts';
import { GIFT_PHOTOS } from '../catalog/photos';
import { giftCatalogProblems, parseCatalogCheckArgs, type GiftDoc } from './gift-catalog';

// Trava do catálogo real (issues #12 e #24): com a flag da #20 ligada, o deploy só passa com os 20
// presentes da #24 no Firestore, com nomes e valores exatos e as fotos definitivas de
// catalog/photos.ts. Só cita ids, nunca outros dados.

/** Fotos definitivas fictícias: o mapa real ainda é provisório. */
const FINAL_PHOTOS = Object.fromEntries(
  GIFT_CATALOG.map((g) => [g.id, `/presentes/${g.id}.jpg`]),
) as Record<GiftId, string>;

/** Os 20 presentes como devem estar no Firestore, com as fotos definitivas. */
function realCatalog(): GiftDoc[] {
  return GIFT_CATALOG.map(({ id, name, priceCents, order }) => ({
    id,
    data: { name, priceCents, order, imageUrl: FINAL_PHOTOS[id] },
  }));
}

function withGift(id: string, data: Record<string, unknown>): GiftDoc[] {
  return realCatalog().map((g) => (g.id === id ? { id, data: { ...g.data, ...data } } : g));
}

describe('giftCatalogProblems', () => {
  it('aceita os 20 presentes da #24 com as fotos definitivas do mapa', () => {
    expect(giftCatalogProblems(realCatalog(), FINAL_PHOTOS)).toEqual([]);
  });

  it('não exige quantidade e ignora campos de cota antigos', () => {
    const gifts = realCatalog().map((g) => ({
      id: g.id,
      data: { ...g.data, quantityTotal: 1, quantityRemaining: 0, quantityReserved: 0 },
    }));
    expect(giftCatalogProblems(gifts, FINAL_PHOTOS)).toEqual([]);
  });

  it('recusa a foto provisória (o mapa de fotos de hoje)', () => {
    const gifts = GIFT_CATALOG.map(({ id, name, priceCents, order }) => ({
      id,
      data: { name, priceCents, order, imageUrl: GIFT_PHOTOS[id] },
    }));

    const problems = giftCatalogProblems(gifts);

    expect(problems).toHaveLength(20);
    expect(problems[0]).toBe('gifts/pedido-de-ifood: foto provisória; troque pela definitiva.');
  });

  it('recusa foto diferente da do mapa catalog/photos.ts', () => {
    const problems = giftCatalogProblems(
      withGift('robo-aspirador', { imageUrl: '/presentes/outro.jpg' }),
      FINAL_PHOTOS,
    );
    expect(problems).toEqual([
      'gifts/robo-aspirador: imageUrl diferente da foto em functions/src/catalog/photos.ts.',
    ]);
  });

  it('recusa o catálogo vazio', () => {
    expect(giftCatalogProblems([], FINAL_PHOTOS).join('\n')).toContain('vazio');
  });

  it('aponta cada presente da #24 que falta no Firestore', () => {
    const gifts = realCatalog().filter((g) => g.id !== 'lava-e-seca' && g.id !== 'viagem-surpresa');
    expect(giftCatalogProblems(gifts, FINAL_PHOTOS)).toEqual([
      'gifts/viagem-surpresa: falta no Firestore.',
      'gifts/lava-e-seca: falta no Firestore.',
    ]);
  });

  it('recusa presente fora do catálogo da #24', () => {
    const gifts = [...realCatalog(), { id: 'par-de-tacas', data: realCatalog()[0]?.data ?? {} }];
    expect(giftCatalogProblems(gifts, FINAL_PHOTOS)).toEqual([
      'gifts/par-de-tacas: fora do catálogo da issue #24.',
    ]);
  });

  it.each([
    ['nome diferente', { name: 'Um pedido de iFood!' }],
    ['valor diferente', { priceCents: 10001 }],
  ])('recusa %s do catálogo', (_label, data) => {
    expect(giftCatalogProblems(withGift('pedido-de-ifood', data), FINAL_PHOTOS)).toEqual([
      'gifts/pedido-de-ifood: nome ou valor diferente do catálogo da issue #24.',
    ]);
  });

  it.each([
    ['marcado como exemplo', { example: true }],
    ['com "(exemplo)" no nome', { name: 'Robô aspirador (Exemplo)' }],
    ['com imagem de exemplo', { imageUrl: '/presentes-exemplo/tacas.svg' }],
  ])('recusa presente %s', (_label, data) => {
    const problems = giftCatalogProblems(withGift('robo-aspirador', data), FINAL_PHOTOS);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('robo-aspirador');
    expect(problems[0]).toContain('exemplo');
  });

  it.each([
    ['sem nome', { name: '  ' }],
    ['sem imagem', { imageUrl: '' }],
    ['com preço zero', { priceCents: 0 }],
    ['com preço fracionado', { priceCents: 120.5 }],
    ['sem order (some do orderBy da lista)', { order: undefined }],
    ['com order como texto', { order: '1' }],
    ['com order infinito', { order: Number.POSITIVE_INFINITY }],
  ])('recusa presente %s', (_label, data) => {
    const problems = giftCatalogProblems(withGift('robo-aspirador', data), FINAL_PHOTOS);
    expect(problems).toEqual([
      'gifts/robo-aspirador: incompleto (name, imageUrl, priceCents, order).',
    ]);
  });

  it('não repete o nome do presente na mensagem', () => {
    const problems = giftCatalogProblems(
      withGift('robo-aspirador', { name: 'Robô secreto (exemplo)' }),
      FINAL_PHOTOS,
    );
    expect(problems.join('\n')).not.toContain('secreto');
  });
});

describe('parseCatalogCheckArgs (argumentos do check-gift-catalog)', () => {
  it.each([
    [['lg-site-casamento'], { projectId: 'lg-site-casamento', requireCatalog: false }],
    [['lg-site-casamento', '--exigir'], { projectId: 'lg-site-casamento', requireCatalog: true }],
    [['--exigir', 'lg-site-casamento'], { projectId: 'lg-site-casamento', requireCatalog: true }],
  ])('aceita %j em qualquer ordem', (args, expected) => {
    expect(parseCatalogCheckArgs(args)).toEqual(expected);
  });

  it.each([
    ['sem argumentos', []],
    ['só --exigir (não vira projeto)', ['--exigir']],
    ['argumento desconhecido', ['lg-site-casamento', '--exijir']],
    ['opção curta desconhecida', ['lg-site-casamento', '-x']],
    ['projeto começando com -', ['-lg-site-casamento']],
    ['dois projetos', ['lg-site-casamento', 'outro']],
    ['--exigir repetido com valor', ['lg-site-casamento', '--exigir=sim']],
  ])('recusa %s', (_caso, args) => {
    expect(parseCatalogCheckArgs(args)).toBeNull();
  });
});
