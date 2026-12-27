import { Injectable, InjectionToken, inject } from '@angular/core';

/** Contratos da API do site (functions/src/http/api.ts). */

export type GiftStatus = 'available' | 'reserved' | 'sold_out';

export interface PublicGift {
  id: string;
  name: string;
  imageUrl: string;
  priceCents: number;
  quantityTotal: number;
  /** Unidades livres agora: o que resta menos o que está em pagamento. */
  quantityAvailable: number;
  status: GiftStatus;
}

export interface DonorFields {
  name: boolean;
  message: boolean;
}

export interface PaymentConfig {
  /** Public key do Mercado Pago, servida pelas Functions a partir do Secret Manager. */
  publicKey: string;
  donorFields: DonorFields;
  /** Durações definidas no servidor, para os textos da página não terem número fixo. */
  durations: { reservationMinutes: number; pixMinutes: number };
}

export type ReservationState =
  | 'active'
  | 'processing'
  | 'pix_pending'
  | 'in_process'
  | 'approved'
  | 'expired'
  | 'cancelled'
  | 'refund';

export interface ReservationView {
  state: ReservationState;
  gift: { id: string; name: string; imageUrl: string; priceCents: number };
  /** Até quando a unidade está segura (ISO); null com cartão em análise. */
  expiresAt: string | null;
  donor: { name: string; message: string; email: string };
  pix: { qrCode: string; qrCodeBase64: string; expiresAt: string } | null;
  lastResult: 'rejected' | 'pix_expired' | null;
}

export interface ReserveInput {
  giftId: string;
  clientKey: string;
  name: string;
  message: string;
  email: string;
}

interface Payer {
  email?: string;
  /** CPF do titular, pedido pelo Mercado Pago: passa direto, nunca é guardado. */
  identification?: { type: string; number: string };
}

export type PayInput =
  | { clientKey: string; method: 'pix'; payer?: Payer }
  | {
      clientKey: string;
      method: 'card';
      card: { token: string; paymentMethodId: string; issuerId?: string };
      payer?: Payer;
    };

/** Erro da API. `status` 0 e `code` "network": sem resposta do servidor. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

export const FETCH = new InjectionToken<typeof fetch>('FETCH', {
  providedIn: 'root',
  factory: () => globalThis.fetch.bind(globalThis),
});

/** Cliente da API do site (`/api/**`, servida pela função `api`). */
@Injectable({ providedIn: 'root' })
export class GiftApi {
  private readonly fetchFn = inject(FETCH);

  async listGifts(): Promise<PublicGift[]> {
    return (await this.request<{ gifts: PublicGift[] }>('GET', '/presentes')).gifts;
  }

  config(): Promise<PaymentConfig> {
    return this.request('GET', '/config');
  }

  reserve(input: ReserveInput): Promise<ReservationView> {
    return this.request('POST', '/reservas', input);
  }

  status(clientKey: string): Promise<ReservationView> {
    return this.request('POST', '/reservas/status', { clientKey });
  }

  cancel(clientKey: string): Promise<ReservationView> {
    return this.request('POST', '/reservas/cancelar', { clientKey });
  }

  pay(input: PayInput): Promise<ReservationView> {
    return this.request('POST', '/pagamentos', input);
  }

  private async request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchFn(`/api${path}`, {
        method,
        headers: body === undefined ? {} : { 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw new ApiError(0, 'network');
    }
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const code = (data as { error?: unknown } | null)?.error;
      throw new ApiError(response.status, typeof code === 'string' ? code : 'unknown');
    }
    return data as T;
  }
}
