import type { Firestore } from 'firebase-admin/firestore';
// Com extensão: o script check-gift-catalog roda este arquivo direto no Node, sem bundle.
import { readGiftsFlag } from '../site/gifts-flag.ts';

/** Documento da coleção `gifts`: id e campos, como vêm do Firestore. */
export interface GiftDoc {
  id: string;
  data: Record<string, unknown>;
}

const positiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

const nonNegativeInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** Estoque coerente: restante entre 0 e o total, reservado entre 0 e o restante (esgotado vale). */
function validStock(data: Record<string, unknown>): boolean {
  const total = data['quantityTotal'];
  const remaining = data['quantityRemaining'];
  const reserved = data['quantityReserved'];
  return (
    positiveInteger(total) &&
    nonNegativeInteger(remaining) &&
    nonNegativeInteger(reserved) &&
    remaining <= total &&
    reserved <= remaining
  );
}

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
      typeof data['order'] !== 'number' ||
      !Number.isFinite(data['order']) ||
      !validStock(data)
    ) {
      problems.push(
        `gifts/${id}: incompleto ou incoerente (name, imageUrl, priceCents, order, quantityTotal, ` +
          'quantityRemaining <= quantityTotal e quantityReserved <= quantityRemaining).',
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

/** Resultado da trava do catálogo no deploy: estado da flag e problemas exigidos por ela. */
export interface GiftCatalogGate {
  giftsEnabled: boolean;
  problems: string[];
}

/**
 * Trava condicional (issue #20): com a flag `config/site.giftsEnabled` desligada, a lista de
 * presentes não aparece nem aceita reservas, então o catálogo real não é exigido. Ligada, exige a
 * coleção `gifts` real e válida, como na issue #12. `require` confere o catálogo mesmo com a flag
 * desligada: é o passo "conferir" antes de ligá-la.
 */
export async function readGiftCatalogGate(
  db: Firestore,
  options: { require?: boolean } = {},
): Promise<GiftCatalogGate> {
  const giftsEnabled = await readGiftsFlag(db);
  if (!giftsEnabled && !options.require) return { giftsEnabled, problems: [] };
  return { giftsEnabled, problems: await readGiftCatalogProblems(db) };
}

/** Argumentos aceitos por `check-gift-catalog`: um projeto e, opcional, `--exigir`. */
export interface CatalogCheckArgs {
  projectId: string;
  requireCatalog: boolean;
}

/**
 * Lê `<projeto> [--exigir]`, com `--exigir` em qualquer posição. Recusa (null) argumento
 * desconhecido, projeto começando com `-` e qualquer número de projetos diferente de um, para
 * `--exigir` nunca virar nome de projeto nem um erro de digitação passar em silêncio.
 */
export function parseCatalogCheckArgs(args: readonly string[]): CatalogCheckArgs | null {
  const projects: string[] = [];
  let requireCatalog = false;
  for (const arg of args) {
    if (arg === '--exigir') requireCatalog = true;
    else if (arg.startsWith('-')) return null;
    else projects.push(arg);
  }
  const [projectId] = projects;
  return projects.length === 1 && projectId ? { projectId, requireCatalog } : null;
}
