// Exemplo de configuração preenchida, com dados fictícios. Não é usado no site publicado: só na
// configuração "exemplo" do Angular (`ng serve --configuration exemplo`), que substitui
// site-config.ts por este arquivo para o teste de layout e os prints.
import { INVITATION } from './invitation';
import { buildMapUrl } from './links';
import type { SiteConfig } from './site-config.model';

export const siteConfig: SiteConfig = {
  coupleNames: 'Ana & Bruno',
  whatsappNumber: '+55 11 90000-0000',
  whatsappMessage: 'Olá! Tenho uma dúvida sobre o casamento.',
  mapUrl: buildMapUrl(`${INVITATION.venue}, ${INVITATION.address}`),
};
