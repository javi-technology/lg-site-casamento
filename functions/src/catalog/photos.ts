import type { GiftId } from './gifts.ts';

/**
 * Foto provisória genérica, usada antes das ilustrações e já fora do projeto. Continua reconhecida
 * para a trava: com a flag da #20 ligada, `check-gift-catalog` recusa qualquer presente com ela.
 */
export const PROVISIONAL_PHOTO = '/presentes/provisoria.svg';

/**
 * Foto de cada presente: o ÚNICO lugar com caminho de foto (issue #24). Hoje são ilustrações SVG
 * estáticas, desenhadas para o site e guardadas em `web/public/presentes/<id>.svg`; o Vinicius
 * aprovou que contam como fotos definitivas. São decorativas (o nome do presente já está no card),
 * por isso a tela usa `alt=""` e o mapa não guarda texto alternativo. Para trocar uma, ponha o
 * arquivo novo em `web/public/presentes/` (ou use uma URL `https`), mude a linha aqui e grave o
 * mesmo caminho em `imageUrl` do documento em `gifts`: com a flag da #20 ligada,
 * `check-gift-catalog` recusa o que estiver diferente deste mapa.
 */
export const GIFT_PHOTOS: Readonly<Record<GiftId, string>> = {
  'pedido-de-ifood': '/presentes/pedido-de-ifood.svg',
  'noivo-certo-na-briga': '/presentes/noivo-certo-na-briga.svg',
  'fundo-de-compras-por-impulso': '/presentes/fundo-de-compras-por-impulso.svg',
  'heranca-dos-gatos': '/presentes/heranca-dos-gatos.svg',
  'mes-de-paz-no-lar': '/presentes/mes-de-paz-no-lar.svg',
  'dose-de-mounjaro': '/presentes/dose-de-mounjaro.svg',
  'pet-sitter-dos-gatos': '/presentes/pet-sitter-dos-gatos.svg',
  'panela-de-pressao-eletrica': '/presentes/panela-de-pressao-eletrica.svg',
  'adesivo-de-nicotina': '/presentes/adesivo-de-nicotina.svg',
  'castelinho-dos-gatos': '/presentes/castelinho-dos-gatos.svg',
  'batedeira-planetaria': '/presentes/batedeira-planetaria.svg',
  'robo-limpa-vidros': '/presentes/robo-limpa-vidros.svg',
  'dia-de-spa-da-noiva': '/presentes/dia-de-spa-da-noiva.svg',
  'maquina-de-gelo': '/presentes/maquina-de-gelo.svg',
  'noite-extra-de-lua-de-mel': '/presentes/noite-extra-de-lua-de-mel.svg',
  'adega-climatizada': '/presentes/adega-climatizada.svg',
  'viagem-surpresa': '/presentes/viagem-surpresa.svg',
  'robo-aspirador': '/presentes/robo-aspirador.svg',
  'lava-loucas': '/presentes/lava-loucas.svg',
  'lava-e-seca': '/presentes/lava-e-seca.svg',
};

export function photoFor(id: GiftId): string {
  return GIFT_PHOTOS[id];
}

export function isProvisionalPhoto(url: string): boolean {
  return url.trim() === PROVISIONAL_PHOTO;
}
