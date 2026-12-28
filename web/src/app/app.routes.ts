import type { Routes } from '@angular/router';
import { giftsEnabledGuard } from './gifts/gifts-guard';
import { GiftListPage } from './pages/gift-list/gift-list';
import { GiveGiftPage } from './pages/give-gift/give-gift';
import { HomePage } from './pages/home/home';
import { RsvpPage } from './rsvp/rsvp-page';
import { siteConfig } from './site-config';
import { siteTitle } from './site-title';

// Mesma fonte do <title> e do og:title estáticos de index.html (conferido em index.spec.ts).
const SITE_TITLE = siteTitle(siteConfig.coupleNames);

// As rotas da lista de presentes (#6) só abrem com a flag config/site.giftsEnabled ligada (#20).
export const routes: Routes = [
  { path: '', component: HomePage, title: SITE_TITLE },
  {
    path: 'confirmar-presenca',
    component: RsvpPage,
    title: `Confirmar presença · ${SITE_TITLE}`,
  },
  {
    path: 'lista-de-presentes',
    component: GiftListPage,
    canActivate: [giftsEnabledGuard],
    title: `Lista de presentes · ${SITE_TITLE}`,
  },
  {
    path: 'lista-de-presentes/:giftId/presentear',
    component: GiveGiftPage,
    canActivate: [giftsEnabledGuard],
    title: `Presentear · ${SITE_TITLE}`,
  },
  { path: '**', redirectTo: '' },
];
