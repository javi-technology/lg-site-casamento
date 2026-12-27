/**
 * Validação do documento de quem confirma presença (RG ou CPF), na tela.
 *
 * O servidor repete a mesma regra (functions/src/rsvp/document.ts) e nunca confia no navegador;
 * mantenha os dois arquivos iguais.
 */

export type DocumentType = 'cpf' | 'rg';

export type DocumentError = 'missing' | 'invalid-cpf' | 'invalid-rg';

export type ParsedDocument =
  { ok: true; type: DocumentType; value: string } | { ok: false; error: DocumentError };

const RG_PATTERN = /^[A-Z0-9/]{5,14}$/;

/** Tamanho máximo do que a pessoa digita (com pontos e espaços), para barrar abuso. */
export const MAX_DOCUMENT_INPUT = 40;

/** Retira pontos, traços e espaços; letras ficam maiúsculas. */
export function stripDocument(raw: string): string {
  return raw.replace(/[.\-\s]/g, '').toUpperCase();
}

/** CPF com 11 dígitos, dígitos verificadores corretos e sem sequência repetida. */
export function isValidCpf(digits: string): boolean {
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) {
    return false;
  }
  const numbers = Array.from(digits, Number);
  const checkDigit = (length: number): number => {
    let sum = 0;
    for (let i = 0; i < length; i++) {
      sum += (numbers[i] ?? 0) * (length + 1 - i);
    }
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return checkDigit(9) === numbers[9] && checkDigit(10) === numbers[10];
}

/** 11 dígitos é CPF; qualquer outro valor é RG (5 a 14 caracteres, sem validação de dígito). */
export function parseDocument(raw: unknown): ParsedDocument {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'missing' };
  }
  if (raw.length > MAX_DOCUMENT_INPUT) {
    return { ok: false, error: 'invalid-rg' };
  }
  const value = stripDocument(raw);
  if (value === '') {
    return { ok: false, error: 'missing' };
  }
  if (/^\d{11}$/.test(value)) {
    return isValidCpf(value)
      ? { ok: true, type: 'cpf', value }
      : { ok: false, error: 'invalid-cpf' };
  }
  return RG_PATTERN.test(value)
    ? { ok: true, type: 'rg', value }
    : { ok: false, error: 'invalid-rg' };
}

/** 000.000.000-00, para mostrar o CPF ao sair do campo. */
export function formatCpf(digits: string): string {
  return digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
}
