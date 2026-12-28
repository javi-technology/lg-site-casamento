import { INVITATION } from './invitation';

/** Título do site: "<nomes do casal> · Vamos nos casar", ou só o título se não houver nomes. */
export function siteTitle(coupleNames: string): string {
  const names = coupleNames.trim();
  return names ? `${names} · ${INVITATION.heading}` : INVITATION.heading;
}
