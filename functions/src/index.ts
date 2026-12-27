import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { setGlobalOptions } from 'firebase-functions/v2';
import { defineBoolean, defineSecret, defineString } from 'firebase-functions/params';
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { requiredSecret } from './config/secrets';
import { handleHealth } from './health';
import { createApiHandler } from './http/api';
import { API_RATE_LIMITS, createRateLimiter } from './http/rate-limit';
import { createWebhookHandler } from './http/webhook';
import { createMercadoPagoClient, type MercadoPagoClient } from './mercadopago/client';
import { expireReservations } from './reservations/store';
import { FirestoreRateLimiter, FirestoreRsvpRepository } from './rsvp/firestore-store';
import { randomToken } from './rsvp/hash';
import { handleRsvp, type SafeLog } from './rsvp/http';
import { resolveIpHashKey } from './rsvp/ip-key';
import { purgeRsvpData } from './rsvp/purge';
import { PURGE_SCHEDULE } from './rsvp/schedule';

setGlobalOptions({ region: 'us-central1' });

/** Limite de envios por IP: 20 por hora (famílias costumam dividir a mesma rede). */
const RATE_LIMIT = { max: 20, windowMs: 60 * 60 * 1000 };

/** Chave do HMAC do IP no Secret Manager (crie antes do deploy; ver README). */
const IP_HMAC_KEY = defineSecret('RSVP_IP_HMAC_KEY');

// Credenciais do Mercado Pago no Secret Manager. Nenhuma fica no repositório.
const accessToken = defineSecret('MERCADO_PAGO_ACCESS_TOKEN');
const publicKey = defineSecret('MERCADO_PAGO_PUBLIC_KEY');
const webhookSecret = defineSecret('MERCADO_PAGO_WEBHOOK_SECRET');
// URL pública da função mercadoPagoWebhook, enviada em cada pagamento (vazia: usa a do painel).
const webhookUrl = defineString('MERCADO_PAGO_WEBHOOK_URL', { default: '' });
// Campos "Seu nome" e "Mensagem para os noivos" na página Presentear.
const donorNameEnabled = defineBoolean('DONOR_NAME_ENABLED', { default: true });
const donorMessageEnabled = defineBoolean('DONOR_MESSAGE_ENABLED', { default: true });

function ipKey(): string {
  return resolveIpHashKey(IP_HMAC_KEY.value(), process.env);
}

function db(): Firestore {
  if (getApps().length === 0) {
    initializeApp();
  }
  return getFirestore();
}

const safeLog: SafeLog = {
  info: (event, fields) => {
    logger.info(event, fields);
  },
  error: (event, fields) => {
    logger.error(event, fields);
  },
};

let client: { token: string; mp: MercadoPagoClient } | null = null;
function mercadoPago(): MercadoPagoClient {
  const token = requiredSecret('MERCADO_PAGO_ACCESS_TOKEN', accessToken.value());
  if (client?.token !== token)
    client = { token, mp: createMercadoPagoClient({ accessToken: token }) };
  return client.mp;
}

const rateLimiter = createRateLimiter(API_RATE_LIMITS);

export const health = onRequest(handleHealth);

export const rsvp = onRequest({ maxInstances: 5, secrets: [IP_HMAC_KEY] }, (req, res) =>
  handleRsvp(req, res, {
    repo: new FirestoreRsvpRepository(db()),
    limiter: new FirestoreRateLimiter(db(), { ...RATE_LIMIT, key: ipKey() }),
    now: () => new Date(),
    newToken: randomToken,
    log: safeLog,
  }),
);

export const purgeRsvp = onSchedule(PURGE_SCHEDULE, async () => {
  const result = await purgeRsvpData(db(), new Date());
  logger.info('rsvp.purge', { due: result.due, deleted: result.deleted });
});

/** API do site (`/api/**` no Hosting): lista, reserva, estado, cancelamento e pagamento. */
export const api = onRequest({ secrets: [accessToken, publicKey], maxInstances: 10 }, (req, res) =>
  createApiHandler({
    db: db(),
    mercadoPago,
    logger,
    publicKey: () => requiredSecret('MERCADO_PAGO_PUBLIC_KEY', publicKey.value()),
    notificationUrl: () => webhookUrl.value() || undefined,
    now: () => new Date(),
    rateLimiter,
    donorFields: { name: donorNameEnabled.value(), message: donorMessageEnabled.value() },
  })(req, res),
);

/** Notificações de pagamento do Mercado Pago (URL configurada no painel e em cada pagamento). */
export const mercadoPagoWebhook = onRequest(
  { secrets: [accessToken, webhookSecret], maxInstances: 10 },
  (req, res) =>
    createWebhookHandler({
      db: db(),
      mercadoPago,
      logger,
      secret: () => requiredSecret('MERCADO_PAGO_WEBHOOK_SECRET', webhookSecret.value()),
      now: () => new Date(),
    })(req, res),
);

/** Libera a cada minuto as unidades de reservas vencidas. */
export const expireGiftReservations = onSchedule(
  { schedule: 'every 1 minutes', timeZone: 'America/Sao_Paulo' },
  async () => {
    const released = await expireReservations(db(), new Date());
    if (released > 0) logger.info('reservas vencidas liberadas', { released });
  },
);
