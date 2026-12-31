import { signal, type Provider } from '@angular/core';
import type { PublicGift, ReservationView } from './gifts/gift-api';
import { SiteFlags } from './site-flags';
import type { SiteConfig } from './site-config.model';

/** Texto visível normalizado (espaços e espaço inseparável viram um espaço). */
export function text(el: Element | null | undefined): string {
  return (el?.textContent ?? '').replace(/[\s\u00a0]+/g, ' ').trim();
}

export function normalize(value: string | null | undefined): string {
  return (value ?? '').replace(/[\s\u00a0]+/g, ' ').trim();
}

/**
 * Frase com o link do WhatsApp: devolve o texto do parágrafo e o do link. O ponto final fica dentro
 * do link, para nunca ficar sozinho numa linha, e não há trecho sem quebra que estoure o alerta.
 */
export function whatsappSentence(link: Element | null | undefined) {
  return {
    sentence: text(link?.closest('p')),
    link: text(link),
    nowrap: link?.closest('p')?.querySelector('.whitespace-nowrap') != null,
  };
}

/** Promessa controlada pelo teste. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export const TEST_CONFIG: SiteConfig = {
  coupleNames: 'Ana & Bruno',
  whatsappNumber: '+55 11 90000-0000',
  whatsappMessage: '',
  mapUrl: 'https://example.test/mapa',
};

/** Ilustração do presente de teste (o mapa de fotos fica em functions/src/catalog/photos.ts). */
export const PHOTO = '/presentes/pedido-de-ifood.svg';

export const gift = (over: Partial<PublicGift> = {}): PublicGift => ({
  id: 'pedido-de-ifood',
  name: 'Um pedido de iFood',
  imageUrl: PHOTO,
  priceCents: 10000,
  ...over,
});

export const view = (over: Partial<ReservationView> = {}): ReservationView => ({
  state: 'active',
  gift: { id: 'pedido-de-ifood', name: 'Um pedido de iFood', imageUrl: PHOTO, priceCents: 10000 },
  donor: { name: 'Ana', message: 'Felicidades!', email: 'ana@example.com' },
  pix: null,
  lastResult: null,
  ...over,
});

/** Flag da lista de presentes (#20) já resolvida, sem chamar /api/site. */
export function provideGiftsFlag(enabled: boolean): Provider {
  const flags: Pick<SiteFlags, 'giftsEnabled' | 'load'> = {
    giftsEnabled: signal(enabled).asReadonly(),
    load: () => Promise.resolve(enabled),
  };
  return { provide: SiteFlags, useValue: flags };
}
