import { isIPv4, isIPv6 } from 'node:net';

interface IpSource {
  headers: Record<string, string | string[] | undefined>;
  ip?: string | undefined;
}

const UNKNOWN = 'desconhecido';

/**
 * IP do cliente para o limite de requisições. O primeiro item do `x-forwarded-for` vem do próprio
 * cliente e pode ser forjado; por isso a ordem é: `fastly-client-ip` (preenchido pelo Firebase
 * Hosting), o último item do `x-forwarded-for` (acrescentado pelo proxy do Google) e `req.ip`.
 * IPv6 é agrupado pelo prefixo /64, que costuma ser de um mesmo assinante.
 */
export function clientIp(req: IpSource): string {
  const candidate =
    firstValue(req.headers['fastly-client-ip']) ??
    lastForwarded(req.headers['x-forwarded-for']) ??
    req.ip?.trim();
  return candidate ? normalize(candidate) : UNKNOWN;
}

function firstValue(header: string | string[] | undefined): string | undefined {
  const value = (Array.isArray(header) ? header[0] : header)?.trim();
  return value || undefined;
}

function lastForwarded(header: string | string[] | undefined): string | undefined {
  const items = (Array.isArray(header) ? header.join(',') : (header ?? ''))
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return items.at(-1);
}

function normalize(ip: string): string {
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip)?.[1];
  if (mapped && isIPv4(mapped)) return mapped;
  if (!isIPv6(ip)) return ip;
  const groups = expandIPv6(ip);
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    const [hi = 0, lo = 0] = groups.slice(6);
    return [hi >> 8, hi & 0xff, lo >> 8, lo & 0xff].join('.');
  }
  return `${groups
    .slice(0, 4)
    .map((g) => g.toString(16))
    .join(':')}::/64`;
}

/** Os 8 grupos de 16 bits de um IPv6 já validado (aceita IPv4 embutido no fim). */
function expandIPv6(ip: string): number[] {
  const toGroups = (part: string): number[] =>
    part
      ? part.split(':').flatMap((item) => {
          if (!item.includes('.')) return [parseInt(item, 16)];
          const [a = 0, b = 0, c = 0, d = 0] = item.split('.').map(Number);
          return [(a << 8) | b, (c << 8) | d];
        })
      : [];
  const [head = '', tail] = ip.split('::');
  const left = toGroups(head);
  if (tail === undefined) return left;
  const right = toGroups(tail);
  return [...left, ...Array<number>(8 - left.length - right.length).fill(0), ...right];
}
