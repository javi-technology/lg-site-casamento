import type { GiftId } from './gifts.ts';

/**
 * Foto provisória (issue #24), neutra e sem texto, enquanto as fotos definitivas dos 20 presentes
 * não chegam. Fica em `web/public/presentes/provisoria.svg`.
 */
export const PROVISIONAL_PHOTO = '/presentes/provisoria.svg';

/**
 * Foto de cada presente: o ÚNICO lugar com caminho de foto. Para trocar pela definitiva, ponha o
 * arquivo em `web/public/presentes/` (por exemplo `/presentes/robo-aspirador.jpg`) ou use uma URL
 * `https`, troque a linha do presente aqui e grave o mesmo valor em `imageUrl` do documento em
 * `gifts`. Com a flag da #20 ligada, `check-gift-catalog` recusa a foto provisória e qualquer
 * `imageUrl` diferente desta lista.
 */
export const GIFT_PHOTOS: Readonly<Record<GiftId, string>> = {
  'pedido-de-ifood': PROVISIONAL_PHOTO,
  'noivo-certo-na-briga': PROVISIONAL_PHOTO,
  'fundo-de-compras-por-impulso': PROVISIONAL_PHOTO,
  'heranca-dos-gatos': PROVISIONAL_PHOTO,
  'mes-de-paz-no-lar': PROVISIONAL_PHOTO,
  'dose-de-mounjaro': PROVISIONAL_PHOTO,
  'pet-sitter-dos-gatos': PROVISIONAL_PHOTO,
  'panela-de-pressao-eletrica': PROVISIONAL_PHOTO,
  'adesivo-de-nicotina': PROVISIONAL_PHOTO,
  'castelinho-dos-gatos': PROVISIONAL_PHOTO,
  'batedeira-planetaria': PROVISIONAL_PHOTO,
  'robo-limpa-vidros': PROVISIONAL_PHOTO,
  'dia-de-spa-da-noiva': PROVISIONAL_PHOTO,
  'maquina-de-gelo': PROVISIONAL_PHOTO,
  'noite-extra-de-lua-de-mel': PROVISIONAL_PHOTO,
  'adega-climatizada': PROVISIONAL_PHOTO,
  'viagem-surpresa': PROVISIONAL_PHOTO,
  'robo-aspirador': PROVISIONAL_PHOTO,
  'lava-loucas': PROVISIONAL_PHOTO,
  'lava-e-seca': PROVISIONAL_PHOTO,
};

export function photoFor(id: GiftId): string {
  return GIFT_PHOTOS[id];
}

export function isProvisionalPhoto(url: string): boolean {
  return url.trim() === PROVISIONAL_PHOTO;
}
