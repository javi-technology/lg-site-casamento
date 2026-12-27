import type { Routes } from '@angular/router';
import { INVITATION } from './invitation';
import { ComingSoonPage } from './pages/coming-soon/coming-soon';
import { GiftListPage } from './pages/gift-list/gift-list';
import { GiveGiftPage } from './pages/give-gift/give-gift';

const SITE_TITLE = INVITATION.heading;

// A raiz é provisória até o convite da issue #3 (PR #8) entrar na main.
export const routes: Routes = [
  {
    path: '',
    component: ComingSoonPage,
    data: { heading: SITE_TITLE },
    title: SITE_TITLE,
  },
  {
    path: 'confirmar-presenca',
    component: ComingSoonPage,
    data: { heading: 'Confirmar presença' },
    title: `Confirmar presença · ${SITE_TITLE}`,
  },
  {
    path: 'lista-de-presentes',
    component: GiftListPage,
    title: `Lista de presentes · ${SITE_TITLE}`,
  },
  {
    path: 'lista-de-presentes/:giftId/presentear',
    component: GiveGiftPage,
    title: `Presentear · ${SITE_TITLE}`,
  },
  { path: '**', redirectTo: '' },
];
