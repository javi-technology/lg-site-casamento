import type { Firestore } from 'firebase-admin/firestore';

/**
 * Catálogo de EXEMPLO, só para emuladores e testes. Não são os presentes reais: o catálogo real
 * é cadastrado pelos noivos direto na coleção `gifts` do Firestore do projeto.
 */
export const EXAMPLE_GIFTS = [
  {
    id: 'par-de-tacas',
    name: 'Par de taças (exemplo)',
    imageUrl: '/presentes-exemplo/tacas.svg',
    priceCents: 12000,
    quantityTotal: 1,
    order: 1,
    example: true,
  },
  {
    id: 'jogo-de-xicaras',
    name: 'Jogo de xícaras (exemplo)',
    imageUrl: '/presentes-exemplo/xicaras.svg',
    priceCents: 18000,
    quantityTotal: 5,
    order: 2,
    example: true,
  },
  {
    id: 'panela-de-ferro',
    name: 'Panela de ferro (exemplo)',
    imageUrl: '/presentes-exemplo/panela.svg',
    priceCents: 35000,
    quantityTotal: 2,
    order: 3,
    example: true,
  },
] as const;

/** Grava o catálogo de exemplo. Recusa rodar fora do emulador ou num projeto que não seja `demo-`. */
export async function seedExampleCatalog(
  db: Firestore,
  env: Record<string, string | undefined>,
): Promise<void> {
  if (!env['FIRESTORE_EMULATOR_HOST']) {
    throw new Error('O seed de exemplo só roda no emulador (FIRESTORE_EMULATOR_HOST ausente).');
  }
  const project = env['GCLOUD_PROJECT'] ?? '';
  if (!project.startsWith('demo-')) {
    throw new Error(`O seed de exemplo só roda em projetos demo- (projeto atual: "${project}").`);
  }
  const batch = db.batch();
  for (const { id, ...gift } of EXAMPLE_GIFTS) {
    batch.set(db.collection('gifts').doc(id), {
      ...gift,
      quantityRemaining: gift.quantityTotal,
      quantityReserved: 0,
    });
  }
  await batch.commit();
}
