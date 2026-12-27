import { createHmac, timingSafeEqual } from 'node:crypto';

export interface WebhookSignatureInput {
  /** Cabeçalho `x-signature`, no formato `ts=<segundos>,v1=<hmac hex>`. */
  signatureHeader: string | undefined;
  /** Cabeçalho `x-request-id`. */
  requestIdHeader: string | undefined;
  /** Parâmetro `data.id` da URL da notificação. */
  dataId: string;
  secret: string;
}

/**
 * Confere a assinatura das notificações do Mercado Pago: HMAC-SHA256 com o segredo do webhook
 * sobre o manifesto `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`. O `data.id` alfanumérico
 * entra em minúsculas. A comparação é em tempo constante.
 */
export function verifyWebhookSignature(input: WebhookSignatureInput): boolean {
  const { signatureHeader, requestIdHeader, dataId, secret } = input;
  if (!secret || !signatureHeader) return false;

  const parts = new Map<string, string>();
  for (const part of signatureHeader.split(',')) {
    const [key, value] = part.split('=', 2);
    if (key && value) parts.set(key.trim(), value.trim());
  }
  const ts = parts.get('ts');
  const v1 = parts.get('v1');
  if (!ts || !v1 || !/^[0-9a-f]+$/i.test(v1)) return false;

  let manifest = `id:${dataId.toLowerCase()};`;
  if (requestIdHeader) manifest += `request-id:${requestIdHeader};`;
  manifest += `ts:${ts};`;

  const expected = createHmac('sha256', secret).update(manifest).digest();
  const received = Buffer.from(v1, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}
