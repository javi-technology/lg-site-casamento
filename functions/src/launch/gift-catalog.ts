import type { Firestore } from 'firebase-admin/firestore';
// Com extensão: o script check-gift-catalog roda este arquivo direto no Node, sem bundle.
import { GIFT_CATALOG, type CatalogGift, type GiftId } from '../catalog/gifts.ts';
import { GIFT_PHOTOS, isProvisionalPhoto } from '../catalog/photos.ts';
import { readGiftsFlag } from '../site/gifts-flag.ts';

/** Documento da coleção `gifts`: id e campos, como vêm do Firestore. */
export interface GiftDoc {
  id: string;
  data: Record<string, unknown>;
}

const positiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

const filledText = (value: unknown): boolean => typeof value === 'string' && value.trim() !== '';

function isExample(data: Record<string, unknown>): boolean {
  const name = data['name'];
  const imageUrl = data['imageUrl'];
  return (
    data['example'] === true ||
    (typeof name === 'string' && /\(exemplo\)/i.test(name)) ||
    (typeof imageUrl === 'string' && imageUrl.startsWith('/presentes-exemplo/'))
  );
}

function isComplete(data: Record<string, unknown>): boolean {
  const order = data['order'];
  return (
    filledText(data['name']) &&
    filledText(data['imageUrl']) &&
    positiveInteger(data['priceCents']) &&
    typeof order === 'number' &&
    Number.isFinite(order)
  );
}

const CATALOG_BY_ID = new Map<string, CatalogGift>(GIFT_CATALOG.map((g) => [g.id, g]));

/**
 * Problemas que impedem publicar a lista de presentes (#6, #12, #24): catálogo vazio, presentes de
 * exemplo, itens incompletos, fora do catálogo real da #24 ou faltando, nome ou valor diferente
 * dele, foto provisória ou diferente do mapa `catalog/photos.ts`. Sem cota: campos de quantidade
 * antigos são ignorados. As mensagens citam só o id do documento.
 */
export function giftCatalogProblems(
  gifts: GiftDoc[],
  photos: Readonly<Record<GiftId, string>> = GIFT_PHOTOS,
): string[] {
  if (gifts.length === 0) {
    return ['gifts: catálogo vazio; cadastre os presentes reais no Firestore.'];
  }
  const problems: string[] = [];
  for (const { id, data } of gifts) {
    const expected = CATALOG_BY_ID.get(id);
    const imageUrl = data['imageUrl'];
    if (isExample(data)) {
      problems.push(`gifts/${id}: presente de exemplo; troque pelo presente real.`);
    } else if (!isComplete(data)) {
      problems.push(`gifts/${id}: incompleto (name, imageUrl, priceCents, order).`);
    } else if (!expected) {
      problems.push(`gifts/${id}: fora do catálogo da issue #24.`);
    } else if (data['name'] !== expected.name || data['priceCents'] !== expected.priceCents) {
      problems.push(`gifts/${id}: nome ou valor diferente do catálogo da issue #24.`);
    } else if (typeof imageUrl === 'string' && isProvisionalPhoto(imageUrl)) {
      problems.push(`gifts/${id}: foto provisória; troque pela definitiva.`);
    } else if (imageUrl !== photos[expected.id] || isProvisionalPhoto(photos[expected.id])) {
      problems.push(`gifts/${id}: imageUrl diferente da foto em functions/src/catalog/photos.ts.`);
    }
  }
  const present = new Set(gifts.map((g) => g.id));
  for (const { id } of GIFT_CATALOG) {
    if (!present.has(id)) problems.push(`gifts/${id}: falta no Firestore.`);
  }
  return problems;
}

/** Lê a coleção `gifts` (só leitura) e devolve os problemas de `giftCatalogProblems`. */
export async function readGiftCatalogProblems(
  db: Firestore,
  photos: Readonly<Record<GiftId, string>> = GIFT_PHOTOS,
): Promise<string[]> {
  const snap = await db.collection('gifts').get();
  return giftCatalogProblems(
    snap.docs.map((doc) => ({ id: doc.id, data: doc.data() })),
    photos,
  );
}

/** Resultado da trava do catálogo no deploy: estado da flag e problemas exigidos por ela. */
export interface GiftCatalogGate {
  giftsEnabled: boolean;
  problems: string[];
}

/**
 * Trava condicional (issue #20): com a flag `config/site.giftsEnabled` desligada, a lista de
 * presentes não aparece nem aceita reservas, então o catálogo real não é exigido. Ligada, exige a
 * coleção `gifts` real e válida (issues #12 e #24). `require` confere o catálogo mesmo com a flag
 * desligada: é o passo "conferir" antes de ligá-la.
 */
export async function readGiftCatalogGate(
  db: Firestore,
  options: { require?: boolean; photos?: Readonly<Record<GiftId, string>> } = {},
): Promise<GiftCatalogGate> {
  const giftsEnabled = await readGiftsFlag(db);
  if (!giftsEnabled && !options.require) return { giftsEnabled, problems: [] };
  return { giftsEnabled, problems: await readGiftCatalogProblems(db, options.photos) };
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
