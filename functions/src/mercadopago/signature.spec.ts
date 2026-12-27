import { createHmac } from 'node:crypto';
import { verifyWebhookSignature } from './signature';

const SECRET = 'segredo-de-teste';

function sign(manifest: string, secret = SECRET): string {
  return createHmac('sha256', secret).update(manifest).digest('hex');
}

describe('verifyWebhookSignature', () => {
  const ts = '1704908010';
  const requestId = 'req-123';

  it('aceita a assinatura calculada sobre id, request-id e ts', () => {
    const v1 = sign(`id:123456;request-id:${requestId};ts:${ts};`);

    expect(
      verifyWebhookSignature({
        signatureHeader: `ts=${ts},v1=${v1}`,
        requestIdHeader: requestId,
        dataId: '123456',
        secret: SECRET,
      }),
    ).toBe(true);
  });

  it('usa o data.id em minúsculas quando ele é alfanumérico', () => {
    const v1 = sign(`id:abc123;request-id:${requestId};ts:${ts};`);

    expect(
      verifyWebhookSignature({
        signatureHeader: `ts=${ts}, v1=${v1}`,
        requestIdHeader: requestId,
        dataId: 'ABC123',
        secret: SECRET,
      }),
    ).toBe(true);
  });

  it('recusa a assinatura feita com outro segredo', () => {
    const v1 = sign(`id:123456;request-id:${requestId};ts:${ts};`, 'outro-segredo');

    expect(
      verifyWebhookSignature({
        signatureHeader: `ts=${ts},v1=${v1}`,
        requestIdHeader: requestId,
        dataId: '123456',
        secret: SECRET,
      }),
    ).toBe(false);
  });

  it('recusa quando o id do pagamento foi trocado', () => {
    const v1 = sign(`id:123456;request-id:${requestId};ts:${ts};`);

    expect(
      verifyWebhookSignature({
        signatureHeader: `ts=${ts},v1=${v1}`,
        requestIdHeader: requestId,
        dataId: '999',
        secret: SECRET,
      }),
    ).toBe(false);
  });

  it.each([
    ['cabeçalho ausente', undefined],
    ['cabeçalho vazio', ''],
    ['sem ts', 'v1=abc'],
    ['sem v1', `ts=${ts}`],
    ['v1 que não é hex', `ts=${ts},v1=zz`],
  ])('recusa %s', (_caso, header) => {
    expect(
      verifyWebhookSignature({
        signatureHeader: header,
        requestIdHeader: requestId,
        dataId: '123456',
        secret: SECRET,
      }),
    ).toBe(false);
  });

  it('recusa quando o segredo não está configurado', () => {
    const v1 = sign(`id:123456;request-id:${requestId};ts:${ts};`, '');

    expect(
      verifyWebhookSignature({
        signatureHeader: `ts=${ts},v1=${v1}`,
        requestIdHeader: requestId,
        dataId: '123456',
        secret: '',
      }),
    ).toBe(false);
  });
});
