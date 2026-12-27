import type { Routes } from '@angular/router';
import { INVITATION } from './invitation';
import { ComingSoonPage } from './pages/coming-soon/coming-soon';
import { GiftListPage } from './pages/gift-list/gift-list';
import { GiveGiftPage } from './pages/give-gift/give-gift';
import { HomePage } from './pages/home/home';

const SITE_TITLE = INVITATION.heading;

export const routes: Routes = [
  { path: '', component: HomePage, title: `${SITE_TITLE} · 13 de fevereiro de 2027` },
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
