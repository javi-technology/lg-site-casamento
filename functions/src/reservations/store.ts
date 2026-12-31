import {
  Timestamp,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
} from 'firebase-admin/firestore';
import {
  COLLECTIONS,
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

export { ReservationError, reservationIdFor, type PublicGift, type ReservationView } from './model';

function giftRef(db: Firestore, id: string): DocumentReference<GiftDoc> {
  return db.collection(COLLECTIONS.gifts).doc(id) as DocumentReference<GiftDoc>;
}

export function reservationRef(db: Firestore, id: string): DocumentReference<ReservationDoc> {
  return db.collection(COLLECTIONS.reservations).doc(id) as DocumentReference<ReservationDoc>;
}

export function donorRef(db: Firestore, id: string): DocumentReference<DonorDoc> {
  return db.collection(COLLECTIONS.donors).doc(id) as DocumentReference<DonorDoc>;
}

export function toPublicGift(id: string, gift: GiftDoc): PublicGift {
  return {
    id,
    name: gift.name,
    imageUrl: gift.imageUrl,
    imageAlt: gift.imageAlt ?? '',
    priceCents: gift.priceCents,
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

export interface ReserveInput {
  giftId: string;
  clientKey: string;
  donor: Donor;
}

/**
 * Abre o pedido de pagamento de um presente, sem prazo e sem cota: o mesmo presente pode ter
 * quantos pedidos quiser ao mesmo tempo. Idempotente pela chave do cliente: repetir atualiza os
 * dados de quem presenteia (enquanto nenhum pagamento foi enviado) sem abrir outro pedido.
 */
export async function reserveGift(
  db: Firestore,
  input: ReserveInput,
  now: Date,
): Promise<ReservationView> {
  const id = reservationIdFor(input.clientKey);
  const resRef = reservationRef(db, id);
  const dRef = donorRef(db, id);

  return db.runTransaction(async (tx) => {
    const existing = await tx.get(resRef);
    if (existing.exists) {
      const res = existing.data() as ReservationDoc;
      if (res.giftId !== input.giftId) throw new ReservationError('key_conflict');
      let donor = donorOf(await tx.get(dRef));
      if (res.status === 'active' && !paymentInFlight(res.payment, now)) {
        donor = input.donor;
        tx.set(dRef, { ...input.donor, giftId: input.giftId });
      }
      return toView(res, donor, now);
    }

    const giftSnap = await tx.get(giftRef(db, input.giftId));
    if (!giftSnap.exists) throw new ReservationError('gift_not_found');
    const gift = giftSnap.data() as GiftDoc;

    const res: ReservationDoc = {
      giftId: input.giftId,
      giftName: gift.name,
      giftImageUrl: gift.imageUrl,
      amountCents: gift.priceCents,
      status: 'active',
      createdAt: Timestamp.fromDate(now),
      attempt: 0,
      payment: null,
      paymentIds: [],
      confirmedPaymentId: null,
    };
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
 * Cancela o pedido de pagamento. Recusa enquanto houver pagamento em andamento (o Pix pendente é
 * cancelado antes no Mercado Pago, por quem chama). Repetir devolve o mesmo estado.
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

    tx.update(resRef, { status: 'cancelled' });
    return toView({ ...res, status: 'cancelled' }, donor, now);
  });
}
