import { MemoryRateLimiter, MemoryRsvpRepository } from './memory-store';
import { readSession, submitRsvp, type RsvpDeps } from './service';

const BEFORE = new Date('2027-01-10T12:00:00-03:00');
const VALID_CPF = '529.982.247-25';

function setup(overrides: Partial<RsvpDeps> = {}) {
  const repo = new MemoryRsvpRepository();
  let tokens = 0;
  const deps: RsvpDeps = {
    repo,
    limiter: new MemoryRateLimiter({ max: 20, windowMs: 60 * 60 * 1000, key: 'chave-de-teste' }),
    now: () => BEFORE,
    newToken: () => `token-${String(++tokens)}`,
    ...overrides,
  };
  return { repo, deps };
}

const confirm = (extra: Record<string, unknown> = {}) => ({
  name: 'Ana Souza',
  attending: true,
  document: VALID_CPF,
  ...extra,
});

const decline = (extra: Record<string, unknown> = {}) => ({
  name: 'Ana Souza',
  attending: false,
  ...extra,
});

describe('submitRsvp: nova resposta', () => {
  it('grava a confirmação, o documento numa coleção separada e devolve um token de edição', async () => {
    const { repo, deps } = setup();

    const result = await submitRsvp(confirm(), '10.0.0.1', deps);

    expect(result).toEqual({
      status: 200,
      body: { ok: true, editToken: 'token-1', name: 'Ana Souza', attending: true, updated: false },
    });
    expect(repo.responses.size).toBe(1);
    const [key, response] = [...repo.responses.entries()][0] ?? [];
    expect(response).toMatchObject({ name: 'Ana Souza', attending: true });
    expect(JSON.stringify(response)).not.toContain('52998224725');
    expect(repo.documents.get(key ?? '')).toMatchObject({ type: 'cpf', value: '52998224725' });
  });

  it('guarda só o hash do token de edição, ligado à resposta', async () => {
    const { repo, deps } = setup();

    await submitRsvp(confirm(), '10.0.0.1', deps);

    const [tokenHash, session] = [...repo.sessions.entries()][0] ?? [];
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash).not.toContain('token-1');
    expect(repo.responses.has(session?.responseKey ?? '')).toBe(true);
  });

  it('aceita RG', async () => {
    const { repo, deps } = setup();

    const result = await submitRsvp(confirm({ document: 'MG-12.345.678' }), '10.0.0.1', deps);

    expect(result.status).toBe(200);
    expect([...repo.documents.values()][0]).toMatchObject({ type: 'rg', value: 'MG12345678' });
  });

  it('na recusa não exige nem grava documento', async () => {
    const { repo, deps } = setup();

    const result = await submitRsvp(decline(), '10.0.0.1', deps);

    expect(result.status).toBe(200);
    expect(repo.responses.size).toBe(1);
    expect(repo.documents.size).toBe(0);
  });

  it('na recusa ignora um documento enviado e nunca o grava', async () => {
    const { repo, deps } = setup();

    const result = await submitRsvp(decline({ document: VALID_CPF }), '10.0.0.1', deps);

    expect(result.status).toBe(200);
    expect(repo.documents.size).toBe(0);
    expect(JSON.stringify([...repo.responses.values()])).not.toContain('52998224725');
  });

  it('grava o nome limpo', async () => {
    const { repo, deps } = setup();

    await submitRsvp(decline({ name: '  Ana   Souza ' }), '10.0.0.1', deps);

    expect([...repo.responses.values()][0]?.name).toBe('Ana Souza');
  });
});

describe('submitRsvp: validação no servidor', () => {
  it.each([
    [{ name: '' }, { name: 'missing' }],
    [{ name: 'Ana' }, { name: 'first-last' }],
    [{ name: 42 }, { name: 'missing' }],
    [{ attending: undefined }, { attending: 'missing' }],
    [{ attending: 'sim' }, { attending: 'missing' }],
    [{ document: '' }, { document: 'missing' }],
    [{ document: undefined }, { document: 'missing' }],
    [{ document: '529.982.247-24' }, { document: 'invalid-cpf' }],
    [{ document: '111.111.111-11' }, { document: 'invalid-cpf' }],
    [{ document: '1234' }, { document: 'invalid-rg' }],
    [{ document: 'ÁBCDE1' }, { document: 'invalid-rg' }],
    [{ name: `Ana ${'a'.repeat(120)}` }, { name: 'too-long' }],
    [{ document: `${' '.repeat(40)}12345` }, { document: 'invalid-rg' }],
  ])('recusa %j com %j', async (extra, fields) => {
    const { repo, deps } = setup();

    const result = await submitRsvp(confirm(extra), '10.0.0.1', deps);

    expect(result).toEqual({ status: 400, body: { ok: false, error: 'invalid', fields } });
    expect(repo.responses.size).toBe(0);
    expect(repo.documents.size).toBe(0);
  });

  it('recusa corpo que não é objeto', async () => {
    const { deps } = setup();

    const result = await submitRsvp('oi', '10.0.0.1', deps);

    expect(result.status).toBe(400);
  });

  it('nunca devolve o documento numa mensagem de erro', async () => {
    const { deps } = setup();

    const result = await submitRsvp(confirm({ document: '529.982.247-24' }), '10.0.0.1', deps);

    expect(JSON.stringify(result)).not.toMatch(/529|98224724/);
  });
});

describe('submitRsvp: alteração na mesma sessão', () => {
  it('atualiza a resposta com o token da sessão, sem pedir o documento para identificar', async () => {
    const { repo, deps } = setup();
    await submitRsvp(decline(), '10.0.0.1', deps);

    const result = await submitRsvp(confirm({ editToken: 'token-1' }), '10.0.0.1', deps);

    expect(result).toEqual({
      status: 200,
      body: { ok: true, editToken: 'token-1', name: 'Ana Souza', attending: true, updated: true },
    });
    expect(repo.responses.size).toBe(1);
    expect([...repo.responses.values()][0]?.attending).toBe(true);
    expect(repo.documents.size).toBe(1);
  });

  it('ao trocar de confirmar para recusar, apaga o documento guardado', async () => {
    const { repo, deps } = setup();
    await submitRsvp(confirm(), '10.0.0.1', deps);
    expect(repo.documents.size).toBe(1);

    const result = await submitRsvp(decline({ editToken: 'token-1' }), '10.0.0.1', deps);

    expect(result.status).toBe(200);
    expect(repo.documents.size).toBe(0);
    expect([...repo.responses.values()][0]?.attending).toBe(false);
  });

  it('continuando a confirmar, exige o documento de novo e troca o guardado', async () => {
    const { repo, deps } = setup();
    await submitRsvp(confirm(), '10.0.0.1', deps);

    const missing = await submitRsvp(
      confirm({ editToken: 'token-1', document: '' }),
      '10.0.0.1',
      deps,
    );
    expect(missing.status).toBe(400);

    await submitRsvp(confirm({ editToken: 'token-1', document: '12.345.678-9' }), '10.0.0.1', deps);
    expect([...repo.documents.values()]).toEqual([
      expect.objectContaining({ type: 'rg', value: '123456789' }),
    ]);
  });

  it('ao mudar o nome, move a resposta e o documento para o novo nome', async () => {
    const { repo, deps } = setup();
    await submitRsvp(confirm(), '10.0.0.1', deps);

    const result = await submitRsvp(
      confirm({ editToken: 'token-1', name: 'Ana Souza Lima' }),
      '10.0.0.1',
      deps,
    );

    expect(result.status).toBe(200);
    expect(repo.responses.size).toBe(1);
    expect(repo.documents.size).toBe(1);
    expect([...repo.responses.values()][0]?.name).toBe('Ana Souza Lima');
    const again = await submitRsvp(decline({ name: 'Ana Souza' }), '10.0.0.1', deps);
    expect(again.status).toBe(200);
  });

  it('não deixa a alteração tomar o nome de outra resposta', async () => {
    const { repo, deps } = setup();
    await submitRsvp(decline({ name: 'Bruno Lima' }), '10.0.0.1', deps);
    await submitRsvp(decline(), '10.0.0.1', deps);

    const result = await submitRsvp(
      decline({ editToken: 'token-2', name: 'Bruno Lima' }),
      '10.0.0.1',
      deps,
    );

    expect(result.status).toBe(409);
    expect(repo.responses.size).toBe(2);
  });
});

describe('submitRsvp: fora da sessão', () => {
  it('recusa o mesmo nome sem token, sem expor a outra resposta', async () => {
    const { repo, deps } = setup();
    await submitRsvp(confirm(), '10.0.0.1', deps);

    const result = await submitRsvp(decline({ name: 'ANA  SOUZA' }), '10.0.0.2', deps);

    expect(result).toEqual({ status: 409, body: { ok: false, error: 'duplicate-name' } });
    expect([...repo.responses.values()][0]?.attending).toBe(true);
    expect(repo.documents.size).toBe(1);
  });

  it('compara o nome sem acento e sem caixa', async () => {
    const { deps } = setup();
    await submitRsvp(decline({ name: 'João Conceição' }), '10.0.0.1', deps);

    const result = await submitRsvp(decline({ name: 'joao conceicao' }), '10.0.0.1', deps);

    expect(result.status).toBe(409);
  });

  it('com um token desconhecido, recusa como sessão vencida sem gravar nada', async () => {
    const { repo, deps } = setup();
    await submitRsvp(confirm(), '10.0.0.1', deps);

    const result = await submitRsvp(decline({ editToken: 'token-de-outra-aba' }), '10.0.0.1', deps);

    expect(result).toEqual({ status: 409, body: { ok: false, error: 'session-expired' } });
    expect([...repo.responses.values()][0]?.attending).toBe(true);
  });

  it('com token desconhecido e nome novo, não cria resposta órfã', async () => {
    const { repo, deps } = setup();
    await submitRsvp(confirm(), '10.0.0.1', deps);

    const result = await submitRsvp(
      decline({ editToken: 'token-de-outra-aba', name: 'Ana Souza Lima' }),
      '10.0.0.1',
      deps,
    );

    expect(result).toEqual({ status: 409, body: { ok: false, error: 'session-expired' } });
    expect(repo.responses.size).toBe(1);
    expect(repo.documents.size).toBe(1);
    expect(repo.sessions.size).toBe(1);
  });

  it('o token de uma resposta não altera outra', async () => {
    const { repo, deps } = setup();
    await submitRsvp(decline({ name: 'Bruno Lima' }), '10.0.0.1', deps);
    await submitRsvp(decline(), '10.0.0.1', deps);

    await submitRsvp(confirm({ editToken: 'token-1', name: 'Bruno Lima' }), '10.0.0.1', deps);

    const ana = [...repo.responses.values()].find((r) => r.name === 'Ana Souza');
    expect(ana?.attending).toBe(false);
  });
});

describe('submitRsvp: prazo', () => {
  it('aceita no limite (13/01/2027 23:59:59 em São Paulo)', async () => {
    const { deps } = setup({ now: () => new Date('2027-01-13T23:59:59-03:00') });

    expect((await submitRsvp(decline(), '10.0.0.1', deps)).status).toBe(200);
  });

  it('recusa depois do prazo, inclusive alterações, sem gravar nada', async () => {
    let now = BEFORE;
    const { repo, deps } = setup({ now: () => now });
    await submitRsvp(confirm(), '10.0.0.1', deps);
    now = new Date('2027-01-14T00:00:00-03:00');

    const fresh = await submitRsvp(decline({ name: 'Bruno Lima' }), '10.0.0.1', deps);
    const edit = await submitRsvp(decline({ editToken: 'token-1' }), '10.0.0.1', deps);

    expect(fresh).toEqual({ status: 410, body: { ok: false, error: 'deadline' } });
    expect(edit.status).toBe(410);
    expect(repo.responses.size).toBe(1);
    expect(repo.documents.size).toBe(1);
  });
});

describe('submitRsvp: anti-abuso', () => {
  it('depois do prazo, recusa sem gastar o limite do IP', async () => {
    const hit = vi.fn(() => Promise.resolve(true));
    const { deps } = setup({
      now: () => new Date('2027-01-14T00:00:00-03:00'),
      limiter: { hit },
    });

    const result = await submitRsvp(decline(), '10.0.0.1', deps);

    expect(result.status).toBe(410);
    expect(hit).not.toHaveBeenCalled();
  });

  it('honeypot preenchido: responde como sucesso e não grava nada', async () => {
    const { repo, deps } = setup();

    const result = await submitRsvp(confirm({ website: 'http://spam' }), '10.0.0.1', deps);

    expect(result.status).toBe(200);
    expect(repo.responses.size).toBe(0);
    expect(repo.documents.size).toBe(0);
    expect(repo.sessions.size).toBe(0);
  });

  it('limita os envios por IP', async () => {
    const { repo, deps } = setup({
      limiter: new MemoryRateLimiter({ max: 2, windowMs: 60_000, key: 'chave-de-teste' }),
    });

    await submitRsvp(decline({ name: 'Pessoa Um' }), '10.0.0.1', deps);
    await submitRsvp(decline({ name: 'Pessoa Dois' }), '10.0.0.1', deps);
    const blocked = await submitRsvp(decline({ name: 'Pessoa Tres' }), '10.0.0.1', deps);
    const otherIp = await submitRsvp(decline({ name: 'Pessoa Quatro' }), '10.0.0.2', deps);

    expect(blocked).toEqual({ status: 429, body: { ok: false, error: 'rate-limited' } });
    expect(otherIp.status).toBe(200);
    expect(repo.responses.size).toBe(3);
  });
});

describe('validade da sessão de edição', () => {
  it('vale 24 horas a partir da primeira resposta e não renova ao alterar', async () => {
    let now = BEFORE;
    const { repo, deps } = setup({ now: () => now });
    await submitRsvp(decline(), '10.0.0.1', deps);
    now = new Date(BEFORE.getTime() + 60 * 60 * 1000);
    await submitRsvp(confirm({ editToken: 'token-1' }), '10.0.0.1', deps);

    const [session] = [...repo.sessions.values()];
    expect(session?.expireAt.toISOString()).toBe(
      new Date(BEFORE.getTime() + 24 * 60 * 60 * 1000).toISOString(),
    );
  });

  it('perto do prazo, vence no prazo (13/01/2027 às 23h59 em São Paulo)', async () => {
    const { repo, deps } = setup({ now: () => new Date('2027-01-13T12:00:00-03:00') });

    await submitRsvp(decline(), '10.0.0.1', deps);

    expect([...repo.sessions.values()][0]?.expireAt.toISOString()).toBe('2027-01-14T02:59:59.999Z');
  });

  it('no último instante da validade ainda altera', async () => {
    let now = BEFORE;
    const { deps } = setup({ now: () => now });
    await submitRsvp(decline(), '10.0.0.1', deps);
    now = new Date(BEFORE.getTime() + 24 * 60 * 60 * 1000);

    const result = await submitRsvp(confirm({ editToken: 'token-1' }), '10.0.0.1', deps);

    expect(result.status).toBe(200);
  });

  it('com token vencido, recusa com session-expired (409) e nada muda, mesmo com nome novo', async () => {
    let now = BEFORE;
    const { repo, deps } = setup({ now: () => now });
    await submitRsvp(confirm(), '10.0.0.1', deps);
    now = new Date(BEFORE.getTime() + 24 * 60 * 60 * 1000 + 1);

    const result = await submitRsvp(decline({ editToken: 'token-1' }), '10.0.0.1', deps);
    const renamed = await submitRsvp(
      decline({ editToken: 'token-1', name: 'Outro Nome' }),
      '10.0.0.1',
      deps,
    );

    expect(result).toEqual({ status: 409, body: { ok: false, error: 'session-expired' } });
    expect(renamed).toEqual({ status: 409, body: { ok: false, error: 'session-expired' } });
    expect(repo.responses.size).toBe(1);
    expect([...repo.responses.values()][0]?.attending).toBe(true);
    expect(repo.documents.size).toBe(1);
  });

  it('com token vencido, a sessão não é mais lida', async () => {
    let now = BEFORE;
    const { deps } = setup({ now: () => now });
    await submitRsvp(decline(), '10.0.0.1', deps);
    now = new Date(BEFORE.getTime() + 24 * 60 * 60 * 1000 + 1);

    expect((await readSession({ editToken: 'token-1' }, deps)).status).toBe(404);
  });
});

describe('readSession', () => {
  it('devolve nome e resposta da sessão, nunca o documento', async () => {
    const { deps } = setup();
    await submitRsvp(confirm(), '10.0.0.1', deps);

    const result = await readSession({ editToken: 'token-1' }, deps);

    expect(result).toEqual({ status: 200, body: { ok: true, name: 'Ana Souza', attending: true } });
    expect(JSON.stringify(result)).not.toContain('52998224725');
  });

  it('não encontra token desconhecido ou ausente', async () => {
    const { deps } = setup();

    expect(await readSession({ editToken: 'x' }, deps)).toEqual({
      status: 404,
      body: { ok: false, error: 'not-found' },
    });
    expect((await readSession({}, deps)).status).toBe(404);
  });
});
