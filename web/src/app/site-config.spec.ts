import { TestBed } from '@angular/core/testing';
import { SITE_CONFIG, siteConfig } from './site-config';

describe('siteConfig (padrões provisórios)', () => {
  it('não define nomes do casal nem número de WhatsApp', () => {
    expect(siteConfig.coupleNames).toBe('');
    expect(siteConfig.whatsappNumber).toBe('');
  });

  it('aponta o "Como chegar" para a busca do Andar43 no Google Maps', () => {
    expect(siteConfig.mapUrl).toBe(
      'https://www.google.com/maps/search/?api=1&query=' +
        encodeURIComponent(
          'Andar43, Praça Pedro Lessa, nº 110, Edifício Mirante do Vale, sala 043/07, São Paulo – SP',
        ),
    );
  });

  it('nunca traz os nomes de referência "Greg & Lara"', () => {
    expect(JSON.stringify(siteConfig)).not.toMatch(/greg|lara/i);
  });

  it('é a configuração injetada por padrão', () => {
    expect(TestBed.inject(SITE_CONFIG)).toBe(siteConfig);
  });
});
