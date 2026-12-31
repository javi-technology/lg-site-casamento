import { Timestamp } from 'firebase-admin/firestore';
import { toView, type ReservationDoc, type ReservationStatus } from './model';

const NOW = new Date('2026-12-31T12:00:00Z');
const donor = { name: 'Ana', message: '', email: 'ana@example.com' };

function reservation(status: string): ReservationDoc {
  return {
    giftId: 'pedido-de-ifood',
    giftName: 'Um pedido de iFood',
    giftImageUrl: '/presentes/pedido-de-ifood.svg',
    amountCents: 10000,
    status: status as ReservationStatus,
    createdAt: Timestamp.fromDate(NOW),
    attempt: 1,
    payment: null,
    paymentIds: [],
    confirmedPaymentId: null,
  };
}

describe('toView', () => {
  it.each([
    ['confirmed', 'approved'],
    ['refunded', 'refunded'],
    ['cancelled', 'cancelled'],
    ['active', 'active'],
  ])('status %s vira o estado %s', (status, state) => {
    expect(toView(reservation(status), donor, NOW).state).toBe(state);
  });

  it.each(['expired', 'released', ''])(
    'status desconhecido (%s, por exemplo de pedido antigo com cota) vira cancelado, sem pagamento aberto',
    (status) => {
      const view = toView(reservation(status), donor, NOW);

      expect(view.state).toBe('cancelled');
      expect(view.pix).toBeNull();
    },
  );
});
