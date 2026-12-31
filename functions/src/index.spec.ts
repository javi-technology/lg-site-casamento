import * as functions from './index';

describe('funções publicadas', () => {
  it('publica só a função HTTP api e o descarte agendado do RSVP (#18, #24)', () => {
    expect(Object.keys(functions).sort()).toEqual(['api', 'purgeRsvp']);
    expect(functions.api.__endpoint.httpsTrigger).toBeDefined();
  });

  it('health, rsvp e mercadoPagoWebhook deixam de ser funções separadas (#18)', () => {
    for (const name of ['health', 'rsvp', 'mercadoPagoWebhook']) {
      expect(functions).not.toHaveProperty(name);
    }
  });

  it('a api declara os segredos de todas as rotas HTTP', () => {
    const vars = functions.api.__endpoint.secretEnvironmentVariables;
    const secrets = Array.isArray(vars) ? vars.map((s) => s.key) : [];
    expect(secrets.sort()).toEqual([
      'MERCADO_PAGO_ACCESS_TOKEN',
      'MERCADO_PAGO_PUBLIC_KEY',
      'MERCADO_PAGO_WEBHOOK_SECRET',
      'RSVP_IP_HMAC_KEY',
    ]);
  });

  it('a função agendada não declara segredo', () => {
    const secrets = functions.purgeRsvp.__endpoint.secretEnvironmentVariables;
    expect(Array.isArray(secrets) ? secrets : []).toEqual([]);
  });

  it('publica o descarte agendado todo dia em São Paulo', () => {
    expect(functions.purgeRsvp.__endpoint.scheduleTrigger).toMatchObject({
      schedule: '5 0 * * *',
      timeZone: 'America/Sao_Paulo',
    });
  });

  it('não tem job de expiração de reservas: sem cota, nada fica preso (#24)', () => {
    expect(functions).not.toHaveProperty('expireGiftReservations');
  });

  it('a api roda em até 3 instâncias: o limite por IP dos presentes fica na memória de cada uma', () => {
    expect(functions.api.__endpoint.maxInstances).toBe(3);
  });
});
