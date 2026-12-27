import { createHash } from 'node:crypto';

export interface RateLimiter {
  allow(route: string, ip: string, nowMs: number): boolean;
  keys(): IterableIterator<string>;
}

/**
 * Limite simples por IP e rota, em janela fixa e na memória da instância. Não é distribuído:
 * cada instância conta por si, o que basta para segurar abuso casual de reservas e pagamentos.
 * O IP é guardado só como hash.
 */
export function createRateLimiter(options: { limit: number; windowMs: number }): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>();

  return {
    allow(route, ip, nowMs) {
      if (windows.size > 10_000) {
        for (const [key, w] of windows) {
          if (nowMs - w.start >= options.windowMs) windows.delete(key);
        }
      }
      const key = `${route}:${createHash('sha256').update(ip).digest('hex').slice(0, 16)}`;
      const current = windows.get(key);
      if (!current || nowMs - current.start >= options.windowMs) {
        windows.set(key, { start: nowMs, count: 1 });
        return true;
      }
      current.count += 1;
      return current.count <= options.limit;
    },
    keys: () => windows.keys(),
  };
}
