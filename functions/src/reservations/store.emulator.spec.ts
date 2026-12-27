import { Timestamp } from 'firebase-admin/firestore';
import { emulatorFirestore, seedGift } from '../testing/firestore';
import {
  RESERVATION_MINUTES,
  ReservationError,
  cancelReservation,
  expireReservations,
  getReservation,
  listGifts,
  reservationIdFor,
  reserveGift,
} from './store';

const { db, clear, close } = emulatorFirestore('demo-store-spec');

const NOW = new Date('2026-12-27T15:00:00.000Z');
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);
const donor = { name: 'Ana', message: 'Felicidades!', email: 'ana@example.com' };
const KEY_A = '0b6f8a3e-6a0c-4a8e-9a65-1f0d7e1d2c3a';
const KEY_B = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';

async function gift(id: string) {
  const snap = await db.collection('gifts').doc(id).get();
  return snap.data() as Record<string, unknown>;
}

beforeEach(clear);
afterAll(close);

describe('listGifts', () => {
  it('devolve só os dados públicos, em centavos, na ordem do catálogo', async () => {
    await seedGift(db, 'xicaras', { name: 'Jogo de xícaras', priceCents: 18000, order: 2 });
    await seedGift(db, 'tacas', { name: 'Par de taças', priceCents: 12000, order: 1 });

    const gifts = await listGifts(db);

    expect(gifts).toEqual([
      {
        id: 'tacas',
        name: 'Par de taças',
        imageUrl: '/presentes-exemplo/tacas.svg',
        priceCents: 12000,
        quantityTotal: 1,
        quantityAvailable: 1,
        status: 'available',
      },
      {
        id: 'xicaras',
        name: 'Jogo de xícaras',
        imageUrl: '/presentes-exemplo/tacas.svg',
        priceCents: 18000,
        quantityTotal: 1,
        quantityAvailable: 1,
        status: 'available',
      },
    ]);
  });

  it('conta como disponíveis só as unidades livres, sem mudar o total', async () => {
    await seedGift(db, 'panela', { quantityTotal: 5, quantityRemaining: 4, quantityReserved: 1 });

    const [panela] = await listGifts(db);

    expect(panela).toMatchObject({ quantityTotal: 5, quantityAvailable: 3, status: 'available' });
  });

  it('marca "reservado" quando todas as unidades que restam estão em pagamento', async () => {
    await seedGift(db, 'panela', { quantityTotal: 2, quantityRemaining: 1, quantityReserved: 1 });

    const [panela] = await listGifts(db);

    expect(panela).toMatchObject({ quantityAvailable: 0, status: 'reserved' });
  });

  it('marca "esgotado" só quando a quantidade restante zera', async () => {
    await seedGift(db, 'panela', { quantityTotal: 2, quantityRemaining: 0 });

    const [panela] = await listGifts(db);

    expect(panela).toMatchObject({ quantityAvailable: 0, status: 'sold_out' });
  });
});

describe('reserveGift', () => {
  it('cria a reserva de 15 minutos e segura uma unidade', async () => {
    await seedGift(db, 'tacas', { quantityTotal: 3 });

    const view = await reserveGift(db, { giftId: 'tacas', clientKey: KEY_A, donor }, NOW);

    expect(RESERVATION_MINUTES).toBe(15);
    expect(view).toMatchObject({
      state: 'active',
      gift: { id: 'tacas', name: 'Par de taças', priceCents: 12000 },
      expiresAt: minutes(15).toISOString(),
      donor,
      pix: null,
      lastResult: null,
    });
    expect(await gift('tacas')).toMatchObject({ quantityRemaining: 3, quantityReserved: 1 });
  });

  it('guarda nome, mensagem e e-mail numa coleção à parte, fora da reserva', async () => {
    await seedGift(db, 'tacas');

    await reserveGift(db, { giftId: 'tacas', clientKey: KEY_A, donor }, NOW);

    const id = reservationIdFor(KEY_A);
    const reservation = (await db.collection('reservations').doc(id).get()).data();
    const stored = (await db.collection('donors').doc(id).get()).data();
    expect(JSON.stringify(reservation)).not.toContain('ana@example.com');
    expect(stored).toMatchObject({ ...donor, giftId: 'tacas' });
  });

  it('não guarda a chave do cliente, só o hash dela', async () => {
    await seedGift(db, 'tacas');

    await reserveGift(db, { giftId: 'tacas', clientKey: KEY_A, donor }, NOW);

    const id = reservationIdFor(KEY_A);
    expect(id).not.toContain(KEY_A);
    const reservation = (await db.collection('reservations').doc(id).get()).data();
    expect(JSON.stringify(reservation)).not.toContain(KEY_A);
  });

  it('é idempotente pela chave do cliente: repetir não segura outra unidade', async () => {
    await seedGift(db, 'tacas', { quantityTotal: 3 });

    await reserveGift(db, { giftId: 'tacas', clientKey: KEY_A, donor }, NOW);
    const again = await reserveGift(
      db,
      { giftId: 'tacas', clientKey: KEY_A, donor: { ...donor, name: 'Ana Lima' } },
      minutes(2),
    );

    expect(again.expiresAt).toBe(minutes(15).toISOString());
    expect(again.donor.name).toBe('Ana Lima');
    expect(await gift('tacas')).toMatchObject({ quantityReserved: 1 });
  });

  it('recusa a mesma chave para outro presente', async () => {
    await seedGift(db, 'tacas');
    await seedGift(db, 'panela');
    await reserveGift(db, { giftId: 'tacas', clientKey: KEY_A, donor }, NOW);

    await expect(
      reserveGift(db, { giftId: 'panela', clientKey: KEY_A, donor }, NOW),
    ).rejects.toMatchObject({ code: 'key_conflict' });
  });

  it('diz "esgotado" quando a quantidade restante é zero', async () => {
    await seedGift(db, 'tacas', { quantityTotal: 1, quantityRemaining: 0 });

    const error = await reserveGift(db, { giftId: 'tacas', clientKey: KEY_A, donor }, NOW).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(ReservationError);
    expect(error).toMatchObject({ code: 'sold_out' });
  });

  it('diz "reservado por outra pessoa" quando o que resta está em pagamento', async () => {
    await seedGift(db, 'tacas', { quantityTotal: 1 });
    await reserveGift(db, { giftId: 'tacas', clientKey: KEY_A, donor }, NOW);

    await expect(
      reserveGift(db, { giftId: 'tacas', clientKey: KEY_B, donor }, minutes(1)),
    ).rejects.toMatchObject({ code: 'reserved_by_other' });
  });

  it('diz "presente não encontrado" para id desconhecido', async () => {
    await expect(
      reserveGift(db, { giftId: 'nada', clientKey: KEY_A, donor }, NOW),
    ).rejects.toMatchObject({ code: 'gift_not_found' });
  });

  it('na corrida pela última unidade, só uma de duas reservas simultâneas vence', async () => {
    await seedGift(db, 'tacas', { quantityTotal: 1 });

    const results = await Promise.allSettled([
      reserveGift(db, { giftId: 'tacas', clientKey: KEY_A, donor }, NOW),
      reserveGift(db, { giftId: 'tacas', clientKey: KEY_B, donor }, NOW),
    ]);

    const won = results.filter((r) => r.status === 'fulfilled');
    const lost = results.filter((r) => r.status === 'rejected');
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect((lost[0] as PromiseRejectedResult).reason).toMatchObject({ code: 'reserved_by_other' });
    expect(await gift('tacas')).toMatchObject({ quantityRemaining: 1, quantityReserved: 1 });
  });

  it('libera na hora reservas vencidas do mesmo presente antes de recusar', async () => {
    await seedGift(db, 'tacas', { quantityTotal: 1 });
    await reserveGift(db, { giftId: 'tacas', clientKey: KEY_A, donor }, NOW);

    const view = await reserveGift(db, { giftId: 'tacas', clientKey: KEY_B, donor }, minutes(16));

    expect(view.state).toBe('active');
    expect(await gift('tacas')).toMatchObject({ quantityReserved: 1 });
    expect((await getReservation(db, KEY_A, minutes(16)))?.state).toBe('expired');
  });
});

describe('getReservation', () => {
  it('devolve null para chave desconhecida', async () => {
    expect(await getReservation(db, KEY_A, NOW)).toBeNull();
  });

  it('mostra a reserva como vencida depois dos 15 minutos', async () => {
    await seedGift(db, 'tacas');
    await reserveGift(db, { giftId: 'tacas', clientKey: KEY_A, donor }, NOW);

    expect((await getReservation(db, KEY_A, minutes(14)))?.state).toBe('active');
    expect((await getReservation(db, KEY_A, minutes(15)))?.state).toBe('expired');
  });
});

describe('expireReservations', () => {
  it('libera as unidades das reservas vencidas e mantém as válidas', async () => {
    await seedGift(db, 'tacas', { quantityTotal: 3 });
    await reserveGift(db, { giftId: 'tacas', clientKey: KEY_A, donor }, NOW);
    await reserveGift(db, { giftId: 'tacas', clientKey: KEY_B, donor }, minutes(10));

    const released = await expireReservations(db, minutes(16));

    expect(released).toBe(1);
    expect(await gift('tacas')).toMatchObject({ quantityRemaining: 3, quantityReserved: 1 });
    expect(await getReservation(db, KEY_A, minutes(16))).toMatchObject({
      state: 'expired',
      lastResult: null,
    });
    expect((await getReservation(db, KEY_B, minutes(16)))?.state).toBe('active');
  });

  it('não libera duas vezes a mesma reserva', async () => {
    await seedGift(db, 'tacas', { quantityTotal: 3 });
    await reserveGift(db, { giftId: 'tacas', clientKey: KEY_A, donor }, NOW);

    await expireReservations(db, minutes(16));
    const second = await expireReservations(db, minutes(17));

    expect(second).toBe(0);
    expect(await gift('tacas')).toMatchObject({ quantityReserved: 0 });
  });

  it('mantém a reserva com pagamento em análise mesmo depois do prazo', async () => {
    await seedGift(db, 'tacas');
    await reserveGift(db, { giftId: 'tacas', clientKey: KEY_A, donor }, NOW);
    await db
      .collection('reservations')
      .doc(reservationIdFor(KEY_A))
      .update({
        holdUntil: null,
        payment: { id: '1', method: 'card', status: 'in_process', attempt: 1 },
      });

    const released = await expireReservations(db, minutes(60));

    expect(released).toBe(0);
    expect(await gift('tacas')).toMatchObject({ quantityReserved: 1 });
    expect((await getReservation(db, KEY_A, minutes(60)))?.state).toBe('in_process');
  });
});

describe('cancelReservation', () => {
  it('libera a unidade e marca a reserva como cancelada', async () => {
    await seedGift(db, 'tacas');
    await reserveGift(db, { giftId: 'tacas', clientKey: KEY_A, donor }, NOW);

    const view = await cancelReservation(db, KEY_A, minutes(1));

    expect(view.state).toBe('cancelled');
    expect(await gift('tacas')).toMatchObject({ quantityReserved: 0 });
  });

  it('recusa cancelar com pagamento de cartão em análise', async () => {
    await seedGift(db, 'tacas');
    await reserveGift(db, { giftId: 'tacas', clientKey: KEY_A, donor }, NOW);
    await db
      .collection('reservations')
      .doc(reservationIdFor(KEY_A))
      .update({
        holdUntil: null,
        payment: { id: '1', method: 'card', status: 'in_process', attempt: 1 },
      });

    await expect(cancelReservation(db, KEY_A, minutes(1))).rejects.toMatchObject({
      code: 'payment_in_progress',
    });
  });

  it('é idempotente: cancelar de novo não libera outra unidade', async () => {
    await seedGift(db, 'tacas', { quantityTotal: 2 });
    await reserveGift(db, { giftId: 'tacas', clientKey: KEY_A, donor }, NOW);
    await reserveGift(db, { giftId: 'tacas', clientKey: KEY_B, donor }, NOW);

    await cancelReservation(db, KEY_A, minutes(1));
    await cancelReservation(db, KEY_A, minutes(2));

    expect(await gift('tacas')).toMatchObject({ quantityReserved: 1 });
  });

  it('dá "não encontrada" para chave desconhecida', async () => {
    await expect(cancelReservation(db, KEY_A, NOW)).rejects.toMatchObject({
      code: 'reservation_not_found',
    });
  });
});

it('grava as datas como Timestamp do Firestore', async () => {
  await seedGift(db, 'tacas');
  await reserveGift(db, { giftId: 'tacas', clientKey: KEY_A, donor }, NOW);

  const data = (await db.collection('reservations').doc(reservationIdFor(KEY_A)).get()).data();
  expect(data?.['expiresAt']).toBeInstanceOf(Timestamp);
});
