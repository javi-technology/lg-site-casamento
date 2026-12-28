import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { emulatorFirestore } from '../testing/firestore';
import { seedExampleCatalog } from '../seed/example-catalog';
import { readGiftCatalogGate, readGiftCatalogProblems } from './gift-catalog';

const PROJECT = 'demo-gift-catalog-check';
const SCRIPT = resolve(import.meta.dirname, '../../scripts/check-gift-catalog.ts');
const { db, clear, close } = emulatorFirestore(PROJECT);

const REAL_GIFT = {
  name: 'Jogo de panelas',
  imageUrl: '/presentes/panelas.jpg',
  priceCents: 45000,
  quantityTotal: 2,
  quantityRemaining: 2,
  quantityReserved: 0,
  order: 1,
};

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

  it('recusa o catálogo de exemplo do seed', async () => {
    await seedExampleCatalog(db, { FIRESTORE_EMULATOR_HOST: 'x', GCLOUD_PROJECT: 'demo-x' });
    expect(await readGiftCatalogProblems(db)).toHaveLength(3);
  });

  it('aceita presentes reais', async () => {
    await db.collection('gifts').doc('panelas').set(REAL_GIFT);
    expect(await readGiftCatalogProblems(db)).toEqual([]);
  });
});

const flagOn = () => db.doc('config/site').set({ giftsEnabled: true });

describe('readGiftCatalogGate (flag da issue #20)', () => {
  it('com a flag desligada não exige o catálogo', async () => {
    expect(await readGiftCatalogGate(db)).toEqual({ giftsEnabled: false, problems: [] });
  });

  it('com a flag desligada não exige o catálogo nem com o seed de exemplo', async () => {
    await seedExampleCatalog(db, { FIRESTORE_EMULATOR_HOST: 'x', GCLOUD_PROJECT: 'demo-x' });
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

  it('com a flag ligada recusa o seed de exemplo', async () => {
    await flagOn();
    await seedExampleCatalog(db, { FIRESTORE_EMULATOR_HOST: 'x', GCLOUD_PROJECT: 'demo-x' });
    expect((await readGiftCatalogGate(db)).problems).toHaveLength(3);
  });

  it('com a flag ligada aceita o catálogo real', async () => {
    await flagOn();
    await db.collection('gifts').doc('panelas').set(REAL_GIFT);
    expect(await readGiftCatalogGate(db)).toEqual({ giftsEnabled: true, problems: [] });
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

    await db.collection('gifts').doc('panelas').set(REAL_GIFT);
    const ready = runScript('--exigir');
    expect(ready.output).toContain('pronto para publicar');
    expect(ready.status).toBe(0);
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

  it('sai com 0 e encerra as conexões quando o catálogo é real', async () => {
    await flagOn();
    await db.collection('gifts').doc('panelas').set(REAL_GIFT);
    const result = runScript();
    expect(result.signal).toBeNull();
    expect(result.output).toContain('pronto para publicar');
    expect(result.status).toBe(0);
  });

  it('sai com 1 e lista só os ids quando há problema', async () => {
    await flagOn();
    await db
      .collection('gifts')
      .doc('par-de-tacas')
      .set({ ...REAL_GIFT, name: 'Taças (exemplo)' });
    const result = runScript();
    expect(result.signal).toBeNull();
    expect(result.status).toBe(1);
    expect(result.output).toContain('gifts/par-de-tacas');
    expect(result.output).not.toContain('Taças');
  });
});
