import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { photoFor } from '../catalog/photos';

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
  imageAlt?: string;
  priceCents?: number;
  order?: number;
}

/** Grava um presente do catálogo, sem cota: cada um pode ser escolhido por quantos quiserem. */
export async function seedGift(db: Firestore, id: string, data: GiftSeed = {}): Promise<void> {
  await db
    .collection('gifts')
    .doc(id)
    .set({
      name: 'Um pedido de iFood',
      imageUrl: photoFor('pedido-de-ifood').src,
      imageAlt: photoFor('pedido-de-ifood').alt,
      priceCents: 10000,
      order: 1,
      ...data,
    });
}
