import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { defineBoolean, defineSecret, defineString } from 'firebase-functions/params';
import { setGlobalOptions } from 'firebase-functions/v2';
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { handleHealth } from './health';
import { createApiHandler } from './http/api';
import { createRateLimiter } from './http/rate-limit';
import { createWebhookHandler } from './http/webhook';
import { createMercadoPagoClient, type MercadoPagoClient } from './mercadopago/client';
import { expireReservations } from './reservations/store';

setGlobalOptions({ region: 'us-central1' });

// Credenciais do Mercado Pago no Secret Manager. Nenhuma fica no repositório.
const accessToken = defineSecret('MERCADO_PAGO_ACCESS_TOKEN');
const publicKey = defineSecret('MERCADO_PAGO_PUBLIC_KEY');
const webhookSecret = defineSecret('MERCADO_PAGO_WEBHOOK_SECRET');
// URL pública da função mercadoPagoWebhook, enviada em cada pagamento (vazia: usa a do painel).
const webhookUrl = defineString('MERCADO_PAGO_WEBHOOK_URL', { default: '' });
// Campos "Seu nome" e "Mensagem para os noivos" na página Presentear.
const donorNameEnabled = defineBoolean('DONOR_NAME_ENABLED', { default: true });
const donorMessageEnabled = defineBoolean('DONOR_MESSAGE_ENABLED', { default: true });

const db = getFirestore(initializeApp());

let client: { token: string; mp: MercadoPagoClient } | null = null;
function mercadoPago(): MercadoPagoClient {
  const token = accessToken.value();
  if (client?.token !== token)
    client = { token, mp: createMercadoPagoClient({ accessToken: token }) };
  return client.mp;
}

const rateLimiter = createRateLimiter({ limit: 20, windowMs: 10 * 60_000 });

export const health = onRequest(handleHealth);

/** API do site (`/api/**` no Hosting): lista, reserva, estado, cancelamento e pagamento. */
export const api = onRequest({ secrets: [accessToken, publicKey], maxInstances: 10 }, (req, res) =>
  createApiHandler({
    db,
    mercadoPago,
    logger,
    publicKey: () => publicKey.value(),
    notificationUrl: () => webhookUrl.value() || undefined,
    now: () => new Date(),
    rateLimiter,
    donorFields: { name: donorNameEnabled.value(), message: donorMessageEnabled.value() },
  })(req, res),
);

/** Notificações de pagamento do Mercado Pago (URL configurada no painel e em cada pagamento). */
export const mercadoPagoWebhook = onRequest(
  { secrets: [accessToken, webhookSecret], maxInstances: 10 },
  createWebhookHandler({
    db,
    mercadoPago,
    logger,
    secret: () => webhookSecret.value(),
    now: () => new Date(),
  }),
);

/** Libera a cada minuto as unidades de reservas vencidas. */
export const expireGiftReservations = onSchedule(
  { schedule: 'every 1 minutes', timeZone: 'America/Sao_Paulo' },
  async () => {
    const released = await expireReservations(db, new Date());
    if (released > 0) logger.info('reservas vencidas liberadas', { released });
  },
);
