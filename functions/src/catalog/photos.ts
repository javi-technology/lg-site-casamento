import type { GiftId } from './gifts.ts';

/** Foto de um presente: caminho (em `web/public` ou URL `https`) e texto alternativo. */
export interface GiftPhoto {
  src: string;
  /** Descreve a imagem para leitor de tela; o nome do presente já vem no título do card. */
  alt: string;
}

/**
 * Foto provisória genérica, usada antes das ilustrações e já fora do projeto. Continua reconhecida
 * para a trava: com a flag da #20 ligada, `check-gift-catalog` recusa qualquer presente com ela.
 */
export const PROVISIONAL_PHOTO = '/presentes/provisoria.svg';

const photo = (id: GiftId, alt: string): GiftPhoto => ({ src: `/presentes/${id}.svg`, alt });

/**
 * Foto de cada presente: o ÚNICO lugar com caminho de foto (issue #24). Hoje são ilustrações SVG
 * estáticas, desenhadas para o site e guardadas em `web/public/presentes/<id>.svg`; o Vinicius
 * aprovou que contam como fotos definitivas. Para trocar uma, ponha o arquivo novo em
 * `web/public/presentes/` (ou use uma URL `https`), mude a linha aqui e grave os mesmos `src` e
 * `alt` em `imageUrl` e `imageAlt` do documento em `gifts`: com a flag da #20 ligada,
 * `check-gift-catalog` recusa o que estiver diferente deste mapa.
 */
export const GIFT_PHOTOS: Readonly<Record<GiftId, GiftPhoto>> = {
  'pedido-de-ifood': photo(
    'pedido-de-ifood',
    'Ilustração de uma sacola de delivery com comida quentinha',
  ),
  'noivo-certo-na-briga': photo(
    'noivo-certo-na-briga',
    'Ilustração de dois balões de conversa, um deles com um sinal de certo',
  ),
  'fundo-de-compras-por-impulso': photo(
    'fundo-de-compras-por-impulso',
    'Ilustração de duas sacolas de compras com um coração e uma estrela',
  ),
  'heranca-dos-gatos': photo(
    'heranca-dos-gatos',
    'Ilustração de um gato sentado ao lado de uma pilha de moedas',
  ),
  'mes-de-paz-no-lar': photo(
    'mes-de-paz-no-lar',
    'Ilustração de uma casa com um coração no telhado',
  ),
  'dose-de-mounjaro': photo('dose-de-mounjaro', 'Ilustração de uma caneta de aplicação de remédio'),
  'pet-sitter-dos-gatos': photo(
    'pet-sitter-dos-gatos',
    'Ilustração de um pote de ração com um peixinho e um coração',
  ),
  'panela-de-pressao-eletrica': photo(
    'panela-de-pressao-eletrica',
    'Ilustração de uma panela de pressão elétrica com painel',
  ),
  'adesivo-de-nicotina': photo(
    'adesivo-de-nicotina',
    'Ilustração de um adesivo retangular para a pele',
  ),
  'castelinho-dos-gatos': photo(
    'castelinho-dos-gatos',
    'Ilustração de um arranhador de gato em torre, com plataformas',
  ),
  'batedeira-planetaria': photo(
    'batedeira-planetaria',
    'Ilustração de uma batedeira planetária com a tigela',
  ),
  'robo-limpa-vidros': photo(
    'robo-limpa-vidros',
    'Ilustração de um robô limpando o vidro de uma janela',
  ),
  'dia-de-spa-da-noiva': photo(
    'dia-de-spa-da-noiva',
    'Ilustração de pedras de massagem empilhadas e uma folha',
  ),
  'maquina-de-gelo': photo(
    'maquina-de-gelo',
    'Ilustração de uma máquina de gelo com cubos de gelo',
  ),
  'noite-extra-de-lua-de-mel': photo(
    'noite-extra-de-lua-de-mel',
    'Ilustração de uma lua crescente entre estrelas',
  ),
  'adega-climatizada': photo(
    'adega-climatizada',
    'Ilustração de uma adega climatizada com garrafas de vinho deitadas',
  ),
  'viagem-surpresa': photo('viagem-surpresa', 'Ilustração de uma mala de viagem e um avião'),
  'robo-aspirador': photo(
    'robo-aspirador',
    'Ilustração de um robô aspirador redondo visto de cima',
  ),
  'lava-loucas': photo(
    'lava-loucas',
    'Ilustração de uma máquina de lavar louça com pratos e um copo',
  ),
  'lava-e-seca': photo('lava-e-seca', 'Ilustração de uma máquina lava e seca com a porta redonda'),
};

export function photoFor(id: GiftId): GiftPhoto {
  return GIFT_PHOTOS[id];
}

export function isProvisionalPhoto(url: string): boolean {
  return url.trim() === PROVISIONAL_PHOTO;
}
