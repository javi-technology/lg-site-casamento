import { createHash, createHmac, randomBytes } from 'node:crypto';

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Token de edição opaco: 32 bytes aleatórios, sem nenhum dado pessoal. */
export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * HMAC-SHA-256 com chave secreta. Usado no IP do limite de envios: o espaço do IPv4 é pequeno, e
 * um SHA-256 puro seria revertido por força bruta; sem a chave, o hash não revela o IP.
 */
export function hmacSha256(key: string, value: string): string {
  return createHmac('sha256', key).update(value).digest('hex');
}
