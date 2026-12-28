import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface Rewrite {
  source: string;
  function?: string | { functionId: string; region?: string };
  destination?: string;
}

const config = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../firebase.json'), 'utf8'),
) as { hosting: { site?: string; rewrites: Rewrite[] } };

describe('firebase.json', () => {
  const rewrites = config.hosting.rewrites;

  it('publica o Hosting no site lara-e-greg (#12)', () => {
    expect(config.hosting.site).toBe('lara-e-greg');
  });

  it('encaminha /api/** para a função api antes do fallback da SPA', () => {
    const api = rewrites.findIndex((r) => r.source === '/api/**');
    const spa = rewrites.findIndex((r) => r.source === '**');

    expect(rewrites[api]?.function).toEqual({ functionId: 'api', region: 'us-central1' });
    expect(api).toBeGreaterThanOrEqual(0);
    expect(api).toBeLessThan(spa);
  });

  it('todo rewrite para função vai para a api: health, rsvp e webhook não são funções próprias (#18)', () => {
    const functions = rewrites.filter((r) => r.function !== undefined);

    expect(functions.map((r) => r.source)).toEqual(['/api/**']);
  });

  it('a SPA fica por último', () => {
    expect(rewrites.at(-1)).toEqual({ source: '**', destination: '/index.html' });
  });
});
