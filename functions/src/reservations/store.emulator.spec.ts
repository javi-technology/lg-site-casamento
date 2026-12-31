import { Timestamp } from 'firebase-admin/firestore';
import { photoFor } from '../catalog/photos';
import { emulatorFirestore, seedGift } from '../testing/firestore';
import * as store from './store';
import {
  ReservationError,
  cancelReservation,
  getReservation,
  listGifts,
  reservationIdFor,
  reserveGift,
} from './store';

const { db, clear, close } = emulatorFirestore('demo-store-spec');

const NOW = new Date('2026-12-27T15:00:00.000Z');
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);
const days = (n: number) => minutes(n * 24 * 60);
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
  it('devolve só nome, foto com alt e preço em centavos, na ordem do catálogo, sem cota', async () => {
    const robo = photoFor('robo-aspirador');
    await seedGift(db, 'robo-aspirador', {
      name: 'Robô aspirador',
      priceCents: 45000,
      order: 2,
      imageUrl: robo.src,
      imageAlt: robo.alt,
    });
    await seedGift(db, 'ifood', { name: 'Um pedido de iFood', priceCents: 10000, order: 1 });

    const gifts = await listGifts(db);

    expect(gifts).toEqual([
      {
        id: 'ifood',
        name: 'Um pedido de iFood',
        imageUrl: '/presentes/pedido-de-ifood.svg',
        imageAlt: 'Ilustração de uma sacola de delivery com comida quentinha',
        priceCents: 10000,
      },
      {
        id: 'robo-aspirador',
        name: 'Robô aspirador',
        imageUrl: '/presentes/robo-aspirador.svg',
        imageAlt: 'Ilustração de um robô aspirador redondo visto de cima',
        priceCents: 45000,
      },
    ]);
  });

  it('ignora campos de cota antigos e, sem imageAlt, manda alt vazio (imagem decorativa)', async () => {
    await db.collection('gifts').doc('antigo').set({
      name: 'Antigo',
      imageUrl: '/presentes/antigo.svg',
      priceCents: 10000,
      order: 1,
      quantityTotal: 1,
      quantityRemaining: 0,
      quantityReserved: 0,
    });

    expect(await listGifts(db)).toEqual([
      {
        id: 'antigo',
        name: 'Antigo',
        imageUrl: '/presentes/antigo.svg',
        imageAlt: '',
        priceCents: 10000,
      },
    ]);
  });
});

describe('reserveGift', () => {
  it('abre o pedido de pagamento sem prazo e sem mexer no presente', async () => {
    await seedGift(db, 'ifood');
    const before = await gift('ifood');

    const view = await reserveGift(db, { giftId: 'ifood', clientKey: KEY_A, donor }, NOW);

    expect(view).toEqual({
      state: 'active',
      gift: {
        id: 'ifood',
        name: 'Um pedido de iFood',
        imageUrl: '/presentes/pedido-de-ifood.svg',
        priceCents: 10000,
      },
      donor,
      pix: null,
      lastResult: null,
    });
    expect(await gift('ifood')).toEqual(before);
  });

  it('não tem a reserva de 15 minutos', () => {
    expect('RESERVATION_MINUTES' in store).toBe(false);
    expect('expireReservations' in store).toBe(false);
  });

  it('não grava prazo de reserva no documento', async () => {
    await seedGift(db, 'ifood');

    await reserveGift(db, { giftId: 'ifood', clientKey: KEY_A, donor }, NOW);

    const data = (await db.collection('reservations').doc(reservationIdFor(KEY_A)).get()).data();
    expect(data).not.toHaveProperty('expiresAt');
    expect(data).not.toHaveProperty('holdUntil');
    expect(data?.['createdAt']).toBeInstanceOf(Timestamp);
  });

  it('continua aberto dias depois, sem vencer', async () => {
    await seedGift(db, 'ifood');
    await reserveGift(db, { giftId: 'ifood', clientKey: KEY_A, donor }, NOW);

    expect((await getReservation(db, KEY_A, days(3)))?.state).toBe('active');
  });

  it('guarda nome, mensagem e e-mail numa coleção à parte, fora da reserva', async () => {
    await seedGift(db, 'ifood');

    await reserveGift(db, { giftId: 'ifood', clientKey: KEY_A, donor }, NOW);

    const id = reservationIdFor(KEY_A);
    const reservation = (await db.collection('reservations').doc(id).get()).data();
    const stored = (await db.collection('donors').doc(id).get()).data();
    expect(JSON.stringify(reservation)).not.toContain('ana@example.com');
    expect(stored).toMatchObject({ ...donor, giftId: 'ifood' });
  });

  it('não guarda a chave do cliente, só o hash dela', async () => {
    await seedGift(db, 'ifood');

    await reserveGift(db, { giftId: 'ifood', clientKey: KEY_A, donor }, NOW);

    const id = reservationIdFor(KEY_A);
    expect(id).not.toContain(KEY_A);
    const reservation = (await db.collection('reservations').doc(id).get()).data();
    expect(JSON.stringify(reservation)).not.toContain(KEY_A);
  });

  it('é idempotente pela chave do cliente e atualiza os dados de quem presenteia', async () => {
    await seedGift(db, 'ifood');

    await reserveGift(db, { giftId: 'ifood', clientKey: KEY_A, donor }, NOW);
    const again = await reserveGift(
      db,
      { giftId: 'ifood', clientKey: KEY_A, donor: { ...donor, name: 'Ana Lima' } },
      minutes(20),
    );

    expect(again.state).toBe('active');
    expect(again.donor.name).toBe('Ana Lima');
    expect((await db.collection('reservations').get()).size).toBe(1);
  });

  it('recusa a mesma chave para outro presente', async () => {
    await seedGift(db, 'ifood');
    await seedGift(db, 'robo-aspirador');
    await reserveGift(db, { giftId: 'ifood', clientKey: KEY_A, donor }, NOW);

    await expect(
      reserveGift(db, { giftId: 'robo-aspirador', clientKey: KEY_A, donor }, NOW),
    ).rejects.toMatchObject({ code: 'key_conflict' });
  });

  it('diz "presente não encontrado" para id desconhecido', async () => {
    const error = await reserveGift(db, { giftId: 'nada', clientKey: KEY_A, donor }, NOW).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(ReservationError);
    expect(error).toMatchObject({ code: 'gift_not_found' });
  });

  it('aceita o mesmo presente escolhido por várias pessoas ao mesmo tempo, sem bloqueio', async () => {
    await seedGift(db, 'ifood');
    const keys = Array.from({ length: 8 }, () => crypto.randomUUID());

    const views = await Promise.all(
      keys.map((clientKey) => reserveGift(db, { giftId: 'ifood', clientKey, donor }, NOW)),
    );

    expect(views.map((v) => v.state)).toEqual(keys.map(() => 'active'));
    expect((await db.collection('reservations').get()).size).toBe(keys.length);
  });

  it('aceita uma nova escolha do mesmo presente depois de outra já confirmada', async () => {
    await seedGift(db, 'ifood');
    await reserveGift(db, { giftId: 'ifood', clientKey: KEY_A, donor }, NOW);
    await db
      .collection('reservations')
      .doc(reservationIdFor(KEY_A))
      .update({ status: 'confirmed', confirmedPaymentId: '1' });

    const view = await reserveGift(db, { giftId: 'ifood', clientKey: KEY_B, donor }, minutes(1));

    expect(view.state).toBe('active');
  });
});

describe('getReservation', () => {
  it('devolve null para chave desconhecida', async () => {
    expect(await getReservation(db, KEY_A, NOW)).toBeNull();
  });
});

describe('cancelReservation', () => {
  it('marca o pedido como cancelado sem mexer no presente', async () => {
    await seedGift(db, 'ifood');
    const before = await gift('ifood');
    await reserveGift(db, { giftId: 'ifood', clientKey: KEY_A, donor }, NOW);

    const view = await cancelReservation(db, KEY_A, minutes(1));

    expect(view.state).toBe('cancelled');
    expect(await gift('ifood')).toEqual(before);
  });

  it('recusa cancelar com pagamento de cartão em análise', async () => {
    await seedGift(db, 'ifood');
    await reserveGift(db, { giftId: 'ifood', clientKey: KEY_A, donor }, NOW);
    await db
      .collection('reservations')
      .doc(reservationIdFor(KEY_A))
      .update({ payment: { id: '1', method: 'card', status: 'in_process', attempt: 1 } });

    await expect(cancelReservation(db, KEY_A, minutes(1))).rejects.toMatchObject({
      code: 'payment_in_progress',
    });
  });

  it('é idempotente: cancelar de novo devolve o mesmo estado', async () => {
    await seedGift(db, 'ifood');
    await reserveGift(db, { giftId: 'ifood', clientKey: KEY_A, donor }, NOW);

    await cancelReservation(db, KEY_A, minutes(1));
    const again = await cancelReservation(db, KEY_A, minutes(2));

    expect(again.state).toBe('cancelled');
  });

  it('dá "não encontrada" para chave desconhecida', async () => {
    await expect(cancelReservation(db, KEY_A, NOW)).rejects.toMatchObject({
      code: 'reservation_not_found',
    });
  });
});
