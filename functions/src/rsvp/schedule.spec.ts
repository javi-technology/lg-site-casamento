import { PURGE_SCHEDULE } from './schedule';

describe('agenda do descarte', () => {
  it('roda todo dia logo depois da meia-noite em São Paulo', () => {
    expect(PURGE_SCHEDULE).toEqual({ schedule: '5 0 * * *', timeZone: 'America/Sao_Paulo' });
  });
});
