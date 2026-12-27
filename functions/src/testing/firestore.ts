import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

/**
 * Firestore do emulador para os testes. Cada arquivo de teste usa um projeto próprio, para que os
 * arquivos rodem em paralelo sem apagar os dados uns dos outros.
 */
export function emulatorFirestore(projectId: string): {
  db: Firestore;
  clear: () => Promise<void>;
  close: () => Promise<void>;
} {
  const host = process.env['FIRESTORE_EMULATOR_HOST'];
  if (!host) {
    throw new Error(
      'FIRESTORE_EMULATOR_HOST não definido: rode os testes com `npm run test:emulator`, que sobe o emulador.',
    );
  }
  const app: App = initializeApp({ projectId }, projectId);
  const db = getFirestore(app);
  return {
    db,
    clear: async () => {
      const response = await fetch(
        `http://${host}/emulator/v1/projects/${projectId}/databases/(default)/documents`,
        { method: 'DELETE' },
      );
      if (!response.ok) throw new Error(`falha ao limpar o emulador: ${String(response.status)}`);
    },
    close: () => deleteApp(app),
  };
}

export interface GiftSeed {
  name?: string;
  imageUrl?: string;
  priceCents?: number;
  quantityTotal?: number;
  quantityRemaining?: number;
  quantityReserved?: number;
  order?: number;
}

export async function seedGift(db: Firestore, id: string, data: GiftSeed = {}): Promise<void> {
  await db
    .collection('gifts')
    .doc(id)
    .set({
      name: 'Par de taças',
      imageUrl: '/presentes-exemplo/tacas.svg',
      priceCents: 12000,
      quantityTotal: 1,
      quantityRemaining: data.quantityTotal ?? 1,
      quantityReserved: 0,
      order: 1,
      ...data,
    });
}
