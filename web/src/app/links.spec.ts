import { buildMapUrl, buildWhatsAppUrl } from './links';

describe('buildMapUrl', () => {
  it('monta a busca do Google Maps com a consulta codificada', () => {
    expect(buildMapUrl('Andar43, Praça Pedro Lessa, nº 110, sala 043/07, São Paulo – SP')).toBe(
      'https://www.google.com/maps/search/?api=1&query=' +
        'Andar43%2C%20Pra%C3%A7a%20Pedro%20Lessa%2C%20n%C2%BA%20110%2C%20sala%20043%2F07%2C%20' +
        'S%C3%A3o%20Paulo%20%E2%80%93%20SP',
    );
  });
});

describe('buildWhatsAppUrl', () => {
  it('não monta link quando o número está vazio', () => {
    expect(buildWhatsAppUrl('')).toBeNull();
    expect(buildWhatsAppUrl('   ')).toBeNull();
  });

  it('não monta link quando o número não tem dígitos', () => {
    expect(buildWhatsAppUrl('+ ( ) -')).toBeNull();
  });

  it('usa só os dígitos do número no wa.me', () => {
    expect(buildWhatsAppUrl('+55 (11) 98765-4321')).toBe('https://wa.me/5511987654321');
  });

  it('acrescenta o texto inicial codificado quando informado', () => {
    expect(buildWhatsAppUrl('5511987654321', 'Olá! Dúvida sobre o casamento & a festa?')).toBe(
      'https://wa.me/5511987654321?text=Ol%C3%A1!%20D%C3%BAvida%20sobre%20o%20casamento%20%26%20a%20festa%3F',
    );
  });

  it('ignora texto inicial em branco', () => {
    expect(buildWhatsAppUrl('5511987654321', '  ')).toBe('https://wa.me/5511987654321');
  });
});
