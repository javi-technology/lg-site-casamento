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
  it('publica o Hosting no site lara-e-greg (#12)', () => {
    expect(config.hosting.site).toBe('lara-e-greg');
  });

  it('encaminha /api/rsvp e /api/rsvp/session para a função rsvp antes do fallback da SPA', () => {
    const rewrites = config.hosting.rewrites;
    const spa = rewrites.findIndex((r) => r.source === '**');

    for (const source of ['/api/rsvp', '/api/rsvp/session']) {
      const index = rewrites.findIndex((r) => r.source === source);
      expect(rewrites[index]?.function).toBe('rsvp');
      expect(index).toBeLessThan(spa);
    }
  });

  it('as rotas do RSVP vêm antes de /api/**, que vai para a função api (#6)', () => {
    const rewrites = config.hosting.rewrites;
    const api = rewrites.findIndex((r) => r.source === '/api/**');
    const spa = rewrites.findIndex((r) => r.source === '**');

    expect(rewrites[api]?.function).toEqual({ functionId: 'api', region: 'us-central1' });
    expect(api).toBeLessThan(spa);
    for (const source of ['/api/rsvp', '/api/rsvp/session']) {
      expect(rewrites.findIndex((r) => r.source === source)).toBeLessThan(api);
    }
  });
});
