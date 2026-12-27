import type { Routes } from '@angular/router';
import { INVITATION } from './invitation';
import { ComingSoonPage } from './pages/coming-soon/coming-soon';
import { HomePage } from './pages/home/home';
import { RsvpPage } from './rsvp/rsvp-page';

const SITE_TITLE = INVITATION.heading;

export const routes: Routes = [
  { path: '', component: HomePage, title: `${SITE_TITLE} · 13 de fevereiro de 2027` },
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
