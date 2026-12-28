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

export const gift = (over: Partial<PublicGift> = {}): PublicGift => ({
  id: 'tacas',
  name: 'Par de taças',
  imageUrl: '/presentes-exemplo/tacas.svg',
  priceCents: 12000,
  quantityTotal: 1,
  quantityAvailable: 1,
  status: 'available',
  ...over,
});

export const view = (over: Partial<ReservationView> = {}): ReservationView => ({
  state: 'active',
  gift: {
    id: 'tacas',
    name: 'Par de taças',
    imageUrl: '/presentes-exemplo/tacas.svg',
    priceCents: 12000,
  },
  expiresAt: '2026-12-27T17:35:00.000Z',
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
