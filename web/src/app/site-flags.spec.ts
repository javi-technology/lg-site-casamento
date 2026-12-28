import { TestBed } from '@angular/core/testing';
import { FETCH } from './gifts/gift-api';
import { FLAGS_TIMEOUT_MS, SiteFlags } from './site-flags';

// Flag da lista de presentes (issue #20), lida em GET /api/site antes da primeira renderização.
// Falha, resposta estranha ou espera longa contam como desligada, nunca como ligada.

type Reply = { status: number; body: string } | 'network' | 'pending';

function setup(reply: Reply, timeoutMs = 50) {
  const urls: string[] = [];
  const fetchFn = (input: string | URL | Request) => {
    urls.push(input instanceof Request ? input.url : input.toString());
    if (reply === 'network') return Promise.reject(new TypeError('Failed to fetch'));
    if (reply === 'pending') return new Promise<Response>(() => undefined);
    return Promise.resolve(new Response(reply.body, { status: reply.status }));
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: FETCH, useValue: fetchFn },
      { provide: FLAGS_TIMEOUT_MS, useValue: timeoutMs },
    ],
  });
  return { flags: TestBed.inject(SiteFlags), urls };
}

describe('SiteFlags', () => {
  it('começa desligada, antes de ler a flag', () => {
    const { flags, urls } = setup({ status: 200, body: '{"giftsEnabled":true}' });

    expect(flags.giftsEnabled()).toBe(false);
    expect(urls).toEqual([]);
  });

  it('lê a flag em GET /api/site e liga com giftsEnabled true', async () => {
    const { flags, urls } = setup({ status: 200, body: '{"giftsEnabled":true}' });

    expect(await flags.load()).toBe(true);
    expect(flags.giftsEnabled()).toBe(true);
    expect(urls).toEqual(['/api/site']);
  });

  it('busca uma vez só, mesmo com várias chamadas', async () => {
    const { flags, urls } = setup({ status: 200, body: '{"giftsEnabled":true}' });

    await Promise.all([flags.load(), flags.load()]);
    await flags.load();

    expect(urls).toHaveLength(1);
  });

  it.each<[string, Reply]>([
    ['giftsEnabled false', { status: 200, body: '{"giftsEnabled":false}' }],
    ['giftsEnabled como texto', { status: 200, body: '{"giftsEnabled":"true"}' }],
    ['sem o campo', { status: 200, body: '{}' }],
    ['JSON nulo', { status: 200, body: 'null' }],
    ['HTML no lugar de JSON (SPA sem api)', { status: 200, body: '<!doctype html>' }],
    ['erro 404', { status: 404, body: '{"giftsEnabled":true}' }],
    ['erro 500', { status: 500, body: '{"error":"internal"}' }],
    ['falha de rede', 'network'],
  ])('fica desligada com %s', async (_caso, reply) => {
    const { flags } = setup(reply);

    expect(await flags.load()).toBe(false);
    expect(flags.giftsEnabled()).toBe(false);
  });

  it('fica desligada se a resposta demorar mais que o limite', async () => {
    const { flags } = setup('pending', 10);

    expect(await flags.load()).toBe(false);
    expect(flags.giftsEnabled()).toBe(false);
  });

  it('espera no máximo 3 segundos por padrão', () => {
    expect(TestBed.inject(FLAGS_TIMEOUT_MS)).toBe(3000);
  });
});
