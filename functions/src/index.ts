import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';
import { setGlobalOptions } from 'firebase-functions/v2';
import { defineBoolean, defineSecret, defineString } from 'firebase-functions/params';
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { requiredSecret } from './config/secrets';
import { createHttpApp } from './http/app';
import { API_RATE_LIMITS, createRateLimiter } from './http/rate-limit';
import { createMercadoPagoClient, type MercadoPagoClient } from './mercadopago/client';
import { expireReservations } from './reservations/store';
import { FirestoreRateLimiter, FirestoreRsvpRepository } from './rsvp/firestore-store';
import { randomToken } from './rsvp/hash';
import type { SafeLog } from './rsvp/http';
import { resolveIpHashKey } from './rsvp/ip-key';
import { purgeRsvpData } from './rsvp/purge';
import { PURGE_SCHEDULE } from './rsvp/schedule';
import { giftsAvailable } from './site/gifts-flag';

setGlobalOptions({ region: 'us-central1' });

/** Limite de envios por IP: 20 por hora (famílias costumam dividir a mesma rede). */
const RATE_LIMIT = { max: 20, windowMs: 60 * 60 * 1000 };

/** Chave do HMAC do IP no Secret Manager (crie antes do deploy; ver README). */
const IP_HMAC_KEY = defineSecret('RSVP_IP_HMAC_KEY');

// Credenciais do Mercado Pago no Secret Manager. Nenhuma fica no repositório.
const accessToken = defineSecret('MERCADO_PAGO_ACCESS_TOKEN');
const publicKey = defineSecret('MERCADO_PAGO_PUBLIC_KEY');
const webhookSecret = defineSecret('MERCADO_PAGO_WEBHOOK_SECRET');
// URL pública do webhook (/api/webhooks/mercado-pago), enviada em cada pagamento (vazia: usa a do
// painel).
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

export const purgeRsvp = onSchedule(PURGE_SCHEDULE, async () => {
  const result = await purgeRsvpData(db(), new Date());
  logger.info('rsvp.purge', { due: result.due, deleted: result.deleted });
});

/**
 * Função HTTP única (#18), atrás do rewrite `/api/**` do Hosting: health, RSVP, lista de presentes
 * e webhook do Mercado Pago (`/api/webhooks/mercado-pago`). Declara os segredos de todas as rotas;
 * cada rota só lê os seus (ver `http/app.ts`). Até 3 instâncias: o limite por IP dos presentes fica
 * na memória de cada uma.
 */
export const api = onRequest(
  {
    secrets: [IP_HMAC_KEY, accessToken, publicKey, webhookSecret],
    maxInstances: 3,
  },
  createHttpApp({
    rsvp: () => ({
      repo: new FirestoreRsvpRepository(db()),
      limiter: new FirestoreRateLimiter(db(), { ...RATE_LIMIT, key: ipKey() }),
      now: () => new Date(),
      newToken: randomToken,
      log: safeLog,
    }),
    gifts: () => ({
      db: db(),
      mercadoPago,
      logger,
      publicKey: () => requiredSecret('MERCADO_PAGO_PUBLIC_KEY', publicKey.value()),
      notificationUrl: () => webhookUrl.value() || undefined,
      now: () => new Date(),
      rateLimiter,
      donorFields: { name: donorNameEnabled.value(), message: donorMessageEnabled.value() },
      giftsEnabled: () => giftsAvailable(db()),
    }),
    webhook: () => ({
      db: db(),
      mercadoPago,
      logger,
      secret: () => requiredSecret('MERCADO_PAGO_WEBHOOK_SECRET', webhookSecret.value()),
      now: () => new Date(),
    }),
    logger,
  }),
);

/** Libera a cada minuto as unidades de reservas vencidas. */
export const expireGiftReservations = onSchedule(
  { schedule: 'every 1 minutes', timeZone: 'America/Sao_Paulo' },
  async () => {
    const released = await expireReservations(db(), new Date());
    if (released > 0) logger.info('reservas vencidas liberadas', { released });
  },
);
