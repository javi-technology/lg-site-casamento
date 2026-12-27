import { FirestoreRateLimiter, FirestoreRsvpRepository } from './firestore-store';
import { clearFirestore, closeApps, emulatorFirestore } from './emulator-helpers';
import { readSession, submitRsvp, type RsvpDeps } from './service';
import { COLLECTIONS } from './store';

const db = emulatorFirestore();
let tokens = 0;

function deps(overrides: Partial<RsvpDeps> = {}): RsvpDeps {
  return {
    repo: new FirestoreRsvpRepository(db),
    limiter: new FirestoreRateLimiter(db, { max: 20, windowMs: 3_600_000 }),
    now: () => new Date('2027-01-10T12:00:00-03:00'),
    newToken: () => `token-${String(++tokens)}`,
    ...overrides,
  };
}

async function all(collection: string) {
  const snap = await db.collection(collection).get();
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
}

beforeEach(async () => {
  await clearFirestore();
});

afterAll(async () => {
  await closeApps();
});

describe('FirestoreRsvpRepository (emulador)', () => {
  it('grava resposta e documento em coleções separadas, e a sessão pelo hash do token', async () => {
    const result = await submitRsvp(
      { name: 'Ana Souza', attending: true, document: '529.982.247-25' },
      '10.0.0.1',
      deps(),
    );
    expect(result.status).toBe(200);

    const responses = await all(COLLECTIONS.responses);
    const documents = await all(COLLECTIONS.documents);
    const sessions = await all(COLLECTIONS.sessions);
    expect(responses).toHaveLength(1);
    expect(responses[0]).toMatchObject({ name: 'Ana Souza', attending: true });
    expect(JSON.stringify(responses)).not.toContain('52998224725');
    expect(documents).toEqual([
      expect.objectContaining({ id: responses[0]?.id, type: 'cpf', value: '52998224725' }),
    ]);
    expect(sessions).toEqual([expect.objectContaining({ responseKey: responses[0]?.id })]);
    expect(sessions[0]?.id).toMatch(/^[0-9a-f]{64}$/);
  });

  it('na recusa não grava documento', async () => {
    await submitRsvp(
      { name: 'Ana Souza', attending: false, document: '529.982.247-25' },
      '10.0.0.1',
      deps(),
    );

    expect(await all(COLLECTIONS.documents)).toHaveLength(0);
  });

  it('troca de confirmar para recusar na mesma sessão apaga o documento', async () => {
    const d = deps();
    const first = await submitRsvp(
      { name: 'Ana Souza', attending: true, document: 'MG-12.345.678' },
      '10.0.0.1',
      d,
    );
    const editToken = first.body.ok ? first.body.editToken : '';

    const second = await submitRsvp(
      { name: 'Ana Souza', attending: false, editToken },
      '10.0.0.1',
      d,
    );

    expect(second.body).toMatchObject({ ok: true, updated: true, attending: false });
    expect(await all(COLLECTIONS.documents)).toHaveLength(0);
    expect(await all(COLLECTIONS.responses)).toEqual([
      expect.objectContaining({ attending: false }),
    ]);
  });

  it('muda o nome na mesma sessão movendo resposta e documento', async () => {
    const d = deps();
    const first = await submitRsvp(
      { name: 'Ana Souza', attending: true, document: '529.982.247-25' },
      '10.0.0.1',
      d,
    );
    const editToken = first.body.ok ? first.body.editToken : '';

    await submitRsvp(
      { name: 'Ana Souza Lima', attending: true, document: '111.444.777-35', editToken },
      '10.0.0.1',
      d,
    );

    const responses = await all(COLLECTIONS.responses);
    const documents = await all(COLLECTIONS.documents);
    expect(responses).toEqual([expect.objectContaining({ name: 'Ana Souza Lima' })]);
    expect(documents).toEqual([
      expect.objectContaining({ id: responses[0]?.id, value: '11144477735' }),
    ]);
    expect(await readSession({ editToken }, d)).toEqual({
      status: 200,
      body: { ok: true, name: 'Ana Souza Lima', attending: true },
    });
  });

  it('recusa o mesmo nome fora da sessão', async () => {
    const d = deps();
    await submitRsvp({ name: 'Ana Souza', attending: false }, '10.0.0.1', d);

    const result = await submitRsvp({ name: 'ana souza', attending: false }, '10.0.0.2', d);

    expect(result.status).toBe(409);
  });

  it('com envios simultâneos do mesmo nome, só um grava', async () => {
    const d = deps();
    const results = await Promise.all(
      [1, 2, 3].map((i) =>
        submitRsvp({ name: 'Ana Souza', attending: false }, `10.0.0.${String(i)}`, d),
      ),
    );

    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(await all(COLLECTIONS.responses)).toHaveLength(1);
  });
});

describe('FirestoreRateLimiter (emulador)', () => {
  it('limita por IP numa janela e guarda só o hash do IP', async () => {
    const limiter = new FirestoreRateLimiter(db, { max: 2, windowMs: 60_000 });
    const t0 = new Date('2027-01-10T12:00:00Z');

    expect(await limiter.hit('10.0.0.1', t0)).toBe(true);
    expect(await limiter.hit('10.0.0.1', t0)).toBe(true);
    expect(await limiter.hit('10.0.0.1', t0)).toBe(false);
    expect(await limiter.hit('10.0.0.2', t0)).toBe(true);
    expect(await limiter.hit('10.0.0.1', new Date(t0.getTime() + 60_000))).toBe(true);

    const windows = await all(COLLECTIONS.rateLimits);
    expect(JSON.stringify(windows)).not.toContain('10.0.0');
  });
});
