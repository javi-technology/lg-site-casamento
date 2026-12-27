import { createHash } from 'node:crypto';

/** Nome completo com até 120 caracteres (o campo da tela tem o mesmo limite). */
export const MAX_NAME_LENGTH = 120;

/** Apara as pontas e junta espaços repetidos (é o nome que fica gravado). */
export function cleanName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

/** Forma de comparação: sem acento, sem caixa e sem espaços extras. */
export function normalizeName(raw: string): string {
  return cleanName(raw).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function hasFirstAndLastName(raw: string): boolean {
  return cleanName(raw).split(' ').length >= 2;
}

/**
 * Chave opaca da resposta: SHA-256 do nome normalizado. Duas respostas com o mesmo nome caem no
 * mesmo documento, o que torna a checagem de nome duplicado atômica, e o ID não revela o nome.
 */
export function nameKey(raw: string): string {
  return createHash('sha256').update(normalizeName(raw)).digest('hex');
}
