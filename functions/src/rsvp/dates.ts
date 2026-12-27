/**
 * Datas do evento, todas no fuso America/Sao_Paulo. Desde 2019 o Brasil não tem horário de verão,
 * então São Paulo é sempre UTC-3.
 */

/** Último instante para responder: 13/01/2027 às 23h59 (até o fim do minuto). */
export const RSVP_DEADLINE = new Date('2027-01-13T23:59:59.999-03:00');

/** Descarte dos dados: 15/03/2027, 30 dias depois do casamento (13/02/2027). */
export const PURGE_AT = new Date('2027-03-15T00:00:00.000-03:00');

export function isBeforeDeadline(now: Date): boolean {
  return now.getTime() <= RSVP_DEADLINE.getTime();
}

export function isPurgeDue(now: Date): boolean {
  return now.getTime() >= PURGE_AT.getTime();
}
