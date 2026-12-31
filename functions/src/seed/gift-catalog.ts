import type { Firestore } from 'firebase-admin/firestore';
// Com extensão: o script seed-emulator roda este arquivo direto no Node, sem bundle.
import { GIFT_CATALOG } from '../catalog/gifts.ts';
import { photoFor } from '../catalog/photos.ts';

/**
 * Grava no emulador os 20 presentes reais da #24 (sem quantidade), com a ilustração e o texto
 * alternativo do mapa de fotos. Sobrescreve cada documento, então rodar de novo não duplica. Recusa rodar
 * fora do emulador ou num projeto que não seja `demo-`: o cadastro em produção é manual (README).
 */
export async function seedGiftCatalog(
  db: Firestore,
  env: Record<string, string | undefined>,
): Promise<void> {
  if (!env['FIRESTORE_EMULATOR_HOST']) {
    throw new Error('O seed do catálogo só roda no emulador (FIRESTORE_EMULATOR_HOST ausente).');
  }
  const project = env['GCLOUD_PROJECT'] ?? '';
  if (!project.startsWith('demo-')) {
    throw new Error(`O seed do catálogo só roda em projetos demo- (projeto atual: "${project}").`);
  }
  const batch = db.batch();
  for (const { id, name, priceCents, order } of GIFT_CATALOG) {
    const { src, alt } = photoFor(id);
    batch.set(db.collection('gifts').doc(id), {
      name,
      priceCents,
      order,
      imageUrl: src,
      imageAlt: alt,
    });
  }
  await batch.commit();
}
