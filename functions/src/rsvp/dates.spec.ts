import { isBeforeDeadline, isPurgeDue, PURGE_AT, RSVP_DEADLINE } from './dates';

describe('prazo de resposta (13/01/2027 às 23h59 em São Paulo)', () => {
  it('fica no fim do dia 13/01/2027 no horário de São Paulo (UTC-3)', () => {
    expect(RSVP_DEADLINE.toISOString()).toBe('2027-01-14T02:59:59.999Z');
  });

  it('aceita antes do prazo', () => {
    expect(isBeforeDeadline(new Date('2027-01-13T12:00:00-03:00'))).toBe(true);
  });

  it('aceita no limite, às 23h59min59s de 13/01/2027', () => {
    expect(isBeforeDeadline(new Date('2027-01-13T23:59:59-03:00'))).toBe(true);
  });

  it('recusa à meia-noite de 14/01/2027 e depois', () => {
    expect(isBeforeDeadline(new Date('2027-01-14T00:00:00-03:00'))).toBe(false);
    expect(isBeforeDeadline(new Date('2027-02-01T10:00:00-03:00'))).toBe(false);
  });
});

describe('data de descarte (15/03/2027 em São Paulo)', () => {
  it('começa à 0h de 15/03/2027 em São Paulo', () => {
    expect(PURGE_AT.toISOString()).toBe('2027-03-15T03:00:00.000Z');
  });

  it('não descarta antes', () => {
    expect(isPurgeDue(new Date('2027-03-14T23:59:59-03:00'))).toBe(false);
  });

  it('descarta a partir de 15/03/2027', () => {
    expect(isPurgeDue(new Date('2027-03-15T00:00:00-03:00'))).toBe(true);
    expect(isPurgeDue(new Date('2027-04-01T00:00:00-03:00'))).toBe(true);
  });
});
