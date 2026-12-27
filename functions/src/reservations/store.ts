import {
  Timestamp,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import {
  COLLECTIONS,
  RESERVATION_MINUTES,
  ReservationError,
  paymentInFlight,
  reservationIdFor,
  toView,
  type Donor,
  type DonorDoc,
  type GiftDoc,
  type PublicGift,
  type ReservationDoc,
  type ReservationView,
} from './model';

export {
  RESERVATION_MINUTES,
  ReservationError,
  reservationIdFor,
  type PublicGift,
  type ReservationView,
} from './model';

const LAZY_RELEASE_LIMIT = 20;
const EXPIRE_BATCH_LIMIT = 200;

function giftRef(db: Firestore, id: string): DocumentReference<GiftDoc> {
  return db.collection(COLLECTIONS.gifts).doc(id) as DocumentReference<GiftDoc>;
}

export function reservationRef(db: Firestore, id: string): DocumentReference<ReservationDoc> {
  return db.collection(COLLECTIONS.reservations).doc(id) as DocumentReference<ReservationDoc>;
}

export function donorRef(db: Firestore, id: string): DocumentReference<DonorDoc> {
  return db.collection(COLLECTIONS.donors).doc(id) as DocumentReference<DonorDoc>;
}

function available(gift: GiftDoc): number {
  return Math.max(0, gift.quantityRemaining - gift.quantityReserved);
}

export function toPublicGift(id: string, gift: GiftDoc): PublicGift {
  const quantityAvailable = available(gift);
  let status: PublicGift['status'] = 'available';
  if (gift.quantityRemaining <= 0) status = 'sold_out';
  else if (quantityAvailable === 0) status = 'reserved';
  return {
    id,
    name: gift.name,
    imageUrl: gift.imageUrl,
    priceCents: gift.priceCents,
    quantityTotal: gift.quantityTotal,
    quantityAvailable,
    status,
  };
}

/** Catálogo público na ordem definida pelos noivos. */
export async function listGifts(db: Firestore): Promise<PublicGift[]> {
  const snap = await db.collection(COLLECTIONS.gifts).orderBy('order').get();
  return snap.docs.map((doc) => toPublicGift(doc.id, doc.data() as GiftDoc));
}

function donorOf(snap: DocumentSnapshot<DonorDoc>): Donor {
  const data = snap.data();
  return { name: data?.name ?? '', message: data?.message ?? '', email: data?.email ?? '' };
}

/**
 * Solta a unidade segura por uma reserva ativa. Só escreve: as leituras da reserva e do presente
 * já foram feitas pela transação que chama.
 */
export function releaseInTx(
  tx: Transaction,
  ref: DocumentReference<ReservationDoc>,
  reason: 'expired' | 'cancelled',
  gift: { ref: DocumentReference<GiftDoc>; data: GiftDoc },
): void {
  gift.data.quantityReserved = Math.max(0, gift.data.quantityReserved - 1);
  tx.update(gift.ref, { quantityReserved: gift.data.quantityReserved });
  tx.update(ref, { status: 'released', releaseReason: reason, holdUntil: null });
}

function isStale(res: ReservationDoc, now: Date): boolean {
  return res.status === 'active' && !!res.holdUntil && res.holdUntil.toMillis() <= now.getTime();
}

export interface ReserveInput {
  giftId: string;
  clientKey: string;
  donor: Donor;
}

/**
 * Reserva uma unidade por 15 minutos. Idempotente pela chave do cliente: repetir atualiza os
 * dados de quem presenteia (enquanto nenhum pagamento foi enviado) sem segurar outra unidade.
 * A transação lê o presente, então duas reservas da última unidade nunca vencem juntas.
 */
export async function reserveGift(
  db: Firestore,
  input: ReserveInput,
  now: Date,
): Promise<ReservationView> {
  const id = reservationIdFor(input.clientKey);
  const resRef = reservationRef(db, id);
  const dRef = donorRef(db, id);
  const gRef = giftRef(db, input.giftId);
  const nowTs = Timestamp.fromDate(now);

  return db.runTransaction(async (tx) => {
    const existing = await tx.get(resRef);
    if (existing.exists) {
      const res = existing.data() as ReservationDoc;
      if (res.giftId !== input.giftId) throw new ReservationError('key_conflict');
      const donorSnap = await tx.get(dRef);
      let donor = donorOf(donorSnap);
      if (res.status === 'active' && !isStale(res, now) && !paymentInFlight(res.payment, now)) {
        donor = input.donor;
        tx.set(dRef, { ...input.donor, giftId: input.giftId });
      }
      return toView(res, donor, now);
    }

    const stale = await tx.get(
      db
        .collection(COLLECTIONS.reservations)
        .where('giftId', '==', input.giftId)
        .where('status', '==', 'active')
        .where('holdUntil', '<=', nowTs)
        .limit(LAZY_RELEASE_LIMIT),
    );
    const giftSnap = await tx.get(gRef);
    if (!giftSnap.exists) throw new ReservationError('gift_not_found');
    const gift = { ref: gRef, data: giftSnap.data() as GiftDoc };

    for (const doc of stale.docs) {
      releaseInTx(tx, doc.ref as DocumentReference<ReservationDoc>, 'expired', gift);
    }

    if (gift.data.quantityRemaining <= 0) throw new ReservationError('sold_out');
    if (available(gift.data) < 1) throw new ReservationError('reserved_by_other');

    const expiresAt = Timestamp.fromMillis(now.getTime() + RESERVATION_MINUTES * 60_000);
    const res: ReservationDoc = {
      giftId: input.giftId,
      giftName: gift.data.name,
      giftImageUrl: gift.data.imageUrl,
      amountCents: gift.data.priceCents,
      status: 'active',
      releaseReason: null,
      createdAt: nowTs,
      expiresAt,
      holdUntil: expiresAt,
      attempt: 0,
      payment: null,
      paymentIds: [],
      confirmedPaymentId: null,
      refundPaymentId: null,
    };
    tx.update(gRef, { quantityReserved: gift.data.quantityReserved + 1 });
    tx.create(resRef, res);
    tx.create(dRef, { ...input.donor, giftId: input.giftId });
    return toView(res, input.donor, now);
  });
}

/** Estado da reserva para o navegador, ou null se a chave não corresponde a nenhuma. */
export async function getReservation(
  db: Firestore,
  clientKey: string,
  now: Date,
): Promise<ReservationView | null> {
  const id = reservationIdFor(clientKey);
  const [resSnap, donorSnap] = await Promise.all([
    reservationRef(db, id).get(),
    donorRef(db, id).get(),
  ]);
  if (!resSnap.exists) return null;
  return toView(resSnap.data() as ReservationDoc, donorOf(donorSnap), now);
}

/**
 * Cancela a reserva e solta a unidade. Recusa enquanto houver pagamento em andamento (o Pix
 * pendente é cancelado antes no Mercado Pago, por quem chama). Repetir não solta outra unidade.
 */
export async function cancelReservation(
  db: Firestore,
  clientKey: string,
  now: Date,
): Promise<ReservationView> {
  const id = reservationIdFor(clientKey);
  const resRef = reservationRef(db, id);
  const dRef = donorRef(db, id);

  return db.runTransaction(async (tx) => {
    const resSnap = await tx.get(resRef);
    if (!resSnap.exists) throw new ReservationError('reservation_not_found');
    const res = resSnap.data() as ReservationDoc;
    const donor = donorOf(await tx.get(dRef));
    if (res.status !== 'active') return toView(res, donor, now);
    if (paymentInFlight(res.payment, now)) throw new ReservationError('payment_in_progress');

    const gRef = giftRef(db, res.giftId);
    const giftSnap = await tx.get(gRef);
    releaseInTx(tx, resRef, 'cancelled', { ref: gRef, data: giftSnap.data() as GiftDoc });
    return toView(
      { ...res, status: 'released', releaseReason: 'cancelled', holdUntil: null },
      donor,
      now,
    );
  });
}

/** Job agendado: solta as unidades das reservas vencidas. Devolve quantas soltou. */
export async function expireReservations(db: Firestore, now: Date): Promise<number> {
  const stale = await db
    .collection(COLLECTIONS.reservations)
    .where('status', '==', 'active')
    .where('holdUntil', '<=', Timestamp.fromDate(now))
    .limit(EXPIRE_BATCH_LIMIT)
    .get();

  let released = 0;
  for (const doc of stale.docs) {
    const ref = doc.ref as DocumentReference<ReservationDoc>;
    const did = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const res = snap.data();
      if (!res || !isStale(res, now)) return false;
      const gRef = giftRef(db, res.giftId);
      const giftSnap = await tx.get(gRef);
      releaseInTx(tx, ref, 'expired', { ref: gRef, data: giftSnap.data() as GiftDoc });
      return true;
    });
    if (did) released += 1;
  }
  return released;
}
