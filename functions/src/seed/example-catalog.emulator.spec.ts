import { emulatorFirestore } from '../testing/firestore';
import { EXAMPLE_GIFTS, seedExampleCatalog } from './example-catalog';

const { db, clear, close } = emulatorFirestore('demo-seed-spec');

beforeEach(clear);
afterAll(close);

describe('catálogo de exemplo', () => {
  it('tem só os três itens de exemplo, marcados como exemplo, com preço em centavos', () => {
    expect(EXAMPLE_GIFTS.map((g) => [g.name, g.priceCents, g.example])).toEqual([
      ['Par de taças (exemplo)', 12000, true],
      ['Jogo de xícaras (exemplo)', 18000, true],
      ['Panela de ferro (exemplo)', 35000, true],
    ]);
  });

  it('grava os presentes com quantidade restante igual ao total e nada reservado', async () => {
    await seedExampleCatalog(db, {
      FIRESTORE_EMULATOR_HOST: '127.0.0.1:1',
      GCLOUD_PROJECT: 'demo-x',
    });

    const snap = await db.collection('gifts').orderBy('order').get();
    expect(snap.docs.map((d) => d.id)).toEqual([
      'par-de-tacas',
      'jogo-de-xicaras',
      'panela-de-ferro',
    ]);
    for (const doc of snap.docs) {
      const data = doc.data();
      expect(data['quantityRemaining']).toBe(data['quantityTotal']);
      expect(data['quantityReserved']).toBe(0);
      expect(data['imageUrl']).toMatch(/^\/presentes-exemplo\/.+\.svg$/);
    }
  });

  it('recusa rodar fora do emulador ou em projeto que não é demo', async () => {
    await expect(seedExampleCatalog(db, { GCLOUD_PROJECT: 'demo-x' })).rejects.toThrow(/emulador/);
    await expect(
      seedExampleCatalog(db, {
        FIRESTORE_EMULATOR_HOST: '127.0.0.1:1',
        GCLOUD_PROJECT: 'casamento-real',
      }),
    ).rejects.toThrow(/demo-/);
  });
});
