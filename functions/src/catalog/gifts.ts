/**
 * Catálogo real da lista de presentes (issue #24): 20 presentes, sem quantidade nem cota. Cada um
 * pode ser escolhido e pago por quantos convidados quiserem. O id vira a URL
 * (`/lista-de-presentes/<id>/presentear`) e o id do documento em `gifts`; `order` é a posição na
 * lista. As fotos ficam só em `photos.ts`.
 *
 * É a fonte do seed dos emuladores e da conferência `check-gift-catalog`, que compara a coleção
 * `gifts` do Firestore com esta lista antes de a flag da #20 liberar a lista em produção.
 */
export const GIFT_CATALOG = [
  { id: 'pedido-de-ifood', name: 'Um pedido de iFood', priceCents: 10000, order: 1 },
  {
    id: 'noivo-certo-na-briga',
    name: 'Oportunidade do noivo estar certo na briga',
    priceCents: 12000,
    order: 2,
  },
  {
    id: 'fundo-de-compras-por-impulso',
    name: 'Contribuição pro fundo de compras por impulso',
    priceCents: 13500,
    order: 3,
  },
  {
    id: 'heranca-dos-gatos',
    name: 'Uma contribuição para a herança dos gatos',
    priceCents: 15000,
    order: 4,
  },
  { id: 'mes-de-paz-no-lar', name: 'Um mês de paz e harmonia no lar', priceCents: 16000, order: 5 },
  {
    id: 'dose-de-mounjaro',
    name: 'Uma dose de Mounjaro do Paraguai pros noivos',
    priceCents: 17000,
    order: 6,
  },
  {
    id: 'pet-sitter-dos-gatos',
    name: 'Pet sitter para cuidar dos gatos na lua de mel',
    priceCents: 18000,
    order: 7,
  },
  {
    id: 'panela-de-pressao-eletrica',
    name: 'Panela de pressão elétrica',
    priceCents: 19000,
    order: 8,
  },
  { id: 'adesivo-de-nicotina', name: 'Adesivo de nicotina do noivo', priceCents: 11000, order: 9 },
  { id: 'castelinho-dos-gatos', name: 'Castelinho pros gatos', priceCents: 20000, order: 10 },
  { id: 'batedeira-planetaria', name: 'Batedeira planetária', priceCents: 23000, order: 11 },
  { id: 'robo-limpa-vidros', name: 'Robô limpa-vidros', priceCents: 25000, order: 12 },
  { id: 'dia-de-spa-da-noiva', name: 'Um dia de spa para a noiva', priceCents: 26000, order: 13 },
  { id: 'maquina-de-gelo', name: 'Máquina de gelo', priceCents: 28000, order: 14 },
  {
    id: 'noite-extra-de-lua-de-mel',
    name: 'Uma noite extra de lua de mel',
    priceCents: 30000,
    order: 15,
  },
  { id: 'adega-climatizada', name: 'Adega climatizada', priceCents: 35000, order: 16 },
  { id: 'viagem-surpresa', name: 'Uma viagem surpresa', priceCents: 40000, order: 17 },
  { id: 'robo-aspirador', name: 'Robô aspirador', priceCents: 45000, order: 18 },
  { id: 'lava-loucas', name: 'Máquina de lavar louça', priceCents: 50000, order: 19 },
  { id: 'lava-e-seca', name: 'Máquina lava e seca', priceCents: 100000, order: 20 },
] as const;

export type CatalogGift = (typeof GIFT_CATALOG)[number];
export type GiftId = CatalogGift['id'];
