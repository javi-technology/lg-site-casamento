import {
  MercadoPagoRequestError,
  MercadoPagoUnavailableError,
  type MercadoPagoClient,
  type MpPayment,
  type MpPaymentStatus,
  type MpRefund,
} from '../mercadopago/client';

type Outcome =
  { status: MpPaymentStatus; statusDetail?: string } | { error: 'request' | 'unavailable' };

/**
 * Mercado Pago em memória para os testes: guarda os pedidos, respeita a chave de idempotência
 * e deixa o teste decidir o resultado de cada criação.
 */
export class FakeMercadoPago implements MercadoPagoClient {
  readonly payments = new Map<string, MpPayment>();
  readonly createCalls: { body: Record<string, unknown>; idempotencyKey: string }[] = [];
  readonly refundCalls: { id: string; idempotencyKey: string }[] = [];
  readonly cancelCalls: string[] = [];
  private readonly byKey = new Map<string, string>();
  private readonly refundsByKey = new Map<string, MpRefund>();
  private nextId = 9_000_000_001;
  private outcomes: Outcome[] = [];
  refundFailures = 0;

  /** Próximos resultados de `createPayment`, em ordem. Sem resultado: pix pendente / cartão aprovado. */
  willCreate(...outcomes: Outcome[]): void {
    this.outcomes.push(...outcomes);
  }

  /** Muda o status de um pagamento, como se o comprador tivesse pago ou o banco recusado. */
  setStatus(id: string, status: MpPaymentStatus): MpPayment {
    const payment = this.payments.get(id);
    if (!payment) throw new Error(`pagamento ${id} não existe no fake`);
    const updated = { ...payment, status };
    this.payments.set(id, updated);
    return updated;
  }

  createPayment(body: Record<string, unknown>, idempotencyKey: string): Promise<MpPayment> {
    this.createCalls.push({ body, idempotencyKey });
    const known = this.byKey.get(idempotencyKey);
    if (known) return Promise.resolve(this.payments.get(known) as MpPayment);

    const outcome = this.outcomes.shift();
    if (outcome && 'error' in outcome) {
      return Promise.reject(
        outcome.error === 'request'
          ? new MercadoPagoRequestError(400)
          : new MercadoPagoUnavailableError(null),
      );
    }
    const isPix = body['payment_method_id'] === 'pix';
    const id = String(this.nextId++);
    const payment: MpPayment = {
      id,
      status: outcome?.status ?? (isPix ? 'pending' : 'approved'),
      statusDetail: outcome && 'statusDetail' in outcome ? (outcome.statusDetail ?? null) : null,
      externalReference:
        typeof body['external_reference'] === 'string' ? body['external_reference'] : null,
      amountCents: Math.round(Number(body['transaction_amount']) * 100),
      paymentMethodId:
        typeof body['payment_method_id'] === 'string' ? body['payment_method_id'] : null,
      dateOfExpiration:
        typeof body['date_of_expiration'] === 'string' ? body['date_of_expiration'] : null,
      pix: isPix ? { qrCode: `00020126pix${id}`, qrCodeBase64: 'iVBORw0KGgo=' } : null,
    };
    this.payments.set(id, payment);
    this.byKey.set(idempotencyKey, id);
    return Promise.resolve(payment);
  }

  getPayment(id: string): Promise<MpPayment> {
    const payment = this.payments.get(id);
    return payment ? Promise.resolve(payment) : Promise.reject(new MercadoPagoRequestError(404));
  }

  searchByExternalReference(externalReference: string): Promise<MpPayment[]> {
    return Promise.resolve(
      [...this.payments.values()]
        .filter((p) => p.externalReference === externalReference)
        .reverse(),
    );
  }

  cancelPayment(id: string): Promise<MpPayment> {
    this.cancelCalls.push(id);
    const payment = this.payments.get(id);
    if (!payment) return Promise.reject(new MercadoPagoRequestError(404));
    if (payment.status !== 'pending') return Promise.reject(new MercadoPagoRequestError(400));
    return Promise.resolve(this.setStatus(id, 'cancelled'));
  }

  refundPayment(id: string, idempotencyKey: string): Promise<MpRefund> {
    this.refundCalls.push({ id, idempotencyKey });
    if (this.refundFailures > 0) {
      this.refundFailures -= 1;
      return Promise.reject(new MercadoPagoUnavailableError(503));
    }
    const known = this.refundsByKey.get(idempotencyKey);
    if (known) return Promise.resolve(known);
    const refund = { id: `r${id}`, status: 'approved' };
    this.refundsByKey.set(idempotencyKey, refund);
    this.setStatus(id, 'refunded');
    return Promise.resolve(refund);
  }
}

/** Logger que guarda tudo, para provar que nada pessoal é registrado. */
export function recordingLogger() {
  const lines: unknown[][] = [];
  const log = (...args: unknown[]) => {
    lines.push(args);
  };
  return { logger: { info: log, warn: log, error: log }, lines, dump: () => JSON.stringify(lines) };
}
