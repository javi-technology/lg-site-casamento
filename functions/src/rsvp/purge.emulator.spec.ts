import { clearFirestore, closeApps, emulatorFirestore } from './emulator-helpers';
import { FirestoreRateLimiter, FirestoreRsvpRepository } from './firestore-store';
import { purgeRsvpData } from './purge';
import { submitRsvp } from './service';
import { COLLECTIONS } from './store';

const db = emulatorFirestore();

async function count(collection: string): Promise<number> {
  return (await db.collection(collection).count().get()).data().count;
}

async function seed(): Promise<void> {
  const deps = {
    repo: new FirestoreRsvpRepository(db),
    limiter: new FirestoreRateLimiter(db, { max: 100, windowMs: 60_000 }),
    now: () => new Date('2027-01-10T12:00:00-03:00'),
    newToken: () => crypto.randomUUID(),
  };
  for (let i = 0; i < 12; i++) {
    await submitRsvp(
      i % 2 === 0
        ? {
            name: `Pessoa Numero${String(i)}`,
            attending: true,
            document: `RG${String(100000 + i)}`,
          }
        : { name: `Pessoa Numero${String(i)}`, attending: false },
      `10.0.0.${String(i)}`,
      deps,
    );
  }
}

beforeEach(async () => {
  await clearFirestore();
  await seed();
});

afterAll(async () => {
  await closeApps();
});

describe('purgeRsvpData (emulador, relógio simulado)', () => {
  it('não apaga nada antes de 15/03/2027 em São Paulo', async () => {
    const result = await purgeRsvpData(db, new Date('2027-03-14T23:59:59-03:00'), 5);

    expect(result).toEqual({ due: false, deleted: 0 });
    expect(await count(COLLECTIONS.responses)).toBe(12);
    expect(await count(COLLECTIONS.documents)).toBe(6);
  });

  it('em 15/03/2027 apaga respostas, documentos, sessões e limites (em lotes)', async () => {
    const result = await purgeRsvpData(db, new Date('2027-03-15T00:00:00-03:00'), 5);

    expect(result).toEqual({ due: true, deleted: 12 + 6 + 12 + 12 });
    for (const collection of Object.values(COLLECTIONS)) {
      expect(await count(collection)).toBe(0);
    }
  });

  it('depois de 15/03/2027 continua apagando o que restar', async () => {
    await purgeRsvpData(db, new Date('2027-03-15T00:05:00-03:00'));
    const again = await purgeRsvpData(db, new Date('2027-03-16T00:05:00-03:00'));

    expect(again).toEqual({ due: true, deleted: 0 });
  });
});
