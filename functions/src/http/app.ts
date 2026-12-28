import type { Request } from 'firebase-functions/v2/https';
import type { Response } from 'express';
import { handleHealth } from '../health';
import type { Logger } from '../reservations/payments';
import { handleRsvp, type HttpDeps } from '../rsvp/http';
import { createApiHandler, type ApiDeps } from './api';
import { routePath } from './path';
import { createWebhookHandler, type WebhookDeps } from './webhook';

/** Rota do webhook do Mercado Pago dentro da api (no Hosting: `/api/webhooks/mercado-pago`). */
export const WEBHOOK_PATH = '/webhooks/mercado-pago';

export interface HttpAppDeps {
  /** Dependências do RSVP (lê RSVP_IP_HMAC_KEY). */
  rsvp: () => HttpDeps;
  /** Dependências da lista de presentes (lê as credenciais do Mercado Pago). */
  gifts: () => ApiDeps;
  /** Dependências do webhook (lê MERCADO_PAGO_WEBHOOK_SECRET e o access token). */
  webhook: () => WebhookDeps;
  logger: Pick<Logger, 'error'>;
}

/**
 * Função HTTP única `api` (#18). Cada rota mantém a própria proteção:
 *
 * - `/health`: público, não monta dependência nenhuma (nem segredo, nem Firestore);
 * - `/rsvp` e `/rsvp/session` (site): limite por IP no Firestore, com HMAC do IP;
 * - `/webhooks/mercado-pago` (Mercado Pago): sem cabeçalho do site, confere o `x-signature`;
 * - o resto (presentes, site): limite por IP na memória da instância.
 *
 * As dependências de cada rota só são montadas quando ela é chamada, então uma rota não lê o
 * segredo de outra e a falta de um segredo derruba só as rotas que precisam dele.
 */
export function createHttpApp(deps: HttpAppDeps) {
  return async (req: Request, res: Response): Promise<void> => {
    const path = routePath(req.path);
    try {
      if (path === '/health') {
        handleHealth(req, res);
      } else if (path === '/rsvp' || path === '/rsvp/session') {
        await handleRsvp(req, res, deps.rsvp());
      } else if (path === WEBHOOK_PATH) {
        await createWebhookHandler(deps.webhook())(req, res);
      } else {
        await createApiHandler(deps.gifts())(req, res);
      }
    } catch (error) {
      // A mensagem pode citar segredo ou dados da requisição; registra só o tipo e a rota.
      deps.logger.error('erro na função api', {
        path,
        error: error instanceof Error ? error.name : 'unknown',
      });
      res.set('Cache-Control', 'no-store');
      res.status(500).json({ error: 'internal' });
    }
  };
}
