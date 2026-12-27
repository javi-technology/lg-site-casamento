import * as functions from './index';

describe('funções publicadas', () => {
  it('publica rsvp como HTTP', () => {
    expect(functions.rsvp.__endpoint.httpsTrigger).toBeDefined();
  });

  it('rsvp lê a chave do HMAC do IP no Secret Manager', () => {
    expect(functions.rsvp.__endpoint.secretEnvironmentVariables).toEqual([
      expect.objectContaining({ key: 'RSVP_IP_HMAC_KEY' }),
    ]);
  });

  it('publica o descarte agendado todo dia em São Paulo', () => {
    expect(functions.purgeRsvp.__endpoint.scheduleTrigger).toMatchObject({
      schedule: '5 0 * * *',
      timeZone: 'America/Sao_Paulo',
    });
  });

  it('publica junto as funções da lista de presentes (#6)', () => {
    expect(functions.api.__endpoint.httpsTrigger).toBeDefined();
    expect(functions.mercadoPagoWebhook.__endpoint.httpsTrigger).toBeDefined();
    expect(functions.expireGiftReservations.__endpoint.scheduleTrigger).toMatchObject({
      schedule: 'every 1 minutes',
      timeZone: 'America/Sao_Paulo',
    });
    expect(functions.health.__endpoint.httpsTrigger).toBeDefined();
  });

  it('a api roda em até 3 instâncias: o limite por IP fica na memória de cada uma', () => {
    expect(functions.api.__endpoint.maxInstances).toBe(3);
  });
});
