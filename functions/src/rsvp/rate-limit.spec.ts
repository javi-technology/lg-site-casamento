import { MemoryRateLimiter } from './memory-store';

describe('MemoryRateLimiter', () => {
  it('limita por IP numa janela fixa', async () => {
    const limiter = new MemoryRateLimiter({ max: 1, windowMs: 1000, key: 'k' });
    const t0 = new Date('2027-01-10T12:00:00Z');

    expect(await limiter.hit('1.1.1.1', t0)).toBe(true);
    expect(await limiter.hit('1.1.1.1', t0)).toBe(false);
    expect(await limiter.hit('1.1.1.1', new Date(t0.getTime() + 1000))).toBe(true);
  });
});
