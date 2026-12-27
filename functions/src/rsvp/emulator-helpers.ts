import { deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

export const PROJECT_ID = 'demo-lg-site-casamento';

/** Firestore do Admin SDK apontando para o emulador (FIRESTORE_EMULATOR_HOST). */
export function emulatorFirestore(): Firestore {
  if (!process.env['FIRESTORE_EMULATOR_HOST']) {
    throw new Error('Rode pelo emulador: npm run test:emulator');
  }
  const app = getApps()[0] ?? initializeApp({ projectId: PROJECT_ID });
  return getFirestore(app);
}

export async function clearFirestore(): Promise<void> {
  const host = process.env['FIRESTORE_EMULATOR_HOST'] ?? '';
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, {
    method: 'DELETE',
  });
}

export async function closeApps(): Promise<void> {
  await Promise.all(getApps().map((app) => deleteApp(app)));
}
