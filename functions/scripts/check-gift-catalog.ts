// Trava do catálogo real de presentes (issues #12 e #24), só leitura. Roda no workflow de deploy
// depois da autenticação. Lê a flag config/site.giftsEnabled (issue #20): desligada, a lista não
// aparece no site, então o catálogo não é exigido; ligada, falha se a coleção gifts do projeto não
// tiver exatamente os 20 presentes de functions/src/catalog/gifts.ts (nomes e valores exatos), com
// as fotos (ilustrações) e textos alternativos de functions/src/catalog/photos.ts; a foto
// provisória genérica é recusada. A trava de placeholders (scripts/check-launch-ready.mjs)
// não depende da flag. Uso: node functions/scripts/check-gift-catalog.ts <projeto> [--exigir].
// --exigir (em qualquer posição) confere o catálogo mesmo com a flag desligada, antes de ligá-la.
// Argumento desconhecido ou projeto começando com - saem com 2. Só imprime ids.
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { parseCatalogCheckArgs, readGiftCatalogGate } from '../src/launch/gift-catalog.ts';

const args = parseCatalogCheckArgs(process.argv.slice(2));
if (!args) {
  console.error('Uso: node functions/scripts/check-gift-catalog.ts <projeto> [--exigir]');
  process.exit(2);
}
const { projectId, requireCatalog } = args;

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
    console.error('A lista de presentes não pode ir ao ar assim (issues #12 e #24):');
    for (const problem of problems) console.error(`- ${problem}`);
    process.exitCode = 1;
  } else {
    console.log('Catálogo de presentes real: pronto para publicar.');
  }
} finally {
  await db.terminate();
  await deleteApp(app);
}
