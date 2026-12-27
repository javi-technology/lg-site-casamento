// Configuração do site: troque aqui, sem mexer em outro código (ver README, "Configuração").
import { INVITATION } from './invitation';
import { buildMapUrl } from './links';
import type { SiteConfig } from './site-config.model';

export const siteConfig: SiteConfig = {
  coupleNames: '',
  whatsappNumber: '',
  whatsappMessage: '',
  mapUrl: buildMapUrl(`${INVITATION.venue}, ${INVITATION.address}`),
};
