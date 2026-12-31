import { deflateSync } from 'node:zlib';
import type { Page, Route } from '@playwright/test';

// Simulações para o teste de layout da lista de presentes: a API (`/api/**`) e o SDK do Mercado
// Pago são trocados por versões falsas. Nada sai para a rede e nenhuma credencial é usada.

/** Presente da lista, sem cota (#24). */
export interface Gift {
  id: string;
  name: string;
  imageUrl: string;
  priceCents: number;
}

/** Foto provisória (o mapa de fotos fica em functions/src/catalog/photos.ts). */
export const PHOTO = '/presentes/provisoria.svg';

/** Os 20 presentes da issue #24, como a API devolve, com a foto provisória. */
export const GIFTS: Gift[] = (
  [
    ['pedido-de-ifood', 'Um pedido de iFood', 10000],
    ['noivo-certo-na-briga', 'Oportunidade do noivo estar certo na briga', 12000],
    ['fundo-de-compras-por-impulso', 'Contribuição pro fundo de compras por impulso', 13500],
    ['heranca-dos-gatos', 'Uma contribuição para a herança dos gatos', 15000],
    ['mes-de-paz-no-lar', 'Um mês de paz e harmonia no lar', 16000],
    ['dose-de-mounjaro', 'Uma dose de Mounjaro do Paraguai pros noivos', 17000],
    ['pet-sitter-dos-gatos', 'Pet sitter para cuidar dos gatos na lua de mel', 18000],
    ['panela-de-pressao-eletrica', 'Panela de pressão elétrica', 19000],
    ['adesivo-de-nicotina', 'Adesivo de nicotina do noivo', 11000],
    ['castelinho-dos-gatos', 'Castelinho pros gatos', 20000],
    ['batedeira-planetaria', 'Batedeira planetária', 23000],
    ['robo-limpa-vidros', 'Robô limpa-vidros', 25000],
    ['dia-de-spa-da-noiva', 'Um dia de spa para a noiva', 26000],
    ['maquina-de-gelo', 'Máquina de gelo', 28000],
    ['noite-extra-de-lua-de-mel', 'Uma noite extra de lua de mel', 30000],
    ['adega-climatizada', 'Adega climatizada', 35000],
    ['viagem-surpresa', 'Uma viagem surpresa', 40000],
    ['robo-aspirador', 'Robô aspirador', 45000],
    ['lava-loucas', 'Máquina de lavar louça', 50000],
    ['lava-e-seca', 'Máquina lava e seca', 100000],
  ] as const
).map(([id, name, priceCents]) => ({ id, name, imageUrl: PHOTO, priceCents }));

type ViewState =
  'active' | 'processing' | 'pix_pending' | 'in_process' | 'approved' | 'cancelled' | 'refunded';

export interface View {
  state: ViewState;
  gift: { id: string; name: string; imageUrl: string; priceCents: number };
  donor: { name: string; message: string; email: string };
  pix: { qrCode: string; qrCodeBase64: string; expiresAt: string } | null;
  lastResult: 'rejected' | 'pix_expired' | null;
}

export function view(over: Partial<View> = {}): View {
  const gift = GIFTS[0] as Gift;
  return {
    state: 'active',
    gift: { id: gift.id, name: gift.name, imageUrl: gift.imageUrl, priceCents: gift.priceCents },
    donor: { name: 'Ana', message: 'Felicidades!', email: 'ana@example.com' },
    pix: null,
    lastResult: null,
    ...over,
  };
}

export function pixView(): View {
  const expiresAt = new Date(Date.now() + 31 * 60_000).toISOString();
  return view({
    state: 'pix_pending',
    pix: {
      qrCode:
        '00020126580014br.gov.bcb.pix0136123e4567-e89b-12d3-a456-4266141740005204000053039865406120.005802BR5913EXEMPLO6009SAO PAULO62070503***6304ABCD',
      qrCodeBase64: QR_PNG_BASE64,
      expiresAt,
    },
  });
}

type Reply = { status?: number; body: unknown } | (() => { status?: number; body: unknown });

export interface Scenario {
  /** Flag da lista de presentes em /api/site (#20); ligada por padrão. */
  giftsEnabled?: boolean;
  gifts?: Gift[] | 'pending' | 'error';
  donorFields?: { name: boolean; message: boolean };
  reserve?: Reply;
  status?: Reply;
  pay?: Reply;
  cancel?: Reply;
}

/** Troca a API do site por respostas fixas do cenário. */
/** Guarda neste navegador a chave de uma reserva, no formato do site (só a chave e a data). */
export async function storeReservationKey(
  page: Page,
  giftId = 'pedido-de-ifood',
  key = '0b6f8a3e-6a0c-4a8e-9a65-1f0d7e1d2c3a',
): Promise<void> {
  await page.evaluate(
    ([id, k]) => {
      localStorage.setItem(
        'lg-presentes-reservas',
        JSON.stringify({ [id as string]: { key: k, savedAt: Date.now() } }),
      );
    },
    [giftId, key],
  );
}

export async function mockApi(page: Page, scenario: Scenario = {}): Promise<void> {
  const reply = async (route: Route, value: Reply | undefined, fallback: unknown) => {
    const resolved = typeof value === 'function' ? value() : (value ?? { body: fallback });
    await route.fulfill({
      status: resolved.status ?? 200,
      contentType: 'application/json',
      body: JSON.stringify(resolved.body),
    });
  };

  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api/, '');
    switch (path) {
      case '/site':
        await reply(route, undefined, { giftsEnabled: scenario.giftsEnabled ?? true });
        return;
      case '/presentes':
        if (scenario.gifts === 'pending') return; // nunca responde: estado "carregando"
        if (scenario.gifts === 'error') {
          await route.fulfill({ status: 503, body: '{"error":"internal"}' });
          return;
        }
        await reply(route, undefined, { gifts: scenario.gifts ?? GIFTS });
        return;
      case '/config':
        await reply(route, undefined, {
          publicKey: 'TEST-public-key',
          donorFields: scenario.donorFields ?? { name: true, message: true },
          durations: { pixMinutes: 31 },
        });
        return;
      case '/reservas':
        await reply(route, scenario.reserve, view());
        return;
      case '/reservas/status':
        await reply(route, scenario.status, view());
        return;
      case '/reservas/cancelar':
        await reply(route, scenario.cancel, view({ state: 'cancelled' }));
        return;
      case '/pagamentos':
        await reply(route, scenario.pay, view({ state: 'approved' }));
        return;
      default:
        await route.fulfill({ status: 404, body: '{"error":"not_found"}' });
    }
  });
}

/**
 * SDK falso do Mercado Pago: desenha no contêiner um formulário simples com Pix e cartão e
 * o botão de pagar com o texto configurado, e chama os callbacks como o Payment Brick.
 */
export async function mockMercadoPagoSdk(page: Page, options: { fail?: boolean } = {}) {
  await page.route('https://sdk.mercadopago.com/**', async (route) => {
    if (options.fail) {
      await route.fulfill({ status: 503, body: '' });
      return;
    }
    await route.fulfill({ contentType: 'application/javascript', body: FAKE_SDK });
  });
}

const FAKE_SDK = `
window.MercadoPago = function () {
  this.bricks = function () {
    return {
      create: function (kind, id, settings) {
        var el = document.getElementById(id);
        var email = settings.initialization.payer.email;
        el.innerHTML =
          '<form data-testid="brick-falso" style="display:flex;flex-direction:column;gap:12px;padding:16px;border:1px solid #8c8576;border-radius:4px;background:#fff">' +
          '<fieldset style="border:0;padding:0;margin:0"><legend style="font-weight:600">Como você quer pagar?</legend>' +
          '<label style="display:flex;align-items:center;gap:8px;min-height:44px"><input type="radio" name="meio" value="pix" checked> Pix</label>' +
          '<label style="display:flex;align-items:center;gap:8px;min-height:44px"><input type="radio" name="meio" value="card"> Cartão de crédito</label></fieldset>' +
          '<label style="display:flex;flex-direction:column">E-mail<input value="' + email + '" style="min-height:44px;border:1px solid #8c8576;padding:0 8px"></label>' +
          '<label style="display:flex;flex-direction:column">CPF do titular<input inputmode="numeric" style="min-height:44px;border:1px solid #8c8576;padding:0 8px"></label>' +
          '<button type="submit" style="min-height:48px;background:#2f4a3f;color:#fff;border:0;border-radius:4px;font-weight:600">' +
          settings.customization.visual.texts.formSubmit + '</button></form>';
        el.querySelector('form').addEventListener('submit', function (event) {
          event.preventDefault();
          var pix = el.querySelector('input[value=pix]').checked;
          settings.callbacks.onSubmit(pix
            ? { selectedPaymentMethod: 'bank_transfer', formData: { payment_method_id: 'pix', payer: { email: email } } }
            : { selectedPaymentMethod: 'credit_card', formData: { token: 'ff8080814c11e237014c1ff593b57b4d', payment_method_id: 'visa', issuer_id: '25', installments: 1, payer: { email: email, identification: { type: 'CPF', number: '12345678909' } } } });
        });
        setTimeout(function () { settings.callbacks.onReady(); }, 30);
        return Promise.resolve({ unmount: function () { el.innerHTML = ''; } });
      },
    };
  };
};`;

/** PNG preto e branco com padrão parecido com um QR, só para os prints (não é um Pix real). */
function fakeQrPng(): string {
  const modules = 29;
  const scale = 8;
  const size = modules * scale;
  const dark = (x: number, y: number) => {
    const finder = (fx: number, fy: number) => {
      const dx = x - fx;
      const dy = y - fy;
      if (dx < 0 || dy < 0 || dx > 6 || dy > 6) return null;
      return (
        dx === 0 || dy === 0 || dx === 6 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4)
      );
    };
    const f = finder(0, 0) ?? finder(modules - 7, 0) ?? finder(0, modules - 7);
    if (f !== null) return f;
    return (x * 7 + y * 13 + x * y) % 5 < 2;
  };
  const raw = Buffer.alloc((size + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size + 1)] = 0;
    for (let x = 0; x < size; x++) {
      raw[y * (size + 1) + 1 + x] = dark(Math.floor(x / scale), Math.floor(y / scale)) ? 0 : 255;
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // profundidade
  header[9] = 0; // tons de cinza
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
}

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

export const QR_PNG_BASE64 = fakeQrPng();
