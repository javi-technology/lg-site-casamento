import * as functions from './index';

describe('funções publicadas', () => {
  it('publica só a função HTTP api e as duas agendadas (#18)', () => {
    expect(Object.keys(functions).sort()).toEqual(['api', 'expireGiftReservations', 'purgeRsvp']);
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

  it('as funções agendadas não declaram segredo', () => {
    for (const fn of [functions.purgeRsvp, functions.expireGiftReservations]) {
      const secrets = fn.__endpoint.secretEnvironmentVariables;
      expect(Array.isArray(secrets) ? secrets : []).toEqual([]);
    }
  });

  it('publica o descarte agendado todo dia em São Paulo', () => {
    expect(functions.purgeRsvp.__endpoint.scheduleTrigger).toMatchObject({
      schedule: '5 0 * * *',
      timeZone: 'America/Sao_Paulo',
    });
  });

  it('libera as reservas vencidas a cada minuto em São Paulo', () => {
    expect(functions.expireGiftReservations.__endpoint.scheduleTrigger).toMatchObject({
      schedule: 'every 1 minutes',
      timeZone: 'America/Sao_Paulo',
    });
  });

  it('a api roda em até 3 instâncias: o limite por IP dos presentes fica na memória de cada uma', () => {
    expect(functions.api.__endpoint.maxInstances).toBe(3);
  });
});
