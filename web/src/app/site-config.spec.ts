import { TestBed } from '@angular/core/testing';
import { buildWhatsAppUrl } from './links';
import { siteConfig } from './site-config';
import { SITE_CONFIG } from './site-config.model';

describe('siteConfig (dados definitivos do lançamento, issue #15)', () => {
  it('mostra os nomes do casal confirmados pelo Vinicius', () => {
    expect(siteConfig.coupleNames).toBe('Lara e Greg');
  });

  it('leva o WhatsApp dos noivos para https://wa.me/5567999985019 (DDI 55, DDD 67)', () => {
    expect(buildWhatsAppUrl(siteConfig.whatsappNumber)).toBe('https://wa.me/5567999985019');
    expect(buildWhatsAppUrl(siteConfig.whatsappNumber, siteConfig.whatsappMessage)).toBe(
      'https://wa.me/5567999985019',
    );
  });

  it('aponta o "Como chegar" para a busca do Andar43 no Google Maps', () => {
    expect(siteConfig.mapUrl).toBe(
      'https://www.google.com/maps/search/?api=1&query=' +
        encodeURIComponent(
          'Andar43, Praça Pedro Lessa, nº 110, Edifício Mirante do Vale, sala 043/07, São Paulo – SP',
        ),
    );
  });

  it('é a configuração injetada por padrão', () => {
    expect(TestBed.inject(SITE_CONFIG)).toBe(siteConfig);
  });
});

describe('siteConfig de exemplo (só para teste de layout e prints)', () => {
  it('preenche nomes e WhatsApp fictícios, sem "Greg & Lara"', async () => {
    const { siteConfig: example } = await import('./site-config.example');

    expect(example.coupleNames).not.toBe('');
    expect(example.whatsappNumber).not.toBe('');
    expect(JSON.stringify(example)).not.toMatch(/greg|lara/i);
    expect(example.mapUrl).toBe(siteConfig.mapUrl);
  });
});
