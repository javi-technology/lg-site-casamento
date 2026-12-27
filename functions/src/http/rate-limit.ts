import { createHash } from 'node:crypto';

export interface RateLimiter {
  allow(route: string, ip: string, nowMs: number): boolean;
  keys(): IterableIterator<string>;
}

export interface Window {
  limit: number;
  windowMs: number;
}

export interface RateLimitOptions extends Window {
  /** Limite e janela próprios de algumas rotas; as outras usam o padrão. */
  routes?: Record<string, Window>;
}

const TEN_MINUTES = 10 * 60_000;

/**
 * Limites da função `api`, por IP. Reserva e pagamento: 20 por 10 min. Estado: 240 por 10 min,
 * acima das 120 consultas do polling de 5 s do Pix nessa janela. Cancelar: 20 por 10 min.
 */
export const API_RATE_LIMITS: RateLimitOptions = {
  limit: 20,
  windowMs: TEN_MINUTES,
  routes: {
    status: { limit: 240, windowMs: TEN_MINUTES },
    cancelar: { limit: 20, windowMs: TEN_MINUTES },
  },
};

/**
 * Limite simples por IP e rota, em janela fixa e na memória da instância. Não é distribuído:
 * cada instância conta por si, o que basta para segurar abuso casual de reservas e pagamentos.
 * O IP é guardado só como hash.
 */
export function createRateLimiter(options: RateLimitOptions): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>();

  return {
    allow(route, ip, nowMs) {
      const { limit, windowMs } = options.routes?.[route] ?? options;
      if (windows.size > 10_000) {
        const longest = Math.max(
          options.windowMs,
          ...Object.values(options.routes ?? {}).map((w) => w.windowMs),
        );
        for (const [key, w] of windows) {
          if (nowMs - w.start >= longest) windows.delete(key);
        }
      }
      const key = `${route}:${createHash('sha256').update(ip).digest('hex').slice(0, 16)}`;
      const current = windows.get(key);
      if (!current || nowMs - current.start >= windowMs) {
        windows.set(key, { start: nowMs, count: 1 });
        return true;
      }
      current.count += 1;
      return current.count <= limit;
    },
    keys: () => windows.keys(),
  };
}
