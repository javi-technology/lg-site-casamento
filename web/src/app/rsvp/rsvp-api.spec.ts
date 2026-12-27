import { TestBed } from '@angular/core/testing';
import { FETCH, RsvpApi } from './rsvp-api';

function setup(reply: (url: string, init: RequestInit) => Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  TestBed.configureTestingModule({
    providers: [
      {
        provide: FETCH,
        useValue: (url: string, init: RequestInit) => {
          calls.push({ url, init });
          return reply(url, init);
        },
      },
    ],
  });
  return { api: TestBed.inject(RsvpApi), calls };
}

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

describe('RsvpApi.submit', () => {
  const payload = { name: 'Ana Souza', attending: true, document: '52998224725', website: '' };

  it('envia por POST em JSON para /api/rsvp e devolve o sucesso', async () => {
    const { api, calls } = setup(() =>
      json(200, { ok: true, editToken: 't', name: 'Ana Souza', attending: true, updated: false }),
    );

    const result = await api.submit(payload);

    expect(calls[0]?.url).toBe('/api/rsvp');
    expect(calls[0]?.init.method).toBe('POST');
    expect(JSON.parse(calls[0]?.init.body as string)).toEqual(payload);
    expect(result).toEqual({
      kind: 'ok',
      editToken: 't',
      name: 'Ana Souza',
      attending: true,
      updated: false,
    });
  });

  it('traduz validação, nome duplicado e prazo', async () => {
    let reply = json(400, { ok: false, error: 'invalid', fields: { document: 'invalid-cpf' } });
    const { api } = setup(() => reply);
    expect(await api.submit(payload)).toEqual({
      kind: 'invalid',
      fields: { document: 'invalid-cpf' },
    });

    reply = json(409, { ok: false, error: 'duplicate-name' });
    expect(await api.submit(payload)).toEqual({ kind: 'duplicate-name' });

    reply = json(409, { ok: false, error: 'session-expired' });
    expect(await api.submit(payload)).toEqual({ kind: 'session-expired' });

    reply = json(410, { ok: false, error: 'deadline' });
    expect(await api.submit(payload)).toEqual({ kind: 'deadline' });
  });

  it('trata limite, falha do servidor e falha de rede como erro de rede', async () => {
    let reply: Promise<Response> = json(429, { ok: false, error: 'rate-limited' });
    const { api } = setup(() => reply);
    expect(await api.submit(payload)).toEqual({ kind: 'network' });

    reply = json(503, { ok: false, error: 'unavailable' });
    expect(await api.submit(payload)).toEqual({ kind: 'network' });

    reply = Promise.reject(new TypeError('Failed to fetch'));
    expect(await api.submit(payload)).toEqual({ kind: 'network' });

    reply = Promise.resolve(new Response('<html>', { status: 200 }));
    expect(await api.submit(payload)).toEqual({ kind: 'network' });
  });
});

describe('RsvpApi.session', () => {
  it('lê a resposta da sessão por POST, sem o token na URL', async () => {
    const { api, calls } = setup(() =>
      json(200, { ok: true, name: 'Ana Souza', attending: false }),
    );

    const result = await api.session('tok');

    expect(calls[0]?.url).toBe('/api/rsvp/session');
    expect(JSON.parse(calls[0]?.init.body as string)).toEqual({ editToken: 'tok' });
    expect(result).toEqual({ kind: 'ok', name: 'Ana Souza', attending: false });
  });

  it('distingue sessão inexistente de falha de rede', async () => {
    let reply: Promise<Response> = json(404, { ok: false, error: 'not-found' });
    const { api } = setup(() => reply);
    expect(await api.session('x')).toEqual({ kind: 'not-found' });

    reply = Promise.reject(new TypeError('offline'));
    expect(await api.session('x')).toEqual({ kind: 'network' });
  });
});
