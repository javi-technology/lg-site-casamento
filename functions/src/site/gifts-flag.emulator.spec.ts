import { FieldValue } from 'firebase-admin/firestore';
import { emulatorFirestore, seedGift } from '../testing/firestore';
import { GIFTS_FLAG_DOC, giftsAvailable, readGiftsFlag } from './gifts-flag';

// Flag da lista de presentes (issue #20): documento config/site, campo giftsEnabled. Ausente ou
// diferente de true conta como desligada. Ligada com o catálogo gifts vazio também conta como
// desligada em runtime, para não expor uma lista vazia.

const { db, clear, close } = emulatorFirestore('demo-gifts-flag-spec');

beforeEach(clear);
afterAll(close);

describe('GIFTS_FLAG_DOC', () => {
  it('fica em config/site', () => {
    expect(GIFTS_FLAG_DOC).toBe('config/site');
  });
});

describe('readGiftsFlag', () => {
  it('desligada sem o documento config/site', async () => {
    expect(await readGiftsFlag(db)).toBe(false);
  });

  it('desligada com o documento sem o campo', async () => {
    await db.doc('config/site').set({ outro: true });
    expect(await readGiftsFlag(db)).toBe(false);
  });

  it.each([false, 'true', 1, null])('desligada com giftsEnabled = %s', async (value) => {
    await db.doc('config/site').set({ giftsEnabled: value });
    expect(await readGiftsFlag(db)).toBe(false);
  });

  it('ligada só com giftsEnabled = true', async () => {
    await db.doc('config/site').set({ giftsEnabled: true });
    expect(await readGiftsFlag(db)).toBe(true);
  });
});

describe('giftsAvailable', () => {
  it('desligada por padrão, mesmo com catálogo', async () => {
    await seedGift(db, 'tacas');
    expect(await giftsAvailable(db)).toBe(false);
  });

  it('flag ligada com o catálogo gifts vazio conta como desligada (salvaguarda)', async () => {
    await db.doc('config/site').set({ giftsEnabled: true });
    expect(await giftsAvailable(db)).toBe(false);
  });

  it('flag ligada com presentes sem order conta como desligada: a lista (orderBy order) viria vazia', async () => {
    await db.doc('config/site').set({ giftsEnabled: true });
    await seedGift(db, 'sem-ordem');
    await db.doc('gifts/sem-ordem').update({ order: FieldValue.delete() });

    expect(await giftsAvailable(db)).toBe(false);
  });

  it('flag ligada com catálogo: liberada', async () => {
    await db.doc('config/site').set({ giftsEnabled: true });
    await seedGift(db, 'tacas');
    expect(await giftsAvailable(db)).toBe(true);
  });
});
