import { Timestamp, type Firestore, type Query } from 'firebase-admin/firestore';
import { isPurgeDue } from './dates';
import { COLLECTIONS } from './store';

export interface PurgeResult {
  due: boolean;
  deleted: number;
}

/** Apaga em lotes tudo o que a consulta devolver. */
async function deleteAll(db: Firestore, query: Query, batchSize: number): Promise<number> {
  let deleted = 0;
  for (;;) {
    const snap = await query.limit(batchSize).get();
    if (snap.empty) {
      return deleted;
    }
    const batch = db.batch();
    snap.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
    deleted += snap.size;
  }
}

/**
 * Descarte diário (LGPD).
 *
 * - Todo dia: apaga sessões de edição e janelas do limite por IP vencidas (expireAt passado).
 * - A partir de 15/03/2027 em São Paulo: apaga todas as respostas, documentos, sessões e janelas.
 */
export async function purgeRsvpData(
  db: Firestore,
  now: Date,
  batchSize = 400,
): Promise<PurgeResult> {
  if (!isPurgeDue(now)) {
    const cutoff = Timestamp.fromDate(now);
    let deleted = 0;
    for (const name of [COLLECTIONS.sessions, COLLECTIONS.rateLimits]) {
      deleted += await deleteAll(db, db.collection(name).where('expireAt', '<', cutoff), batchSize);
    }
    return { due: false, deleted };
  }
  let deleted = 0;
  for (const name of Object.values(COLLECTIONS)) {
    deleted += await deleteAll(db, db.collection(name), batchSize);
  }
  return { due: true, deleted };
}
