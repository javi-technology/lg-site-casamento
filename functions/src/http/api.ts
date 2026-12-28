import type { Request } from 'firebase-functions/v2/https';
import type { Response } from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import type { MercadoPagoClient } from '../mercadopago/client';
import {
  PIX_EXPIRATION_MINUTES,
  RESERVATION_MINUTES,
  ReservationError,
  type ReservationErrorCode,
} from '../reservations/model';
import {
  cancelWithPayment,
  refreshReservation,
  startPayment,
  type Logger,
  type PaymentDeps,
  type PaymentInput,
} from '../reservations/payments';
import { listGifts, reserveGift } from '../reservations/store';
import { clientIp } from './client-ip';
import { routePath } from './path';
import type { RateLimiter } from './rate-limit';

export interface DonorFieldsConfig {
  /** Pede "Seu nome" (obrigatório quando ligado). */
  name: boolean;
  /** Pede "Mensagem para os noivos" (opcional, até 200 caracteres). */
  message: boolean;
}

export interface ApiDeps {
  db: Firestore;
  mercadoPago: () => MercadoPagoClient;
  logger: Logger;
  publicKey: () => string;
  notificationUrl: () => string | undefined;
  now: () => Date;
  rateLimiter: RateLimiter;
  donorFields: DonorFieldsConfig;
  /**
   * Lista de presentes liberada (issue #20): flag `config/site.giftsEnabled` ligada e catálogo
   * `gifts` não vazio. Desligada, as rotas de presentes respondem o mesmo 404 de rota desconhecida.
   */
  giftsEnabled: () => Promise<boolean>;
}

const clientKey = z.uuid({ version: 'v4' });
const giftId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

const reserveSchema = z.object({
  giftId,
  clientKey,
  name: z.string().trim().max(80).optional(),
  message: z.string().trim().max(200).optional(),
  email: z.email().trim().max(254),
});

const keySchema = z.object({ clientKey });

const payerSchema = z
  .object({
    email: z.email().max(254).optional(),
    identification: z
      .object({ type: z.enum(['CPF', 'CNPJ']), number: z.string().regex(/^\d{11,14}$/) })
      .optional(),
  })
  .optional();

const paymentSchema = z.discriminatedUnion('method', [
  z.object({ clientKey, method: z.literal('pix'), payer: payerSchema }),
  z.object({
    clientKey,
    method: z.literal('card'),
    card: z.object({
      token: z.string().regex(/^[A-Za-z0-9]{16,64}$/),
      paymentMethodId: z.string().regex(/^[a-z_]{2,32}$/),
      issuerId: z
        .string()
        .regex(/^\d{1,12}$/)
        .optional(),
    }),
    payer: payerSchema,
  }),
]);

const STATUS_BY_ERROR: Record<ReservationErrorCode, number> = {
  gift_not_found: 404,
  reservation_not_found: 404,
  sold_out: 409,
  reserved_by_other: 409,
  key_conflict: 409,
  payment_in_progress: 409,
  reservation_closed: 409,
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new HttpError(400, 'invalid_request');
  return result.data;
}

/** Sem `undefined` em propriedades opcionais (exactOptionalPropertyTypes). */
function compact<T extends object>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

type Route = (req: Request, deps: ApiDeps) => Promise<{ status: number; body: unknown }>;

/**
 * Estado público da flag para o site (issue #20). Fica fora do bloqueio e não lê segredo. A CDN do
 * Hosting guarda a resposta por até 60 s, para o convite não esperar a função a cada visita.
 */
const SITE_PATH = '/site';
const SITE_CACHE_CONTROL = 'public, max-age=0, s-maxage=60';

const routes: Record<string, Partial<Record<'GET' | 'POST', Route>>> = {
  [SITE_PATH]: {
    GET: async (_req, deps) => ({
      status: 200,
      body: { giftsEnabled: await deps.giftsEnabled() },
    }),
  },
  '/presentes': {
    GET: async (_req, deps) => ({ status: 200, body: { gifts: await listGifts(deps.db) } }),
  },
  '/config': {
    GET: (_req, deps) =>
      Promise.resolve({
        status: 200,
        body: {
          publicKey: deps.publicKey(),
          donorFields: deps.donorFields,
          durations: {
            reservationMinutes: RESERVATION_MINUTES,
            pixMinutes: PIX_EXPIRATION_MINUTES,
          },
        },
      }),
  },
  '/reservas': {
    POST: async (req, deps) => {
      limit(req, deps, 'reservas');
      const input = parse(reserveSchema, req.body);
      const name = deps.donorFields.name ? (input.name ?? '') : '';
      if (deps.donorFields.name && !name) throw new HttpError(400, 'invalid_request');
      const view = await reserveGift(
        deps.db,
        {
          giftId: input.giftId,
          clientKey: input.clientKey,
          donor: {
            name,
            message: deps.donorFields.message ? (input.message ?? '') : '',
            email: input.email,
          },
        },
        deps.now(),
      );
      return { status: 201, body: view };
    },
  },
  '/reservas/status': {
    POST: async (req, deps) => {
      limit(req, deps, 'status');
      const { clientKey: key } = parse(keySchema, req.body);
      const view = await refreshReservation(paymentDeps(deps), key, deps.now());
      if (!view) throw new ReservationError('reservation_not_found');
      return { status: 200, body: view };
    },
  },
  '/reservas/cancelar': {
    POST: async (req, deps) => {
      limit(req, deps, 'cancelar');
      const { clientKey: key } = parse(keySchema, req.body);
      return { status: 200, body: await cancelWithPayment(paymentDeps(deps), key, deps.now()) };
    },
  },
  '/pagamentos': {
    POST: async (req, deps) => {
      limit(req, deps, 'pagamentos');
      const input = compact(parse(paymentSchema, req.body)) as PaymentInput;
      return { status: 200, body: await startPayment(paymentDeps(deps), input, deps.now()) };
    },
  },
};

function limit(req: Request, deps: ApiDeps, route: string): void {
  if (!deps.rateLimiter.allow(route, clientIp(req), deps.now().getTime())) {
    throw new HttpError(429, 'rate_limited');
  }
}

function paymentDeps(deps: ApiDeps): PaymentDeps {
  const notificationUrl = deps.notificationUrl();
  return {
    db: deps.db,
    mp: deps.mercadoPago(),
    logger: deps.logger,
    ...(notificationUrl ? { notificationUrl } : {}),
  };
}

/**
 * API pública do site, atrás do rewrite `/api/**` do Hosting. Rotas: estado da flag dos presentes,
 * lista de presentes, public key, reserva, estado, cancelamento e pagamento. Com a flag desligada
 * (issue #20), só `/site` responde; o webhook do Mercado Pago fica fora daqui e não é bloqueado. A chave da reserva vai sempre no corpo (POST),
 * nunca na URL, para não parar em logs de acesso.
 */
export function createApiHandler(deps: ApiDeps) {
  return async (req: Request, res: Response): Promise<void> => {
    res.set('Cache-Control', 'no-store');
    const path = routePath(req.path);
    const route = routes[path];
    try {
      if (!route) throw new HttpError(404, 'not_found');
      // Desligada, nenhuma rota de presentes existe para o público: mesmo 404 de rota desconhecida.
      if (path !== SITE_PATH && !(await deps.giftsEnabled())) {
        throw new HttpError(404, 'not_found');
      }
      const handler = route[req.method as 'GET' | 'POST'];
      if (!handler) throw new HttpError(405, 'method_not_allowed');
      const result = await handler(req, deps);
      if (path === SITE_PATH) res.set('Cache-Control', SITE_CACHE_CONTROL);
      res.status(result.status).json(result.body);
    } catch (error) {
      if (error instanceof HttpError) {
        res.status(error.status).json({ error: error.code });
      } else if (error instanceof ReservationError) {
        res.status(STATUS_BY_ERROR[error.code]).json({ error: error.code });
      } else {
        deps.logger.error('erro na API', {
          path,
          error: error instanceof Error ? error.name : 'unknown',
        });
        res.status(500).json({ error: 'internal' });
      }
    }
  };
}
