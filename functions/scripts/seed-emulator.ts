// Grava o catálogo de EXEMPLO no Firestore do emulador. Recusa rodar fora do emulador.
// Uso: npm run seed:emulator -w functions (com os emuladores no ar).
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { seedExampleCatalog } from '../src/seed/example-catalog.ts';

const env = { GCLOUD_PROJECT: 'demo-lg-site-casamento', ...process.env };
const db = getFirestore(initializeApp({ projectId: env.GCLOUD_PROJECT }));
await seedExampleCatalog(db, env);
console.log('Catálogo de exemplo gravado no emulador.');
