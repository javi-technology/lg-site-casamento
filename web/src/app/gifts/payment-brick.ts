import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { formatPrice } from './format';
import type { PayInput } from './gift-api';

/** O que o Payment Brick entrega no envio (`callbacks.onSubmit`). */
export interface BrickSubmitData {
  selectedPaymentMethod: string;
  formData: Record<string, unknown>;
}

export interface BrickCallbacks {
  onReady(): void;
  onSubmit(data: BrickSubmitData): Promise<void>;
  onError(error: unknown): void;
}

export interface BrickController {
  unmount(): void;
}

export interface MountOptions {
  publicKey: string;
  amountCents: number;
  email: string;
  callbacks: BrickCallbacks;
}

/**
 * Configuração do Payment Brick: só cartão de crédito e Pix, à vista, com o e-mail do passo 1 e
 * o botão do próprio Brick como único botão de pagar ("Pagar R$ 120,00").
 */
export function brickSettings(options: Omit<MountOptions, 'publicKey'>) {
  return {
    initialization: { amount: options.amountCents / 100, payer: { email: options.email } },
    customization: {
      paymentMethods: { creditCard: 'all', bankTransfer: ['pix'], maxInstallments: 1 },
      visual: {
        texts: { formSubmit: `Pagar ${formatPrice(options.amountCents)}` },
        // Tema com a paleta do site. A API não tem opção de área mínima de toque para os
        // rádios; os campos ficam com cerca de 48 px pelo preenchimento vertical, e o foco
        // usa o anel #1F3A8A do site. Conferir no Brick real, em sandbox e num celular.
        style: {
          theme: 'default',
          customVariables: {
            baseColor: '#2f4a3f',
            textPrimaryColor: '#1f2430',
            textSecondaryColor: '#4b5160',
            outlinePrimaryColor: '#8c8576',
            outlineSecondaryColor: '#8c8576',
            errorColor: '#a3261f',
            successColor: '#2e6b3f',
            buttonTextColor: '#ffffff',
            fontSizeMedium: '16px',
            inputVerticalPadding: '12px',
            inputHorizontalPadding: '12px',
            inputBorderWidth: '1px',
            inputFocusedBorderWidth: '2px',
            inputFocusedBoxShadow: '0 0 0 3px #1f3a8a',
            inputErrorFocusedBoxShadow: '0 0 0 3px #a3261f',
            borderRadiusMedium: '4px',
          },
        },
      },
    },
    callbacks: options.callbacks,
  };
}

function str(value: unknown): string | undefined {
  if (typeof value === 'string' && value) return value;
  if (typeof value === 'number') return String(value);
  return undefined;
}

/**
 * Converte o envio do Brick no pedido à API. Só vão o token do cartão (criado pelo Mercado Pago
 * no navegador), a bandeira, o emissor e o pagador; valor e parcelas são decididos no servidor.
 */
export function toPayInput(clientKey: string, data: BrickSubmitData): PayInput {
  const form = data.formData;
  const payer = (form['payer'] ?? {}) as Record<string, unknown>;
  const identification = payer['identification'] as Record<string, unknown> | undefined;
  const email = str(payer['email']);
  const docType = str(identification?.['type']);
  const docNumber = str(identification?.['number'])?.replace(/\D/g, '');
  const payerInput = {
    ...(email ? { email } : {}),
    ...(docType && docNumber ? { identification: { type: docType, number: docNumber } } : {}),
  };
  const isPix =
    data.selectedPaymentMethod === 'bank_transfer' || form['payment_method_id'] === 'pix';
  if (isPix) return { clientKey, method: 'pix', payer: payerInput };
  const issuerId = str(form['issuer_id']);
  return {
    clientKey,
    method: 'card',
    card: {
      token: str(form['token']) ?? '',
      paymentMethodId: str(form['payment_method_id']) ?? '',
      ...(issuerId ? { issuerId } : {}),
    },
    payer: payerInput,
  };
}

/** Monta o formulário de pagamento do Mercado Pago num elemento da página. */
@Injectable({ providedIn: 'root', useFactory: () => new MercadoPagoPaymentBrick() })
export abstract class PaymentBrick {
  abstract mount(containerId: string, options: MountOptions): Promise<BrickController>;
}

const SDK_URL = 'https://sdk.mercadopago.com/js/v2';

interface MercadoPagoSdk {
  bricks(): {
    create(
      kind: 'payment',
      containerId: string,
      settings: ReturnType<typeof brickSettings>,
    ): Promise<BrickController>;
  };
}

type MercadoPagoConstructor = new (
  publicKey: string,
  options: { locale: string },
) => MercadoPagoSdk;

/** Implementação real: SDK oficial (`sdk.mercadopago.com/js/v2`), carregado só nesta página. */
export class MercadoPagoPaymentBrick extends PaymentBrick {
  private readonly document = inject(DOCUMENT);
  private sdk: Promise<MercadoPagoConstructor> | null = null;

  async mount(containerId: string, options: MountOptions): Promise<BrickController> {
    const MercadoPago = await this.loadSdk();
    const mp = new MercadoPago(options.publicKey, { locale: 'pt-BR' });
    return mp.bricks().create('payment', containerId, brickSettings(options));
  }

  private loadSdk(): Promise<MercadoPagoConstructor> {
    const win = this.document.defaultView as
      (Window & { MercadoPago?: MercadoPagoConstructor }) | null;
    if (win?.MercadoPago) return Promise.resolve(win.MercadoPago);
    this.sdk ??= new Promise<MercadoPagoConstructor>((resolve, reject) => {
      const script = this.document.createElement('script');
      script.src = SDK_URL;
      script.async = true;
      script.onload = () => {
        if (win?.MercadoPago) resolve(win.MercadoPago);
        else reject(new Error('SDK do Mercado Pago não carregou'));
      };
      script.onerror = () => {
        this.sdk = null;
        script.remove();
        reject(new Error('SDK do Mercado Pago não carregou'));
      };
      this.document.head.appendChild(script);
    });
    return this.sdk;
  }
}
