import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { emulatorFirestore } from '../testing/firestore';
import { GIFT_CATALOG, type GiftId } from '../catalog/gifts';
import { seedGiftCatalog } from '../seed/gift-catalog';
import { readGiftCatalogGate, readGiftCatalogProblems } from './gift-catalog';

const PROJECT = 'demo-gift-catalog-check';
const SCRIPT = resolve(import.meta.dirname, '../../scripts/check-gift-catalog.ts');
const { db, clear, close } = emulatorFirestore(PROJECT);

const SEED_ENV = { FIRESTORE_EMULATOR_HOST: 'x', GCLOUD_PROJECT: 'demo-x' };

/** Fotos definitivas fictícias: o mapa de fotos de hoje ainda é provisório. */
const FINAL_PHOTOS = Object.fromEntries(
  GIFT_CATALOG.map((g) => [g.id, `/presentes/${g.id}.jpg`]),
) as Record<GiftId, string>;

/** Os 20 presentes no Firestore com as fotos definitivas fictícias. */
async function seedWithFinalPhotos(): Promise<void> {
  await seedGiftCatalog(db, SEED_ENV);
  for (const { id } of GIFT_CATALOG) {
    await db.doc(`gifts/${id}`).update({ imageUrl: FINAL_PHOTOS[id] });
  }
}

/** Roda o script de verdade contra o emulador; o timeout pega conexão que não fecha. */
function runScript(...args: string[]) {
  const result = spawnSync(process.execPath, [SCRIPT, PROJECT, ...args], {
    encoding: 'utf8',
    timeout: 15_000,
    env: { ...process.env },
  });
  return { status: result.status, signal: result.signal, output: result.stdout + result.stderr };
}

beforeEach(clear);
afterAll(close);

describe('readGiftCatalogProblems (Firestore)', () => {
  it('recusa a coleção gifts vazia', async () => {
    expect((await readGiftCatalogProblems(db)).join('\n')).toContain('vazio');
  });

  it('recusa o seed com as fotos provisórias', async () => {
    await seedGiftCatalog(db, SEED_ENV);
    const problems = await readGiftCatalogProblems(db);
    expect(problems).toHaveLength(20);
    expect(problems.every((p) => p.includes('foto provisória'))).toBe(true);
  });

  it('aceita os 20 presentes com as fotos definitivas do mapa', async () => {
    await seedWithFinalPhotos();
    expect(await readGiftCatalogProblems(db, FINAL_PHOTOS)).toEqual([]);
  });
});

const flagOn = () => db.doc('config/site').set({ giftsEnabled: true });

describe('readGiftCatalogGate (flag da issue #20)', () => {
  it('com a flag desligada não exige o catálogo', async () => {
    expect(await readGiftCatalogGate(db)).toEqual({ giftsEnabled: false, problems: [] });
  });

  it('com a flag desligada não exige o catálogo nem com as fotos provisórias', async () => {
    await seedGiftCatalog(db, SEED_ENV);
    expect(await readGiftCatalogGate(db)).toEqual({ giftsEnabled: false, problems: [] });
  });

  it('com giftsEnabled diferente de true continua desligada', async () => {
    await db.doc('config/site').set({ giftsEnabled: 'true' });
    expect((await readGiftCatalogGate(db)).giftsEnabled).toBe(false);
  });

  it('com a flag ligada exige o catálogo real', async () => {
    await flagOn();
    const gate = await readGiftCatalogGate(db);
    expect(gate.giftsEnabled).toBe(true);
    expect(gate.problems.join('\n')).toContain('vazio');
  });

  it('com a flag ligada recusa as fotos provisórias: a flag segue protegendo produção', async () => {
    await flagOn();
    await seedGiftCatalog(db, SEED_ENV);
    expect((await readGiftCatalogGate(db)).problems).toHaveLength(20);
  });

  it('com a flag ligada aceita o catálogo real com as fotos definitivas', async () => {
    await flagOn();
    await seedWithFinalPhotos();
    expect(await readGiftCatalogGate(db, { photos: FINAL_PHOTOS })).toEqual({
      giftsEnabled: true,
      problems: [],
    });
  });
});

describe('scripts/check-gift-catalog.ts', () => {
  it('com a flag desligada sai com 0 sem exigir o catálogo e diz isso claramente', () => {
    const result = runScript();
    expect(result.signal).toBeNull();
    expect(result.output).toContain('desligada');
    expect(result.output).toContain('config/site');
    expect(result.output).not.toContain('pronto para publicar');
    expect(result.status).toBe(0);
  });

  it('com --exigir confere o catálogo mesmo com a flag desligada (antes de ligar)', async () => {
    const empty = runScript('--exigir');
    expect(empty.status).toBe(1);
    expect(empty.output).toContain('vazio');

    await seedGiftCatalog(db, SEED_ENV);
    const provisional = runScript('--exigir');
    expect(provisional.output).toContain('foto provisória');
    expect(provisional.status).toBe(1);
  });

  it('aceita --exigir antes do projeto', () => {
    const result = spawnSync(process.execPath, [SCRIPT, '--exigir', PROJECT], {
      encoding: 'utf8',
      timeout: 15_000,
      env: { ...process.env },
    });
    expect(result.stdout + result.stderr).toContain('vazio');
    expect(result.status).toBe(1);
  });

  it.each([
    ['argumento desconhecido', [PROJECT, '--exijir']],
    ['projeto começando com -', ['-demo']],
    ['só --exigir, sem projeto', ['--exigir']],
  ])('sai com 2 e mostra o uso com %s', (_caso, args) => {
    const result = spawnSync(process.execPath, [SCRIPT, ...args], {
      encoding: 'utf8',
      timeout: 15_000,
      env: { ...process.env },
    });
    expect(result.signal).toBeNull();
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Uso:');
  });

  it('com a flag ligada sai com 1 se o catálogo estiver vazio', async () => {
    await flagOn();
    const result = runScript();
    expect(result.signal).toBeNull();
    expect(result.status).toBe(1);
    expect(result.output).toContain('vazio');
  });

  it('com a flag ligada e as fotos provisórias sai com 1 e encerra as conexões', async () => {
    await flagOn();
    await seedGiftCatalog(db, SEED_ENV);
    const result = runScript();
    expect(result.signal).toBeNull();
    expect(result.output).toContain('gifts/robo-aspirador: foto provisória');
    expect(result.output).not.toContain('pronto para publicar');
    expect(result.status).toBe(1);
  });

  it('sai com 1 e lista só os ids quando há problema', async () => {
    await flagOn();
    await db
      .collection('gifts')
      .doc('par-de-tacas')
      .set({ name: 'Taças (exemplo)', imageUrl: '/x.jpg', priceCents: 100, order: 1 });
    const result = runScript();
    expect(result.signal).toBeNull();
    expect(result.status).toBe(1);
    expect(result.output).toContain('gifts/par-de-tacas');
    expect(result.output).not.toContain('Taças');
  });
});
