import { createHmac } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { FakeMercadoPago, recordingLogger } from '../testing/fake-mercadopago';
import { fakeRequest, fakeResponse, type FakeRequestInit } from '../testing/http';
import { MemoryRateLimiter, MemoryRsvpRepository } from '../rsvp/memory-store';
import type { HttpDeps } from '../rsvp/http';
import type { ApiDeps } from './api';
import type { WebhookDeps } from './webhook';
import { createRateLimiter } from './rate-limit';
import { createHttpApp, WEBHOOK_PATH, type HttpAppDeps } from './app';

// Função HTTP única `api` (#18): health, RSVP, presentes e webhook do Mercado Pago, cada rota com
// a própria proteção. As dependências de cada rota só são montadas quando a rota é chamada, então
// uma rota nunca lê o segredo ou o Firestore de outra.

const NOW = new Date('2027-01-10T12:00:00-03:00');
const SECRET = 'segredo-do-webhook-de-teste';
const confirmBody = { name: 'Ana Souza', attending: true, document: '529.982.247-25' };

type Route = 'rsvp' | 'gifts' | 'webhook';

/** As rotas testadas aqui não chegam ao Firestore; as que chegam ficam no app.emulator.spec. */
function unusedFirestore(): Firestore {
  const fail = (): never => {
    throw new Error('Firestore não deveria ser usado');
  };
  return new Proxy(Object.create(null) as object, { get: fail }) as unknown as Firestore;
}

let mp: FakeMercadoPago;
let log: ReturnType<typeof recordingLogger>;
let built: Route[];
let rsvpRepo: MemoryRsvpRepository;
let rsvpDeps: HttpDeps;
let giftsDeps: ApiDeps;
let webhookDeps: WebhookDeps;
let app: ReturnType<typeof createHttpApp>;

function deps(over: Partial<HttpAppDeps> = {}): HttpAppDeps {
  return {
    rsvp: () => {
      built.push('rsvp');
      return rsvpDeps;
    },
    gifts: () => {
      built.push('gifts');
      return giftsDeps;
    },
    webhook: () => {
      built.push('webhook');
      return webhookDeps;
    },
    logger: log.logger,
    ...over,
  };
}

async function call(init: FakeRequestInit, handler = app) {
  const { res, out } = fakeResponse();
  await handler(fakeRequest(init), res);
  return out;
}

function signed(dataId: string, type: string, secret = SECRET): FakeRequestInit {
  const ts = '1766847600';
  const requestId = 'req-123';
  const v1 = createHmac('sha256', secret)
    .update(`id:${dataId};request-id:${requestId};ts:${ts};`)
    .digest('hex');
  return {
    method: 'POST',
    path: `/api${WEBHOOK_PATH}`,
    query: { 'data.id': dataId, type },
    headers: { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': requestId },
    body: { type, data: { id: dataId } },
  };
}

beforeEach(() => {
  mp = new FakeMercadoPago();
  log = recordingLogger();
  built = [];
  rsvpRepo = new MemoryRsvpRepository();
  rsvpDeps = {
    repo: rsvpRepo,
    limiter: new MemoryRateLimiter({ max: 20, windowMs: 60_000, key: 'chave-de-teste' }),
    now: () => NOW,
    newToken: () => 'token-http',
    log: { info: () => undefined, error: () => undefined },
  };
  giftsDeps = {
    db: unusedFirestore(),
    mercadoPago: () => mp,
    logger: log.logger,
    publicKey: () => 'TEST-public-key',
    notificationUrl: () => undefined,
    now: () => NOW,
    rateLimiter: createRateLimiter({ limit: 100, windowMs: 60_000 }),
    donorFields: { name: true, message: true },
    giftsEnabled: () => Promise.resolve(true),
  };
  webhookDeps = {
    db: unusedFirestore(),
    mercadoPago: () => mp,
    logger: log.logger,
    secret: () => SECRET,
    now: () => NOW,
  };
  app = createHttpApp(deps());
});

describe('webhook do Mercado Pago na api', () => {
  it('fica em /webhooks/mercado-pago', () => {
    expect(WEBHOOK_PATH).toBe('/webhooks/mercado-pago');
  });
});

describe('GET /api/health (público)', () => {
  it.each(['/api/health', '/health'])(
    'responde 200 em %s pelo Hosting e pela URL direta',
    async (path) => {
      const out = await call({ path });

      expect(out.statusCode).toBe(200);
      expect(out.body).toEqual({ ok: true });
    },
  );

  it('não monta as dependências de nenhuma rota: não lê segredo nem Firestore', async () => {
    const handler = createHttpApp(
      deps({
        rsvp: () => {
          throw new Error('rsvp');
        },
        gifts: () => {
          throw new Error('gifts');
        },
        webhook: () => {
          throw new Error('webhook');
        },
      }),
    );

    const out = await call({ path: '/api/health' }, handler);

    expect(out.statusCode).toBe(200);
  });
});

describe('/api/rsvp (site)', () => {
  it('grava pelo POST, sem cache, e só monta as dependências do RSVP', async () => {
    const out = await call({ method: 'POST', path: '/api/rsvp', body: confirmBody });

    expect(out.statusCode).toBe(200);
    expect(out.headers['cache-control']).toBe('no-store');
    expect(out.body).toMatchObject({ ok: true, editToken: 'token-http', attending: true });
    expect(built).toEqual(['rsvp']);
  });

  it('lê a própria sessão em /api/rsvp/session', async () => {
    await call({ method: 'POST', path: '/api/rsvp', body: confirmBody });

    const out = await call({
      method: 'POST',
      path: '/api/rsvp/session',
      body: { editToken: 'token-http' },
    });

    expect(out.statusCode).toBe(200);
    expect(out.body).toEqual({ ok: true, name: 'Ana Souza', attending: true });
  });

  it('/api/rsvp/session/ com barra final continua sendo leitura da sessão, nunca gravação', async () => {
    const out = await call({
      method: 'POST',
      path: '/api/rsvp/session/',
      body: { editToken: 'desconhecido' },
    });

    expect(out.statusCode).toBe(404);
    expect(rsvpRepo.responses.size).toBe(0);
  });

  it('recusa outros métodos', async () => {
    const out = await call({ method: 'GET', path: '/api/rsvp' });

    expect(out.statusCode).toBe(405);
  });

  it('mantém o limite por IP, com o Fastly-Client-IP da borda do Hosting', async () => {
    rsvpDeps.limiter = new MemoryRateLimiter({ max: 1, windowMs: 60_000, key: 'chave-de-teste' });
    const first = { name: 'Pessoa Um', attending: false };
    const second = { name: 'Pessoa Dois', attending: false };
    const headers = { 'fastly-client-ip': '198.51.100.7' };

    await call({ method: 'POST', path: '/api/rsvp', body: first, headers });
    const blocked = await call({ method: 'POST', path: '/api/rsvp', body: second, headers });

    expect(blocked.statusCode).toBe(429);
  });

  it('sem a chave do HMAC do IP, falha com 500 genérico em vez de gravar', async () => {
    const handler = createHttpApp(
      deps({
        rsvp: () => {
          throw new Error('Segredo RSVP_IP_HMAC_KEY ausente');
        },
      }),
    );

    const out = await call({ method: 'POST', path: '/api/rsvp', body: confirmBody }, handler);

    expect(out.statusCode).toBe(500);
    expect(out.body).toEqual({ error: 'internal' });
    expect(out.headers['cache-control']).toBe('no-store');
    expect(log.dump()).not.toMatch(/Ana|529|RSVP_IP_HMAC_KEY/);
  });
});

describe('lista de presentes (site)', () => {
  it('GET /api/config devolve a public key sem cache e só monta as dependências dos presentes', async () => {
    const out = await call({ path: '/api/config' });

    expect(out.statusCode).toBe(200);
    expect(out.headers['cache-control']).toBe('no-store');
    expect(out.body).toMatchObject({ publicKey: 'TEST-public-key' });
    expect(built).toEqual(['gifts']);
  });

  it('mantém o limite por IP das reservas', async () => {
    giftsDeps.rateLimiter = createRateLimiter({ limit: 1, windowMs: 60_000 });
    const headers = { 'fastly-client-ip': '198.51.100.7' };

    const first = await call({ method: 'POST', path: '/api/reservas', body: {}, headers });
    const out = await call({ method: 'POST', path: '/api/reservas', body: {}, headers });

    expect(first.statusCode).toBe(400);

    expect(out.statusCode).toBe(429);
    expect(out.body).toEqual({ error: 'rate_limited' });
  });

  it('com a flag desligada (#20) recusa com 404 genérico, sem ler a public key', async () => {
    giftsDeps.giftsEnabled = () => Promise.resolve(false);
    giftsDeps.publicKey = () => {
      throw new Error('não deveria ler o segredo');
    };

    const out = await call({ path: '/api/config' });

    expect(out.statusCode).toBe(404);
    expect(out.body).toEqual({ error: 'not_found' });
  });

  it('GET /api/site informa a flag sem montar o cliente do Mercado Pago', async () => {
    giftsDeps.giftsEnabled = () => Promise.resolve(false);
    giftsDeps.mercadoPago = () => {
      throw new Error('não deveria montar o cliente');
    };

    const out = await call({ path: '/api/site' });

    expect(out.statusCode).toBe(200);
    expect(out.body).toEqual({ giftsEnabled: false });
  });

  it('rota desconhecida responde 404', async () => {
    const out = await call({ path: '/api/nao-existe' });

    expect(out.statusCode).toBe(404);
    expect(out.body).toEqual({ error: 'not_found' });
  });
});

describe('POST /api/webhooks/mercado-pago (assinado pelo provedor)', () => {
  it('aceita notificação assinada sem App Check nem cabeçalhos do Hosting', async () => {
    const out = await call(signed('123', 'merchant_order'));

    expect(out.statusCode).toBe(200);
    expect(out.body).toEqual({ ok: true, ignored: true });
    expect(built).toEqual(['webhook']);
  });

  it('pela URL direta da função (sem o prefixo /api) também responde', async () => {
    const out = await call({ ...signed('123', 'merchant_order'), path: WEBHOOK_PATH });

    expect(out.statusCode).toBe(200);
  });

  it('assinatura inválida: 401 e o Mercado Pago não é consultado', async () => {
    const getPayment = vi.spyOn(mp, 'getPayment');

    const out = await call(signed('123', 'payment', 'outro-segredo'));

    expect(out.statusCode).toBe(401);
    expect(out.body).toEqual({ error: 'invalid_signature' });
    expect(getPayment).not.toHaveBeenCalled();
  });

  it('sem assinatura: 401', async () => {
    const out = await call({ method: 'POST', path: `/api${WEBHOOK_PATH}`, body: {} });

    expect(out.statusCode).toBe(401);
  });

  it('recusa outros métodos', async () => {
    const out = await call({ path: `/api${WEBHOOK_PATH}` });

    expect(out.statusCode).toBe(405);
  });

  it('sem o segredo do webhook, responde 500 para o Mercado Pago reenviar, sem citar o segredo', async () => {
    const handler = createHttpApp(
      deps({
        webhook: () => ({
          ...webhookDeps,
          secret: () => {
            throw new Error('Segredo MERCADO_PAGO_WEBHOOK_SECRET vazio');
          },
        }),
      }),
    );

    const out = await call(signed('123', 'payment'), handler);

    expect(out.statusCode).toBe(500);
    expect(out.body).toEqual({ error: 'internal' });
    expect(JSON.stringify(out.body)).not.toContain('MERCADO_PAGO');
  });
});
