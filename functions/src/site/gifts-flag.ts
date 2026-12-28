import type { Firestore } from 'firebase-admin/firestore';

/**
 * Documento da flag da lista de presentes (issue #20). Campo `giftsEnabled: boolean`, desligado por
 * padrão: documento ou campo ausente, ou qualquer valor diferente de `true`, contam como desligado.
 * Só o Admin SDK (Functions e scripts) e o console escrevem; ver firestore.rules.
 */
export const GIFTS_FLAG_DOC = 'config/site';

/** Valor bruto da flag: `true` só se `config/site.giftsEnabled` for exatamente `true`. */
export async function readGiftsFlag(db: Firestore): Promise<boolean> {
  const snap = await db.doc(GIFTS_FLAG_DOC).get();
  return snap.get('giftsEnabled') === true;
}

/**
 * Lista de presentes liberada em runtime: flag ligada **e** catálogo `gifts` com ao menos um
 * presente visível na lista (com `order`). Ligar a flag sem catálogo não expõe uma lista vazia,
 * porque a trava do catálogo (`check-gift-catalog`) só roda no deploy.
 */
export async function giftsAvailable(db: Firestore): Promise<boolean> {
  if (!(await readGiftsFlag(db))) return false;
  // Mesma consulta base de listGifts (orderBy('order')): presente sem `order` não entra na lista,
  // então também não conta aqui.
  const catalog = await db.collection('gifts').orderBy('order').limit(1).get();
  return !catalog.empty;
}
