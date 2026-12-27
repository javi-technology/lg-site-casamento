import { createHash, randomBytes } from 'node:crypto';

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Token de edição opaco: 32 bytes aleatórios, sem nenhum dado pessoal. */
export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}
