import { requiredSecret } from './secrets';

describe('requiredSecret', () => {
  it('tira espaços e quebras de linha das pontas (comum ao colar no Secret Manager)', () => {
    expect(requiredSecret('MERCADO_PAGO_ACCESS_TOKEN', '  TEST-123-abc\n')).toBe('TEST-123-abc');
  });

  it.each(['', '   ', '\n\t'])(
    'recusa valor vazio (%j) com erro claro que cita só o nome',
    (raw) => {
      expect(() => requiredSecret('MERCADO_PAGO_WEBHOOK_SECRET', raw)).toThrow(
        'Segredo MERCADO_PAGO_WEBHOOK_SECRET vazio: grave com `firebase functions:secrets:set MERCADO_PAGO_WEBHOOK_SECRET`.',
      );
    },
  );

  it('o erro tem nome próprio, que aparece nos logs que só registram error.name', () => {
    expect(() => requiredSecret('MERCADO_PAGO_PUBLIC_KEY', ' ')).toThrow(
      expect.objectContaining({ name: 'MissingSecretError' }),
    );
  });
});
