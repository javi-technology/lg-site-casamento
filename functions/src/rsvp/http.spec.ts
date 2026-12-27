import type { Request } from 'firebase-functions/v2/https';
import type { Response } from 'express';
import { handleRsvp, type HttpDeps } from './http';
import { MemoryRateLimiter, MemoryRsvpRepository } from './memory-store';

function fakeResponse() {
  const res = {
    statusCode: 0,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    set(name: string, value: string) {
      res.headers[name.toLowerCase()] = value;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
  };
  return res;
}

function fakeRequest(init: {
  method?: string;
  path?: string;
  body?: unknown;
  ip?: string;
  xff?: string;
}) {
  return {
    method: init.method ?? 'POST',
    path: init.path ?? '/api/rsvp',
    body: init.body,
    ip: init.ip ?? '10.0.0.9',
    headers: init.xff ? { 'x-forwarded-for': init.xff } : {},
  } as unknown as Request;
}

function setup(overrides: Partial<HttpDeps> = {}) {
  const lines: string[] = [];
  const log = {
    info: (...args: unknown[]) => lines.push(JSON.stringify(args)),
    error: (...args: unknown[]) => lines.push(JSON.stringify(args)),
  };
  const deps: HttpDeps = {
    repo: new MemoryRsvpRepository(),
    limiter: new MemoryRateLimiter({ max: 20, windowMs: 60_000, key: 'chave-de-teste' }),
    now: () => new Date('2027-01-10T12:00:00-03:00'),
    newToken: () => 'token-http',
    log,
    ...overrides,
  };
  return { deps, lines };
}

async function call(deps: HttpDeps, init: Parameters<typeof fakeRequest>[0]) {
  const res = fakeResponse();
  await handleRsvp(fakeRequest(init), res as unknown as Response, deps);
  return res;
}

const confirmBody = { name: 'Ana Souza', attending: true, document: '529.982.247-25' };

describe('handleRsvp', () => {
  it('grava pelo POST e responde sem cache e sem o documento', async () => {
    const { deps } = setup();

    const res = await call(deps, { body: confirmBody });

    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({ ok: true, editToken: 'token-http', attending: true });
    expect(JSON.stringify(res.body)).not.toMatch(/529|52998224725/);
  });

  it('lê a própria sessão em /api/rsvp/session', async () => {
    const { deps } = setup();
    await call(deps, { body: confirmBody });

    const res = await call(deps, { path: '/api/rsvp/session', body: { editToken: 'token-http' } });

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, name: 'Ana Souza', attending: true });
  });

  it('recusa outros métodos', async () => {
    const { deps } = setup();

    const res = await call(deps, { method: 'GET' });

    expect(res.statusCode).toBe(405);
  });

  it('usa o primeiro IP do X-Forwarded-For para o limite', async () => {
    const { deps } = setup({
      limiter: new MemoryRateLimiter({ max: 1, windowMs: 60_000, key: 'chave-de-teste' }),
    });

    await call(deps, { body: { name: 'Pessoa Um', attending: false }, xff: '1.1.1.1, 9.9.9.9' });
    const blocked = await call(deps, {
      body: { name: 'Pessoa Dois', attending: false },
      xff: '1.1.1.1, 8.8.8.8',
    });
    const other = await call(deps, {
      body: { name: 'Pessoa Tres', attending: false },
      xff: '2.2.2.2, 9.9.9.9',
    });

    expect(blocked.statusCode).toBe(429);
    expect(other.statusCode).toBe(200);
  });

  it('não registra nome, documento, IP nem token nos logs, nem em erro de validação', async () => {
    const { deps, lines } = setup();

    await call(deps, { body: confirmBody, xff: '1.2.3.4' });
    await call(deps, { body: { ...confirmBody, document: '529.982.247-24' }, xff: '1.2.3.4' });
    await call(deps, { body: { name: 'Ana Souza', attending: false }, xff: '1.2.3.4' });

    const logs = lines.join('\n');
    expect(lines.length).toBeGreaterThan(0);
    expect(logs).not.toMatch(/Ana|Souza|529|98224|1\.2\.3\.4|token-http/);
  });

  it('em falha inesperada responde 503 genérico e registra só o tipo do erro', async () => {
    const failing = new MemoryRsvpRepository();
    failing.runTransaction = () =>
      Promise.reject(new Error('falhou gravando Ana Souza 52998224725'));
    const { deps, lines } = setup({ repo: failing });

    const res = await call(deps, { body: confirmBody });

    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual({ ok: false, error: 'unavailable' });
    expect(lines.join('\n')).not.toMatch(/Ana|52998224725/);
    expect(lines.join('\n')).toContain('Error');
  });
});
