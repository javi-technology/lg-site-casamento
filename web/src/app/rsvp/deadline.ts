/**
 * Prazo para responder: 13/01/2027 às 23h59 em São Paulo (UTC-3, sem horário de verão).
 * A tela usa só para mostrar o estado de prazo encerrado; quem decide é o servidor.
 */
export const RSVP_DEADLINE = new Date('2027-01-13T23:59:59.999-03:00');

export function isRsvpOpen(now: Date): boolean {
  return now.getTime() <= RSVP_DEADLINE.getTime();
}
