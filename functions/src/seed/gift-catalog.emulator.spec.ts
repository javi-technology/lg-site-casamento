import { GIFT_CATALOG } from '../catalog/gifts';
import { GIFT_PHOTOS } from '../catalog/photos';
import { listGifts } from '../reservations/store';
import { emulatorFirestore } from '../testing/firestore';
import { seedGiftCatalog } from './gift-catalog';

const { db, clear, close } = emulatorFirestore('demo-seed-spec');
const EMULATOR = { FIRESTORE_EMULATOR_HOST: '127.0.0.1:1', GCLOUD_PROJECT: 'demo-x' };

beforeEach(clear);
afterAll(close);

describe('seed do catálogo real (#24), só no emulador', () => {
  it('grava os 20 presentes da #24, sem quantidade, com a ilustração e o alt do mapa', async () => {
    await seedGiftCatalog(db, EMULATOR);

    const snap = await db.collection('gifts').orderBy('order').get();
    expect(snap.docs.map((d) => d.id)).toEqual(GIFT_CATALOG.map((g) => g.id));
    for (const doc of snap.docs) {
      const id = doc.id as keyof typeof GIFT_PHOTOS;
      const gift = GIFT_CATALOG.find((g) => g.id === id);
      expect(doc.data()).toEqual({
        name: gift?.name,
        priceCents: gift?.priceCents,
        order: gift?.order,
        imageUrl: GIFT_PHOTOS[id].src,
        imageAlt: GIFT_PHOTOS[id].alt,
      });
    }
  });

  it('a lista pública mostra os 20 na ordem da issue', async () => {
    await seedGiftCatalog(db, EMULATOR);

    const gifts = await listGifts(db);

    expect(gifts.map((g) => g.name)).toEqual(GIFT_CATALOG.map((g) => g.name));
  });

  it('é idempotente: rodar de novo não duplica nem deixa campos de cota antigos', async () => {
    await db.collection('gifts').doc('robo-aspirador').set({ quantityTotal: 1, name: 'velho' });

    await seedGiftCatalog(db, EMULATOR);
    await seedGiftCatalog(db, EMULATOR);

    expect((await db.collection('gifts').get()).size).toBe(20);
    expect((await db.doc('gifts/robo-aspirador').get()).data()).not.toHaveProperty('quantityTotal');
  });

  it('recusa rodar fora do emulador ou em projeto que não é demo', async () => {
    await expect(seedGiftCatalog(db, { GCLOUD_PROJECT: 'demo-x' })).rejects.toThrow(/emulador/);
    await expect(
      seedGiftCatalog(db, { FIRESTORE_EMULATOR_HOST: '127.0.0.1:1', GCLOUD_PROJECT: 'casamento' }),
    ).rejects.toThrow(/demo-/);
    expect((await db.collection('gifts').get()).empty).toBe(true);
  });
});
