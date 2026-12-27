import type { Firestore } from 'firebase-admin/firestore';
import { isPurgeDue } from './dates';
import { COLLECTIONS } from './store';

export interface PurgeResult {
  due: boolean;
  deleted: number;
}

/**
 * Descarte (LGPD): a partir de 15/03/2027 em São Paulo, apaga todas as respostas, documentos,
 * sessões de edição e janelas de limite. Antes disso não faz nada. Roda todo dia pelo job
 * agendado, então o que sobrar de uma execução sai na seguinte.
 */
export async function purgeRsvpData(
  db: Firestore,
  now: Date,
  batchSize = 400,
): Promise<PurgeResult> {
  if (!isPurgeDue(now)) {
    return { due: false, deleted: 0 };
  }
  let deleted = 0;
  for (const name of Object.values(COLLECTIONS)) {
    const collection = db.collection(name);
    for (;;) {
      const snap = await collection.limit(batchSize).get();
      if (snap.empty) {
        break;
      }
      const batch = db.batch();
      snap.docs.forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
      deleted += snap.size;
    }
  }
  return { due: true, deleted };
}
