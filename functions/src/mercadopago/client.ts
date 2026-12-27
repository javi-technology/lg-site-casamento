/**
 * Cliente mínimo da API de pagamentos do Mercado Pago. Só o que o site usa: criar, consultar,
 * procurar por referência, cancelar e estornar. As respostas são reduzidas a `MpPayment`, que
 * não carrega nenhum dado do pagador (e-mail, CPF, cartão).
 */

const BASE_URL = 'https://api.mercadopago.com';
export const TIMEOUT_MS = 15_000;

export type MpPaymentStatus =
  | 'pending'
  | 'approved'
  | 'authorized'
  | 'in_process'
  | 'in_mediation'
  | 'rejected'
  | 'cancelled'
  | 'refunded'
  | 'charged_back';

export interface MpPayment {
  id: string;
  status: MpPaymentStatus;
  statusDetail: string | null;
  externalReference: string | null;
  amountCents: number;
  paymentMethodId: string | null;
  dateOfExpiration: string | null;
  pix: { qrCode: string; qrCodeBase64: string } | null;
}

export interface MpRefund {
  id: string;
  status: string;
}

export interface MercadoPagoClient {
  createPayment(body: Record<string, unknown>, idempotencyKey: string): Promise<MpPayment>;
  getPayment(id: string): Promise<MpPayment>;
  searchByExternalReference(externalReference: string): Promise<MpPayment[]>;
  cancelPayment(id: string): Promise<MpPayment>;
  refundPayment(id: string, idempotencyKey: string): Promise<MpRefund>;
}

/** O Mercado Pago respondeu 4xx: a requisição foi recusada e repetir igual não adianta. */
export class MercadoPagoRequestError extends Error {
  constructor(readonly status: number) {
    super(`Mercado Pago recusou a requisição (HTTP ${String(status)})`);
    this.name = 'MercadoPagoRequestError';
  }
}

/** Rede, timeout ou 5xx: não se sabe se a operação aconteceu. */
export class MercadoPagoUnavailableError extends Error {
  constructor(readonly status: number | null) {
    super(
      status === null
        ? 'Mercado Pago indisponível (falha de rede)'
        : `Mercado Pago indisponível (HTTP ${String(status)})`,
    );
    this.name = 'MercadoPagoUnavailableError';
  }
}

export interface MercadoPagoClientOptions {
  accessToken: string;
  fetchFn?: typeof fetch;
}

type Json = Record<string, unknown>;

function str(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return null;
}

function toPayment(raw: Json): MpPayment {
  const poi = raw['point_of_interaction'] as Json | undefined;
  const td = poi?.['transaction_data'] as Json | undefined;
  const qrCode = str(td?.['qr_code']);
  const qrCodeBase64 = str(td?.['qr_code_base64']);
  const amount = typeof raw['transaction_amount'] === 'number' ? raw['transaction_amount'] : 0;
  return {
    id: str(raw['id']) ?? '',
    status: (str(raw['status']) ?? 'pending') as MpPaymentStatus,
    statusDetail: str(raw['status_detail']),
    externalReference: str(raw['external_reference']),
    amountCents: Math.round(amount * 100),
    paymentMethodId: str(raw['payment_method_id']),
    dateOfExpiration: str(raw['date_of_expiration']),
    pix: qrCode && qrCodeBase64 ? { qrCode, qrCodeBase64 } : null,
  };
}

function assertPaymentId(id: string): void {
  if (!/^\d{1,30}$/.test(id)) throw new MercadoPagoRequestError(400);
}

export function createMercadoPagoClient(options: MercadoPagoClientOptions): MercadoPagoClient {
  const fetchFn = options.fetchFn ?? fetch;

  async function request(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
  ): Promise<Json> {
    let response: Response;
    try {
      response = await fetchFn(`${BASE_URL}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${options.accessToken}`,
          'content-type': 'application/json',
          ...extraHeaders,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new MercadoPagoUnavailableError(null);
    }
    if (response.status >= 500) throw new MercadoPagoUnavailableError(response.status);
    if (response.status >= 400) throw new MercadoPagoRequestError(response.status);
    try {
      return (await response.json()) as Json;
    } catch {
      throw new MercadoPagoUnavailableError(response.status);
    }
  }

  return {
    async createPayment(body, idempotencyKey) {
      const raw = await request('POST', '/v1/payments', body, {
        'x-idempotency-key': idempotencyKey,
      });
      return toPayment(raw);
    },
    async getPayment(id) {
      assertPaymentId(id);
      return toPayment(await request('GET', `/v1/payments/${id}`));
    },
    async searchByExternalReference(externalReference) {
      const query = new URLSearchParams({
        external_reference: externalReference,
        sort: 'date_created',
        criteria: 'desc',
      });
      const raw = await request('GET', `/v1/payments/search?${query.toString()}`);
      const results = Array.isArray(raw['results']) ? (raw['results'] as Json[]) : [];
      return results.map(toPayment);
    },
    async cancelPayment(id) {
      assertPaymentId(id);
      return toPayment(await request('PUT', `/v1/payments/${id}`, { status: 'cancelled' }));
    },
    async refundPayment(id, idempotencyKey) {
      assertPaymentId(id);
      const raw = await request(
        'POST',
        `/v1/payments/${id}/refunds`,
        {},
        { 'x-idempotency-key': idempotencyKey, 'x-render-in-process-refunds': 'true' },
      );
      return { id: str(raw['id']) ?? '', status: str(raw['status']) ?? 'unknown' };
    },
  };
}
