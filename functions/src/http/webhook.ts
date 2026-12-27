import type { Request } from 'firebase-functions/v2/https';
import type { Response } from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import type { MercadoPagoClient } from '../mercadopago/client';
import { verifyWebhookSignature } from '../mercadopago/signature';
import { applyPaymentUpdate, type Logger } from '../reservations/payments';

export interface WebhookDeps {
  db: Firestore;
  mercadoPago: () => MercadoPagoClient;
  logger: Logger;
  secret: () => string;
  now: () => Date;
}

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return '';
}

function header(req: Request, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Notificações do Mercado Pago. Confere a assinatura `x-signature` antes de tudo (401 e nada muda
 * se não bater), ignora o conteúdo da notificação e consulta o pagamento na API, aplicando a
 * transição de forma atômica e idempotente. Responde 500 em falha temporária para o Mercado Pago
 * reenviar.
 */
export function createWebhookHandler(deps: WebhookDeps) {
  return async (req: Request, res: Response): Promise<void> => {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'method_not_allowed' });
      return;
    }
    const query = req.query as Record<string, unknown>;
    const body = (req.body ?? {}) as { type?: unknown; data?: { id?: unknown } };
    const dataId = text(query['data.id']) || text(body.data?.id);
    const type = text(query['type']) || text(body.type) || text(query['topic']);

    const valid = verifyWebhookSignature({
      signatureHeader: header(req, 'x-signature'),
      requestIdHeader: header(req, 'x-request-id'),
      dataId,
      secret: deps.secret(),
    });
    if (!valid) {
      deps.logger.warn('webhook com assinatura inválida');
      res.status(401).json({ error: 'invalid_signature' });
      return;
    }
    if (type !== 'payment') {
      res.status(200).json({ ok: true, ignored: true });
      return;
    }
    if (!/^\d{1,30}$/.test(dataId)) {
      res.status(400).json({ error: 'invalid_request' });
      return;
    }

    try {
      const payment = await deps.mercadoPago().getPayment(dataId);
      const outcome = await applyPaymentUpdate(
        { db: deps.db, mp: deps.mercadoPago(), logger: deps.logger },
        payment,
        deps.now(),
      );
      res.status(200).json({ ok: true, outcome });
    } catch (error) {
      deps.logger.error('falha ao processar o webhook', {
        paymentId: dataId,
        error: error instanceof Error ? error.name : 'unknown',
      });
      res.status(500).json({ error: 'internal' });
    }
  };
}
