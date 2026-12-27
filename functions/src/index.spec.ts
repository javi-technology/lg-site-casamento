import * as functions from './index';

describe('funções publicadas', () => {
  it('publica rsvp como HTTP', () => {
    expect(functions.rsvp.__endpoint.httpsTrigger).toBeDefined();
  });

  it('publica o descarte agendado todo dia em São Paulo', () => {
    expect(functions.purgeRsvp.__endpoint.scheduleTrigger).toMatchObject({
      schedule: '5 0 * * *',
      timeZone: 'America/Sao_Paulo',
    });
  });
});
