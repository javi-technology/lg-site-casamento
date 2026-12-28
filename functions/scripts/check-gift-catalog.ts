// Trava do catálogo real de presentes (issue #12), só leitura. Roda no workflow de deploy depois da
// autenticação. Lê a flag config/site.giftsEnabled (issue #20): desligada, a lista não aparece no
// site, então o catálogo não é exigido; ligada, falha se a coleção gifts do projeto estiver vazia,
// com presentes de exemplo ou incompletos. A trava de placeholders (scripts/check-launch-ready.mjs)
// não depende da flag. Uso: node functions/scripts/check-gift-catalog.ts <projeto> [--exigir].
// --exigir confere o catálogo mesmo com a flag desligada (antes de ligá-la). Só imprime ids.
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readGiftCatalogGate } from '../src/launch/gift-catalog.ts';

const projectId = process.argv[2];
if (!projectId) {
  console.error('Uso: node functions/scripts/check-gift-catalog.ts <projeto> [--exigir]');
  process.exit(2);
}

const requireCatalog = process.argv.slice(3).includes('--exigir');

const app = initializeApp({ projectId });
const db = getFirestore(app);
try {
  const { giftsEnabled, problems } = await readGiftCatalogGate(db, { require: requireCatalog });
  if (!giftsEnabled && !requireCatalog) {
    console.log(
      'Lista de presentes desligada (config/site.giftsEnabled não é true): o catálogo gifts não ' +
        'é exigido. Antes de ligar a flag, cadastre e confira os presentes reais (README).',
    );
  } else if (problems.length > 0) {
    console.error('A lista de presentes não pode ir ao ar assim (issue #12):');
    for (const problem of problems) console.error(`- ${problem}`);
    process.exitCode = 1;
  } else {
    console.log('Catálogo de presentes real: pronto para publicar.');
  }
} finally {
  await db.terminate();
  await deleteApp(app);
}
