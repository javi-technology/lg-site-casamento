import { createRateLimiter } from './rate-limit';

describe('createRateLimiter', () => {
  it('deixa passar até o limite na janela e bloqueia depois', () => {
    const limiter = createRateLimiter({ limit: 3, windowMs: 60_000 });
    const t = 1_000_000;

    expect([1, 2, 3, 4].map(() => limiter.allow('reservas', '203.0.113.1', t))).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it('conta cada IP e cada rota em separado', () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 });

    expect(limiter.allow('reservas', '203.0.113.1', 0)).toBe(true);
    expect(limiter.allow('reservas', '203.0.113.2', 0)).toBe(true);
    expect(limiter.allow('pagamentos', '203.0.113.1', 0)).toBe(true);
    expect(limiter.allow('reservas', '203.0.113.1', 0)).toBe(false);
  });

  it('libera de novo quando a janela passa', () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 });

    expect(limiter.allow('reservas', '203.0.113.1', 0)).toBe(true);
    expect(limiter.allow('reservas', '203.0.113.1', 59_999)).toBe(false);
    expect(limiter.allow('reservas', '203.0.113.1', 60_000)).toBe(true);
  });

  it('não guarda o IP em claro', () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 });

    limiter.allow('reservas', '203.0.113.1', 0);

    expect(JSON.stringify([...limiter.keys()])).not.toContain('203.0.113.1');
  });
});
