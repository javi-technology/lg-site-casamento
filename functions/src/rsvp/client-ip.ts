import type { Request } from 'firebase-functions/v2/https';

function header(req: Request, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * IP do cliente para o limite de envios.
 *
 * - `Fastly-Client-IP`: a borda do Firebase Hosting sobrescreve esse cabeçalho em /api/rsvp, então
 *   o cliente não consegue forjá-lo por esse caminho.
 * - Sem ele (emulador ou chamada direta à função): o último item do `X-Forwarded-For`, que é o
 *   que o proxy mais próximo viu. O primeiro item vem do cliente e não serve.
 * - Por fim, `req.ip`.
 */
export function clientIp(req: Request): string {
  const fastly = header(req, 'fastly-client-ip')?.trim();
  if (fastly) {
    return normalizeIp(fastly);
  }
  const last = header(req, 'x-forwarded-for')?.split(',').at(-1)?.trim();
  if (last) {
    return normalizeIp(last);
  }
  return normalizeIp(req.ip ?? 'unknown');
}

/**
 * IPv4 fica como está (inclusive o mapeado em IPv6). IPv6 vira o prefixo /64, que costuma ser de
 * um mesmo assinante; assim trocar o sufixo não escapa do limite.
 */
export function normalizeIp(raw: string): string {
  const ip = raw.trim().replace(/%.*$/, '').toLowerCase();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (mapped?.[1]) {
    return mapped[1];
  }
  if (!ip.includes(':')) {
    return ip;
  }
  const [head = '', tail = ''] = ip.split('::');
  const headParts = head === '' ? [] : head.split(':');
  const tailParts = ip.includes('::') ? (tail === '' ? [] : tail.split(':')) : [];
  const missing = 8 - headParts.length - tailParts.length;
  if (missing < 0) {
    return ip;
  }
  const groups = [...headParts, ...Array<string>(missing).fill('0'), ...tailParts];
  const prefix = groups.slice(0, 4).map((group) => parseInt(group, 16));
  if (prefix.some((n) => Number.isNaN(n))) {
    return ip;
  }
  return `${prefix.map((n) => n.toString(16)).join(':')}::/64`;
}
