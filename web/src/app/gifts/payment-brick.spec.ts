import { TestBed } from '@angular/core/testing';
import { PaymentBrick, brickSettings, toPayInput } from './payment-brick';

describe('brickSettings', () => {
  const settings = brickSettings({
    amountCents: 12000,
    email: 'ana@example.com',
    callbacks: {
      onReady: () => undefined,
      onSubmit: () => Promise.resolve(),
      onError: () => undefined,
    },
  });

  it('abre só cartão de crédito e Pix, à vista', () => {
    expect(settings.customization.paymentMethods).toEqual({
      creditCard: 'all',
      bankTransfer: ['pix'],
      maxInstallments: 1,
    });
  });

  it('usa o valor da reserva e o e-mail do passo 1 como valor inicial', () => {
    expect(settings.initialization).toEqual({ amount: 120, payer: { email: 'ana@example.com' } });
  });

  it('ajusta o tema do Brick: cores da paleta, campos de 48 px, borda e foco visíveis', () => {
    expect(settings.customization.visual.style.customVariables).toMatchObject({
      baseColor: '#2f4a3f',
      textPrimaryColor: '#1f2430',
      textSecondaryColor: '#4b5160',
      outlinePrimaryColor: '#8c8576',
      errorColor: '#a3261f',
      inputVerticalPadding: '12px',
      inputBorderWidth: '1px',
      inputFocusedBorderWidth: '2px',
      inputFocusedBoxShadow: '0 0 0 3px #1f3a8a',
      inputErrorFocusedBoxShadow: '0 0 0 3px #a3261f',
    });
  });

  it('renomeia o botão do Brick para "Pagar R$ 120,00", o único botão de pagar', () => {
    expect(settings.customization.visual.texts.formSubmit.replace(/\u00a0/g, ' ')).toBe(
      'Pagar R$ 120,00',
    );
  });
});

describe('toPayInput', () => {
  const KEY = '0b6f8a3e-6a0c-4a8e-9a65-1f0d7e1d2c3a';

  it('cartão: token, bandeira e emissor, com o CPF do titular', () => {
    expect(
      toPayInput(KEY, {
        selectedPaymentMethod: 'credit_card',
        formData: {
          token: 'ff8080814c11e237014c1ff593b57b4d',
          issuer_id: '25',
          payment_method_id: 'visa',
          transaction_amount: 1,
          installments: 12,
          payer: {
            email: 'ana@example.com',
            identification: { type: 'CPF', number: '12345678909' },
          },
        },
      }),
    ).toEqual({
      clientKey: KEY,
      method: 'card',
      card: { token: 'ff8080814c11e237014c1ff593b57b4d', paymentMethodId: 'visa', issuerId: '25' },
      payer: { email: 'ana@example.com', identification: { type: 'CPF', number: '12345678909' } },
    });
  });

  it('não repassa valor nem parcelas vindos do navegador', () => {
    const input = toPayInput(KEY, {
      selectedPaymentMethod: 'credit_card',
      formData: {
        token: 't'.repeat(32),
        payment_method_id: 'visa',
        transaction_amount: 1,
        installments: 12,
      },
    });

    expect(JSON.stringify(input)).not.toContain('transaction_amount');
    expect(JSON.stringify(input)).not.toContain('installments');
  });

  it('Pix: só o método e o pagador', () => {
    expect(
      toPayInput(KEY, {
        selectedPaymentMethod: 'bank_transfer',
        formData: {
          payment_method_id: 'pix',
          transaction_amount: 120,
          payer: {
            email: 'ana@example.com',
            identification: { type: 'CPF', number: '123.456.789-09' },
          },
        },
      }),
    ).toEqual({
      clientKey: KEY,
      method: 'pix',
      payer: { email: 'ana@example.com', identification: { type: 'CPF', number: '12345678909' } },
    });
  });
});

describe('MercadoPagoPaymentBrick', () => {
  type Win = Window & { MercadoPago?: unknown };
  const callbacks = {
    onReady: () => undefined,
    onSubmit: () => Promise.resolve(),
    onError: () => undefined,
  };

  afterEach(() => {
    delete (window as Win).MercadoPago;
    document.head.querySelectorAll('script[src*="mercadopago"]').forEach((s) => {
      s.remove();
    });
  });

  it('cria o Payment Brick com a public key, em pt-BR, no elemento pedido', async () => {
    const create = vi.fn().mockResolvedValue({ unmount: vi.fn() });
    const ctor = vi.fn(function (this: object) {
      Object.assign(this, { bricks: () => ({ create }) });
    });
    (window as Win).MercadoPago = ctor;
    const brick = TestBed.inject(PaymentBrick);

    await brick.mount('pagamento-brick', {
      publicKey: 'TEST-pk',
      amountCents: 12000,
      email: 'ana@example.com',
      callbacks,
    });

    expect(ctor).toHaveBeenCalledWith('TEST-pk', { locale: 'pt-BR' });
    expect(create).toHaveBeenCalledWith(
      'payment',
      'pagamento-brick',
      expect.objectContaining({
        initialization: { amount: 120, payer: { email: 'ana@example.com' } },
      }),
    );
  });

  it('carrega o SDK oficial uma vez e falha se o script não carregar', async () => {
    const brick = TestBed.inject(PaymentBrick);
    const options = { publicKey: 'pk', amountCents: 1, email: 'a@b.co', callbacks };

    const mounting = brick.mount('x', options);
    const scripts = document.head.querySelectorAll(
      'script[src="https://sdk.mercadopago.com/js/v2"]',
    );
    expect(scripts).toHaveLength(1);
    scripts[0]?.dispatchEvent(new Event('error'));

    await expect(mounting).rejects.toThrow(/não carregou/);
  });
});
