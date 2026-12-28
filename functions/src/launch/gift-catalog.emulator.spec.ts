import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { emulatorFirestore } from '../testing/firestore';
import { seedExampleCatalog } from '../seed/example-catalog';
import { readGiftCatalogProblems } from './gift-catalog';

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
function runScript() {
  const result = spawnSync(process.execPath, [SCRIPT, PROJECT], {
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

describe('scripts/check-gift-catalog.ts', () => {
  it('sai com 0 e encerra as conexões quando o catálogo é real', async () => {
    await db.collection('gifts').doc('panelas').set(REAL_GIFT);
    const result = runScript();
    expect(result.signal).toBeNull();
    expect(result.output).toContain('pronto para publicar');
    expect(result.status).toBe(0);
  });

  it('sai com 1 e lista só os ids quando há problema', async () => {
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
