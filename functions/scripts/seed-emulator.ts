// Grava os 20 presentes reais da #24 (com as fotos do mapa, hoje provisórias) no Firestore do
// emulador. Recusa rodar fora do emulador. Uso: npm run seed:emulator -w functions (com os
// emuladores no ar).
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { seedGiftCatalog } from '../src/seed/gift-catalog.ts';

const env = { GCLOUD_PROJECT: 'demo-lg-site-casamento', ...process.env };
const db = getFirestore(initializeApp({ projectId: env.GCLOUD_PROJECT }));
await seedGiftCatalog(db, env);
console.log('Catálogo de presentes gravado no emulador.');
