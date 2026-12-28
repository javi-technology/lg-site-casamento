// Configuração do site: troque aqui, sem mexer em outro código (ver README, "Configuração").
import { INVITATION } from './invitation';
import { buildMapUrl } from './links';
import type { SiteConfig } from './site-config.model';

export const siteConfig: SiteConfig = {
  coupleNames: 'Lara e Greg',
  whatsappNumber: '+55 67 99998-5019',
  whatsappMessage: '',
  mapUrl: buildMapUrl(`${INVITATION.venue}, ${INVITATION.address}`),
};
