import { InjectionToken } from '@angular/core';
import { INVITATION } from './invitation';
import { buildMapUrl } from './links';

/** Dados do site que os noivos ainda vão definir. Troque os valores em `siteConfig`, abaixo. */
export interface SiteConfig {
  /** Nomes do casal, exibidos entre o título e o filete. Vazio: a página não mostra nomes. */
  coupleNames: string;
  /**
   * WhatsApp dos noivos com DDI e DDD (ex.: `+55 11 91234-5678`; só os dígitos são usados).
   * Vazio: o rodapé "Dúvidas? Fale com os noivos no WhatsApp." não aparece.
   */
  whatsappNumber: string;
  /** Mensagem que já vem escrita ao abrir a conversa no WhatsApp. Opcional. */
  whatsappMessage: string;
  /** Destino do botão "Como chegar" (abre em outra aba). */
  mapUrl: string;
}

export const siteConfig: SiteConfig = {
  coupleNames: '',
  whatsappNumber: '',
  whatsappMessage: '',
  mapUrl: buildMapUrl(`${INVITATION.venue}, ${INVITATION.address}`),
};

export const SITE_CONFIG = new InjectionToken<SiteConfig>('SITE_CONFIG', {
  providedIn: 'root',
  factory: () => siteConfig,
});
