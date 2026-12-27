import { isRsvpOpen } from './deadline';

describe('prazo na tela (13/01/2027 às 23h59 em São Paulo)', () => {
  it('fica aberto até o último segundo de 13/01/2027', () => {
    expect(isRsvpOpen(new Date('2027-01-13T23:59:59-03:00'))).toBe(true);
  });

  it('fecha à meia-noite de 14/01/2027', () => {
    expect(isRsvpOpen(new Date('2027-01-14T00:00:00-03:00'))).toBe(false);
  });
});
