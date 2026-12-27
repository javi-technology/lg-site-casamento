import type { Routes } from '@angular/router';
import { INVITATION } from './invitation';
import { ComingSoonPage } from './pages/coming-soon/coming-soon';
import { RsvpPage } from './rsvp/rsvp-page';

const SITE_TITLE = INVITATION.heading;

// A página inicial do convite chega com a #3 (PR #8); até lá a raiz é um placeholder.
export const routes: Routes = [
  {
    path: '',
    component: ComingSoonPage,
    data: { heading: SITE_TITLE },
    title: `${SITE_TITLE} · 13 de fevereiro de 2027`,
  },
  {
    path: 'confirmar-presenca',
    component: RsvpPage,
    title: `Confirmar presença · ${SITE_TITLE}`,
  },
  {
    path: 'lista-de-presentes',
    component: ComingSoonPage,
    data: { heading: 'Lista de presentes' },
    title: `Lista de presentes · ${SITE_TITLE}`,
  },
  { path: '**', redirectTo: '' },
];
