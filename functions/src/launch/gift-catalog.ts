import type { Firestore } from 'firebase-admin/firestore';

/** Documento da coleção `gifts`: id e campos, como vêm do Firestore. */
export interface GiftDoc {
  id: string;
  data: Record<string, unknown>;
}

const positiveInteger = (value: unknown): boolean =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

const filledText = (value: unknown): boolean => typeof value === 'string' && value.trim() !== '';

/**
 * Problemas que impedem publicar a lista de presentes (#6, issue #12): catálogo vazio, presentes de
 * exemplo (seed dos emuladores) ou itens incompletos. As mensagens citam só o id do documento.
 */
export function giftCatalogProblems(gifts: GiftDoc[]): string[] {
  if (gifts.length === 0) {
    return ['gifts: catálogo vazio; cadastre os presentes reais no Firestore.'];
  }
  const problems: string[] = [];
  for (const { id, data } of gifts) {
    const name = data['name'];
    const imageUrl = data['imageUrl'];
    if (
      data['example'] === true ||
      (typeof name === 'string' && /\(exemplo\)/i.test(name)) ||
      (typeof imageUrl === 'string' && imageUrl.startsWith('/presentes-exemplo/'))
    ) {
      problems.push(`gifts/${id}: presente de exemplo; troque pelo presente real.`);
    } else if (
      !filledText(name) ||
      !filledText(imageUrl) ||
      !positiveInteger(data['priceCents']) ||
      !positiveInteger(data['quantityTotal'])
    ) {
      problems.push(
        `gifts/${id}: incompleto (name, imageUrl, priceCents e quantityTotal são obrigatórios).`,
      );
    }
  }
  return problems;
}

/** Lê a coleção `gifts` (só leitura) e devolve os problemas de `giftCatalogProblems`. */
export async function readGiftCatalogProblems(db: Firestore): Promise<string[]> {
  const snap = await db.collection('gifts').get();
  return giftCatalogProblems(snap.docs.map((doc) => ({ id: doc.id, data: doc.data() })));
}
