import { giftCatalogProblems, parseCatalogCheckArgs, type GiftDoc } from './gift-catalog';

// Trava do catálogo real (issue #12): o deploy não publica a lista de presentes (#6) vazia, com os
// presentes de exemplo ou com itens incompletos. Só cita ids, nunca outros dados.

function gift(id: string, data: Record<string, unknown> = {}): GiftDoc {
  return {
    id,
    data: {
      name: 'Jogo de panelas',
      imageUrl: 'https://lara-e-greg.web.app/presentes/panelas.jpg',
      priceCents: 45000,
      quantityTotal: 2,
      quantityRemaining: 2,
      quantityReserved: 0,
      order: 1,
      ...data,
    },
  };
}

describe('giftCatalogProblems', () => {
  it('aceita um catálogo real completo', () => {
    expect(
      giftCatalogProblems([gift('panelas'), gift('tacas', { imageUrl: '/presentes/tacas.jpg' })]),
    ).toEqual([]);
  });

  it('aceita presente esgotado (restante 0, nada reservado) e reservado até o restante', () => {
    expect(
      giftCatalogProblems([
        gift('esgotado', { quantityRemaining: 0, quantityReserved: 0 }),
        gift('reservado', { quantityRemaining: 2, quantityReserved: 2, order: 2.5 }),
      ]),
    ).toEqual([]);
  });

  it('recusa o catálogo vazio', () => {
    expect(giftCatalogProblems([]).join('\n')).toContain('vazio');
  });

  it.each([
    ['marcado como exemplo', { example: true }],
    ['com "(exemplo)" no nome', { name: 'Par de taças (Exemplo)' }],
    ['com imagem de exemplo', { imageUrl: '/presentes-exemplo/tacas.svg' }],
  ])('recusa presente %s', (_label, data) => {
    const problems = giftCatalogProblems([gift('ok'), gift('par-de-tacas', data)]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('par-de-tacas');
    expect(problems[0]).toContain('exemplo');
  });

  it.each([
    ['sem nome', { name: '  ' }],
    ['sem imagem', { imageUrl: '' }],
    ['com preço zero', { priceCents: 0 }],
    ['com preço fracionado', { priceCents: 120.5 }],
    ['sem quantidade', { quantityTotal: 0 }],
    ['com quantidade como texto', { quantityTotal: '2' }],
    ['sem order (some do orderBy da lista)', { order: undefined }],
    ['com order como texto', { order: '1' }],
    ['com order infinito', { order: Number.POSITIVE_INFINITY }],
    ['sem quantityRemaining', { quantityRemaining: undefined }],
    ['com quantityRemaining como texto', { quantityRemaining: '2' }],
    ['com quantityRemaining negativo', { quantityRemaining: -1 }],
    ['com quantityRemaining fracionado', { quantityRemaining: 1.5 }],
    ['com quantityRemaining acima do total', { quantityRemaining: 3 }],
    ['sem quantityReserved', { quantityReserved: undefined }],
    ['com quantityReserved como texto', { quantityReserved: '0' }],
    ['com quantityReserved negativo', { quantityReserved: -1 }],
    ['com quantityReserved acima do restante', { quantityRemaining: 1, quantityReserved: 2 }],
  ])('recusa presente %s', (_label, data) => {
    const problems = giftCatalogProblems([gift('incompleto', data)]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('incompleto');
  });

  it('não repete o nome do presente na mensagem', () => {
    const problems = giftCatalogProblems([gift('x', { name: 'Taça secreta (exemplo)' })]);
    expect(problems.join('\n')).not.toContain('secreta');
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
