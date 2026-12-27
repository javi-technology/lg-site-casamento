import { emulatorFirestore } from '../testing/firestore';
import { seedExampleCatalog } from '../seed/example-catalog';
import { readGiftCatalogProblems } from './gift-catalog';

const { db, clear, close } = emulatorFirestore('demo-gift-catalog-check');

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
    await db.collection('gifts').doc('panelas').set({
      name: 'Jogo de panelas',
      imageUrl: '/presentes/panelas.jpg',
      priceCents: 45000,
      quantityTotal: 2,
      quantityRemaining: 2,
      quantityReserved: 0,
      order: 1,
    });
    expect(await readGiftCatalogProblems(db)).toEqual([]);
  });
});
