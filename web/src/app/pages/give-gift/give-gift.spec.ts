import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Clock } from '../../gifts/clock';
import {
  ApiError,
  GiftApi,
  type PaymentConfig,
  type PublicGift,
  type ReservationView,
} from '../../gifts/gift-api';
import {
  PaymentBrick,
  type BrickController,
  type BrickSubmitData,
  type MountOptions,
} from '../../gifts/payment-brick';
import { SITE_CONFIG } from '../../site-config.model';
import { TEST_CONFIG, deferred, gift, normalize, text, view } from '../../testing';
import { GiveGiftPage } from './give-gift';

const START = Date.parse('2026-12-27T17:20:00.000Z');
const EXPIRES = '2026-12-27T17:35:00.000Z';
const KEY_STORAGE = 'lg-presentes-reservas';
const hhmm = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

class FakeClock {
  t = START;
  private timers: { ms: number; fn: () => void; next: number; on: boolean }[] = [];
  now() {
    return this.t;
  }
  every(ms: number, fn: () => void) {
    const timer = { ms, fn, next: this.t + ms, on: true };
    this.timers.push(timer);
    return () => {
      timer.on = false;
    };
  }
  advance(ms: number) {
    const end = this.t + ms;
    for (;;) {
      const due = this.timers
        .filter((x) => x.on && x.next <= end)
        .sort((a, b) => a.next - b.next)[0];
      if (!due) break;
      this.t = due.next;
      due.next += due.ms;
      due.fn();
    }
    this.t = end;
  }
}

class FakeBrick extends PaymentBrick {
  mounts: { containerId: string; options: MountOptions }[] = [];
  unmounts = 0;
  failNext = false;
  mount(containerId: string, options: MountOptions): Promise<BrickController> {
    this.mounts.push({ containerId, options });
    if (this.failNext) {
      this.failNext = false;
      return Promise.reject(new Error('sdk'));
    }
    return Promise.resolve({
      unmount: () => {
        this.unmounts += 1;
      },
    });
  }
  get last() {
    return this.mounts.at(-1)?.options;
  }
  ready() {
    this.last?.callbacks.onReady();
  }
  submit(data: BrickSubmitData) {
    return this.last?.callbacks.onSubmit(data) ?? Promise.resolve();
  }
}

const PIX_SUBMIT: BrickSubmitData = {
  selectedPaymentMethod: 'bank_transfer',
  formData: {
    payment_method_id: 'pix',
    payer: { email: 'ana@example.com', identification: { type: 'CPF', number: '12345678909' } },
  },
};
const CARD_SUBMIT: BrickSubmitData = {
  selectedPaymentMethod: 'credit_card',
  formData: {
    token: 'ff8080814c11e237014c1ff593b57b4d',
    payment_method_id: 'visa',
    issuer_id: '25',
    installments: 1,
    payer: { email: 'ana@example.com', identification: { type: 'CPF', number: '12345678909' } },
  },
};
const PIX_VIEW = view({
  state: 'pix_pending',
  expiresAt: '2026-12-27T17:51:00.000Z',
  pix: {
    qrCode: '00020126580014br.gov.bcb.pix0136exemplo',
    qrCodeBase64: 'iVBORw0KGgo=',
    expiresAt: '2026-12-27T17:51:00.000Z',
  },
});

describe('GiveGiftPage (Presentear)', () => {
  let api: {
    listGifts: ReturnType<typeof vi.fn<() => Promise<PublicGift[]>>>;
    config: ReturnType<typeof vi.fn<() => Promise<PaymentConfig>>>;
    reserve: ReturnType<typeof vi.fn<(input: unknown) => Promise<ReservationView>>>;
    status: ReturnType<typeof vi.fn<(key: string) => Promise<ReservationView>>>;
    cancel: ReturnType<typeof vi.fn<(key: string) => Promise<ReservationView>>>;
    pay: ReturnType<typeof vi.fn<(input: unknown) => Promise<ReservationView>>>;
  };
  let brick: FakeBrick;
  let clock: FakeClock;
  let fixture: ComponentFixture<GiveGiftPage>;
  let page: HTMLElement;
  let writeText: ReturnType<typeof vi.fn>;

  async function settle() {
    for (let i = 0; i < 6; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  async function render(giftId = 'tacas') {
    TestBed.configureTestingModule({
      imports: [GiveGiftPage],
      providers: [
        provideRouter([]),
        { provide: GiftApi, useValue: api },
        { provide: PaymentBrick, useValue: brick },
        { provide: Clock, useValue: clock },
        { provide: SITE_CONFIG, useValue: TEST_CONFIG },
      ],
    });
    fixture = TestBed.createComponent(GiveGiftPage);
    fixture.componentRef.setInput('giftId', giftId);
    page = fixture.nativeElement as HTMLElement;
    await settle();
  }

  const all = (selector: string) => [...page.querySelectorAll(selector)];
  const byText = (selector: string, wanted: string) =>
    all(selector).find((el) => text(el) === wanted) as HTMLElement | undefined;
  const button = (name: string) => byText('button', name) as HTMLButtonElement | undefined;
  const link = (name: string) => byText('a', name) as HTMLAnchorElement | undefined;
  const statusTexts = () => all('[role="status"]').map((el) => text(el));
  const alertText = () => text(page.querySelector('[role="alert"]'));
  const storedKeys = () =>
    Object.fromEntries(
      Object.entries(
        JSON.parse(localStorage.getItem(KEY_STORAGE) ?? '{}') as Record<string, { key: string }>,
      ).map(([id, entry]) => [id, entry.key]),
    );

  function field(label: string): HTMLInputElement | HTMLTextAreaElement {
    const el = all('label').find((l) => text(l) === label) as HTMLLabelElement | undefined;
    const input = el ? page.querySelector(`#${el.htmlFor}`) : null;
    if (!input) throw new Error(`campo "${label}" não encontrado`);
    return input as HTMLInputElement;
  }

  async function fill(values: { name?: string; message?: string; email?: string }) {
    for (const [label, value] of [
      ['Seu nome', values.name],
      ['Mensagem para os noivos (opcional)', values.message],
      ['E-mail', values.email],
    ] as const) {
      if (value === undefined) continue;
      const input = field(label);
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    await settle();
  }

  async function continueToPayment(
    values = { name: 'Ana', message: 'Felicidades!', email: 'ana@example.com' },
  ) {
    await fill(values);
    button('Continuar para o pagamento')?.click();
    await settle();
  }

  async function atPayment() {
    await render();
    await continueToPayment();
    brick.ready();
    await settle();
  }

  async function click(el: HTMLElement | undefined) {
    if (!el) throw new Error('elemento não encontrado');
    el.click();
    await settle();
  }

  beforeEach(() => {
    localStorage.clear();
    api = {
      listGifts: vi
        .fn()
        .mockResolvedValue([gift(), gift({ id: 'xicaras', name: 'Jogo de xícaras' })]),
      config: vi.fn().mockResolvedValue({
        publicKey: 'TEST-pk',
        donorFields: { name: true, message: true },
        durations: { reservationMinutes: 15, pixMinutes: 31 },
      }),
      reserve: vi.fn().mockResolvedValue(view({ expiresAt: EXPIRES })),
      status: vi.fn().mockResolvedValue(view({ expiresAt: EXPIRES })),
      cancel: vi.fn().mockResolvedValue(view({ state: 'cancelled' })),
      pay: vi.fn().mockResolvedValue(view({ state: 'approved' })),
    };
    brick = new FakeBrick();
    clock = new FakeClock();
    writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  });

  afterEach(() => {
    fixture.destroy();
  });

  describe('passo 1: Seus dados', () => {
    it('mostra o resumo do presente, os campos e não reserva antes de continuar', async () => {
      await render();

      expect(text(page.querySelector('h1'))).toBe('Presentear');
      const summary = page.querySelector('[data-testid="resumo"]');
      expect(summary?.querySelector('img')?.getAttribute('alt')).toBe('');
      expect(text(summary)).toContain('Par de taças');
      expect(text(summary)).toContain('R$ 120,00');
      expect(text(summary)).toContain('Você está presenteando 1 unidade');
      expect(byText('h2', 'Seus dados')).toBeDefined();
      expect(field('Seu nome').required).toBe(true);
      expect(field('Mensagem para os noivos (opcional)').maxLength).toBe(200);
      expect(field('E-mail').type).toBe('email');
      expect(field('E-mail').required).toBe(true);
      expect(text(page)).toContain('Só os noivos veem seu nome e sua mensagem.');
      expect(button('Continuar para o pagamento')).toBeDefined();
      expect(api.reserve).not.toHaveBeenCalled();
      expect(brick.mounts).toHaveLength(0);
    });

    it('mostra o erro de cada campo, liga-o ao campo e põe o foco no primeiro', async () => {
      await render();

      await click(button('Continuar para o pagamento'));

      const name = field('Seu nome');
      expect(name.getAttribute('aria-invalid')).toBe('true');
      expect(
        text(page.querySelector(`#${name.getAttribute('aria-describedby')?.split(' ')[0] ?? ''}`)),
      ).toBe('Informe seu nome.');
      expect(document.activeElement).toBe(name);
      expect(text(page)).toContain('Informe seu e-mail.');
      expect(api.reserve).not.toHaveBeenCalled();
    });

    it('recusa e-mail inválido', async () => {
      await render();

      await continueToPayment({ name: 'Ana', message: '', email: 'ana@' });

      expect(text(page)).toContain('Informe um e-mail válido, como nome@exemplo.com.');
      expect(api.reserve).not.toHaveBeenCalled();
    });

    it('avisa quanto tempo a reserva dura, a partir das durações do servidor', async () => {
      await render();
      expect(text(page)).toContain('Reservamos este presente por 15 minutos (31 com Pix).');

      fixture.destroy();
      TestBed.resetTestingModule();
      api.config.mockResolvedValue({
        publicKey: 'pk',
        donorFields: { name: true, message: true },
        durations: { reservationMinutes: 20, pixMinutes: 45 },
      });
      await render();
      expect(text(page)).toContain('Reservamos este presente por 20 minutos (45 com Pix).');
    });

    it('põe "Só os noivos veem…" logo abaixo do campo de mensagem', async () => {
      await render();

      const hint = byText('p', 'Só os noivos veem seu nome e sua mensagem.');
      const message = field('Mensagem para os noivos (opcional)');
      const emailField = field('E-mail');
      expect(hint).toBeDefined();
      expect(
        message.compareDocumentPosition(hint as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        (hint as Node).compareDocumentPosition(emailField) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it('explica para que serve o e-mail, sem prometer envio', async () => {
      await render();

      const hint = page.querySelector('#email-dica');
      expect(text(hint)).toBe('O Mercado Pago usa seu e-mail para processar o pagamento.');
      expect(field('E-mail').getAttribute('aria-describedby')).toContain('email-dica');
    });

    it('com nome e mensagem desligados na configuração, pede só o e-mail', async () => {
      api.config.mockResolvedValue({
        publicKey: 'pk',
        donorFields: { name: false, message: false },
        durations: { reservationMinutes: 15, pixMinutes: 31 },
      });
      await render();

      expect(all('label').map((l) => text(l))).toEqual(['E-mail']);
      expect(text(page)).not.toContain('Só os noivos veem seu nome');
    });

    it('ao continuar, reserva com uma chave nova e só então monta o Brick', async () => {
      await render();

      await continueToPayment();

      const key = storedKeys()['tacas'];
      expect(key).toMatch(/^[0-9a-f-]{36}$/);
      expect(api.reserve).toHaveBeenCalledWith({
        giftId: 'tacas',
        clientKey: key,
        name: 'Ana',
        message: 'Felicidades!',
        email: 'ana@example.com',
      });
      expect(brick.mounts).toHaveLength(1);
      expect(brick.last).toMatchObject({
        publicKey: 'TEST-pk',
        amountCents: 12000,
        email: 'ana@example.com',
      });
    });

    it('reservado por outra pessoa: avisa sem cobrar, com "Tentar de novo" e "Escolher outro presente"', async () => {
      api.reserve.mockRejectedValueOnce(new ApiError(409, 'reserved_by_other'));
      await render();

      await continueToPayment();

      expect(text(page)).toContain(
        'Alguém está pagando por este presente agora. Nada foi cobrado. Tente de novo mais tarde.',
      );
      expect(link('Escolher outro presente')?.getAttribute('href')).toBe('/lista-de-presentes');
      await click(button('Tentar de novo'));
      expect(api.reserve).toHaveBeenCalledTimes(2);
      expect(brick.mounts).toHaveLength(1);
    });

    it('esgotado de vez: avisa sem cobrar e oferece só "Escolher outro presente"', async () => {
      api.reserve.mockRejectedValueOnce(new ApiError(409, 'sold_out'));
      await render();

      await continueToPayment();

      expect(text(page)).toContain(
        'Este presente acabou de ser escolhido por outra pessoa. Nada foi cobrado.',
      );
      expect(link('Escolher outro presente')).toBeDefined();
      expect(button('Tentar de novo')).toBeUndefined();
      expect(storedKeys()['tacas']).toBeUndefined();
    });

    it('presente já esgotado ao abrir: mostra o aviso direto', async () => {
      api.listGifts.mockResolvedValue([gift({ quantityAvailable: 0, status: 'sold_out' })]);
      await render();

      expect(text(page)).toContain('Este presente acabou de ser escolhido por outra pessoa.');
      expect(page.querySelector('form')).toBeNull();
    });
  });

  describe('passo 2: Pagamento', () => {
    it('mostra a caixa de carregamento até o Brick ficar pronto', async () => {
      await render();
      await continueToPayment();

      expect(statusTexts()).toContain('Carregando o pagamento…');
      expect(page.querySelector('#pagamento-brick')).not.toBeNull();
      expect(brick.mounts[0]?.containerId).toBe('pagamento-brick');
    });

    it('com o Brick pronto: anuncia e leva o foco ao título "Pagamento"', async () => {
      await atPayment();

      expect(statusTexts()).toContain('Formulário de pagamento carregado.');
      expect(document.activeElement).toBe(byText('h2', 'Pagamento'));
      expect(text(page)).toContain('Presente de Ana para os noivos');
      expect(text(page)).not.toContain('Para os noivos de');
      expect(text(page)).toContain('Pagamento processado pelo Mercado Pago.');
      expect(text(page)).toContain('O Mercado Pago exige o CPF. Não guardamos o CPF.');
    });

    it('não põe outro botão de pagar além do botão do Brick', async () => {
      await atPayment();

      expect(all('button').filter((b) => /pagar/i.test(text(b)))).toHaveLength(0);
    });

    it('se o Brick não carrega: alerta, "Tentar de novo" remonta e o WhatsApp aparece', async () => {
      brick.failNext = true;
      await render();
      await continueToPayment();

      expect(alertText()).toContain(
        'Não foi possível abrir o pagamento. Nada foi cobrado. Tente de novo.',
      );
      expect(page.querySelector('[role="alert"] a[href^="https://wa.me/"]')).not.toBeNull();
      await click(button('Tentar de novo'));
      expect(brick.mounts).toHaveLength(2);
    });

    it('"Alterar meus dados" volta ao passo 1 com tudo preenchido e sem perder a reserva', async () => {
      await atPayment();

      await click(button('Alterar meus dados'));

      expect(brick.unmounts).toBe(1);
      expect(field('Seu nome').value).toBe('Ana');
      expect(field('E-mail').value).toBe('ana@example.com');
      expect(api.cancel).not.toHaveBeenCalled();
      expect(text(page)).toContain('Reservado para você até');
      await fill({ name: 'Ana Lima' });
      await click(button('Continuar para o pagamento'));
      expect(api.reserve).toHaveBeenLastCalledWith(
        expect.objectContaining({ clientKey: storedKeys()['tacas'], name: 'Ana Lima' }),
      );
    });
  });

  describe('contador da reserva', () => {
    it('mostra o horário e os minutos restantes, sem anunciar a cada mudança', async () => {
      await atPayment();

      const counter = page.querySelector('[data-testid="contador"]');
      expect(text(counter)).toBe(`Reservado para você até ${hhmm(EXPIRES)} (faltam 15 min)`);
      expect(counter?.getAttribute('aria-live')).toBe('off');
      clock.advance(4 * 60_000);
      await settle();
      expect(text(counter)).toContain('(faltam 11 min)');
      expect(statusTexts().join(' ')).not.toContain('Faltam');
    });

    it('logo depois de reservar mostra 15 min, mesmo entre dois tiques do relógio', async () => {
      await render();
      clock.t += 900;
      api.reserve.mockResolvedValue(
        view({ expiresAt: new Date(clock.t + 15 * 60_000).toISOString() }),
      );

      await continueToPayment();

      expect(text(page.querySelector('[data-testid="contador"]'))).toContain('(faltam 15 min)');
    });

    it('avisa em role=status só aos 5 minutos e a 1 minuto', async () => {
      await atPayment();

      clock.advance(10 * 60_000);
      await settle();
      expect(statusTexts()).toContain('Faltam 5 minutos para a reserva acabar.');
      clock.advance(4 * 60_000);
      await settle();
      expect(statusTexts()).toContain('Falta 1 minuto para a reserva acabar.');
    });

    it('ao expirar: desmonta o Brick, avisa sem cobrança e "Tentar de novo" volta ao passo 1 com os dados', async () => {
      await atPayment();
      api.status.mockResolvedValue(view({ state: 'expired', expiresAt: null }));

      clock.advance(15 * 60_000);
      await settle();

      expect(brick.unmounts).toBe(1);
      expect(text(page)).toContain('O tempo da reserva acabou. Nada foi cobrado.');
      expect(page.querySelector('#pagamento-brick')).toBeNull();
      await click(button('Tentar de novo'));
      expect(field('Seu nome').value).toBe('Ana');
      expect(field('Mensagem para os noivos (opcional)').value).toBe('Felicidades!');
      expect(storedKeys()['tacas']).toBeUndefined();
    });
  });

  describe('envio do pagamento', () => {
    it('mostra "Processando pagamento…" e ignora um segundo envio', async () => {
      const pending = deferred<ReservationView>();
      api.pay.mockReturnValue(pending.promise);
      await atPayment();

      void brick.submit(CARD_SUBMIT);
      void brick.submit(CARD_SUBMIT);
      await settle();

      expect(statusTexts()).toContain('Processando pagamento…');
      expect(api.pay).toHaveBeenCalledTimes(1);
      pending.resolve(view({ state: 'approved' }));
      await settle();
    });

    it('manda só o token, a bandeira, o emissor e o pagador; nada de cartão no navegador', async () => {
      await atPayment();
      const key = storedKeys()['tacas'];

      await brick.submit(CARD_SUBMIT);
      await settle();

      expect(api.pay).toHaveBeenCalledWith({
        clientKey: key,
        method: 'card',
        card: {
          token: 'ff8080814c11e237014c1ff593b57b4d',
          paymentMethodId: 'visa',
          issuerId: '25',
        },
        payer: { email: 'ana@example.com', identification: { type: 'CPF', number: '12345678909' } },
      });
      expect(JSON.stringify(localStorage)).not.toContain('12345678909');
      expect(JSON.stringify(localStorage)).not.toContain('ff8080814c11e237014c1ff593b57b4d');
    });

    it('aprovado: "Presente confirmado!" com foco, agradecimento e os próximos passos', async () => {
      await atPayment();

      await brick.submit(CARD_SUBMIT);
      await settle();

      const title = byText('h2', 'Presente confirmado!');
      expect(title).toBeDefined();
      expect(document.activeElement).toBe(title);
      expect(title?.closest('[role="status"]')).not.toBeNull();
      expect(text(page)).toContain('Obrigado, Ana. Os noivos vão saber que foi você.');
      expect(text(page)).toContain('Guarde esta tela como comprovante.');
      // O Mercado Pago não documenta e-mail ao pagador: a página não promete e-mail.
      expect(text(page)).not.toMatch(/e-mail/i);
      expect(link('Voltar à lista')?.getAttribute('href')).toBe('/lista-de-presentes');
      expect(link('Confirmar presença')?.getAttribute('href')).toBe('/confirmar-presenca');
      expect(brick.unmounts).toBe(1);
      expect(storedKeys()['tacas']).toBeUndefined();
    });

    it('recusado: aviso com foco no título, dados intactos e "Tentar de novo" remonta o Brick', async () => {
      api.pay.mockResolvedValue(
        view({ state: 'active', lastResult: 'rejected', expiresAt: EXPIRES }),
      );
      await atPayment();

      await brick.submit(CARD_SUBMIT);
      await settle();

      const title = byText('h2', 'O pagamento não foi aprovado.');
      expect(document.activeElement).toBe(title);
      expect(text(title?.nextElementSibling)).toBe(
        'Nada foi cobrado. Confira os dados do cartão ou use outro cartão ou o Pix. Por segurança, digite os dados do cartão de novo.',
      );
      expect(text(page)).not.toMatch(/cc_rejected|motivo/i);
      expect(brick.unmounts).toBe(1);
      expect(text(page)).toContain('Reservado para você até');
      await click(button('Tentar de novo'));
      expect(brick.mounts).toHaveLength(2);
      expect(brick.last?.email).toBe('ana@example.com');
    });

    it('em análise: some o pagamento, mantém a reserva e mostra "Voltar à lista" e o WhatsApp', async () => {
      api.pay.mockResolvedValue(view({ state: 'in_process', expiresAt: null }));
      await atPayment();

      await brick.submit(CARD_SUBMIT);
      await settle();

      expect(text(page)).toContain(
        'Pagamento em análise. Não pague de novo. O resultado aparece aqui quando você voltar a esta página, neste mesmo aparelho e navegador. O presente fica reservado para você até lá.',
      );
      expect(text(page)).not.toMatch(/e-mail/i);
      expect(page.querySelector('#pagamento-brick')).toBeNull();
      expect(link('Voltar à lista')).toBeDefined();
      expect(link('Fale com os noivos no WhatsApp')).toBeDefined();
      expect(api.cancel).not.toHaveBeenCalled();
    });

    it('falha de rede: não pede para pagar de novo e confere no servidor', async () => {
      api.pay.mockRejectedValue(new ApiError(0, 'network'));
      api.status.mockResolvedValue(view({ state: 'processing' }));
      await atPayment();

      await brick.submit(CARD_SUBMIT);
      await settle();

      expect(text(page)).toContain(
        'Não conseguimos confirmar se o pagamento foi feito. Não pague de novo. Estamos conferindo.',
      );
      expect(link('Fale com os noivos no WhatsApp')).toBeDefined();
      expect(page.querySelector('#pagamento-brick')).toBeNull();
      api.status.mockResolvedValue(view({ state: 'approved' }));
      clock.advance(5_000);
      await settle();
      expect(byText('h2', 'Presente confirmado!')).toBeDefined();
    });

    it('Pix pago tarde com a cota acabada: avisa a devolução, nunca "nada foi cobrado"', async () => {
      api.pay.mockResolvedValue(view({ state: 'refund', expiresAt: null }));
      await atPayment();

      await brick.submit(PIX_SUBMIT);
      await settle();

      expect(text(page)).toContain(
        'Este presente acabou de ser escolhido por outra pessoa. Vamos devolver o valor pelo mesmo meio de pagamento.',
      );
      expect(text(page)).not.toContain('Nada foi cobrado');
      expect(alertText()).toContain('Vamos devolver o valor pelo mesmo meio de pagamento.');
      expect(text(page)).not.toMatch(/e-mail/i);
      expect(text(page)).not.toContain('Dúvidas?');
      expect(text(page)).toContain(
        'Se a devolução não aparecer em alguns dias, fale com os noivos no WhatsApp.',
      );
      expect(link('fale com os noivos no WhatsApp')?.getAttribute('href')).toBe(
        'https://wa.me/5511900000000',
      );
    });

    it.each([
      ['aprovado', view({ state: 'approved' })],
      ['estorno', view({ state: 'refund', expiresAt: null })],
      ['em análise', view({ state: 'in_process', expiresAt: null })],
    ])('no estado final "%s", o resumo fica só com foto, nome e preço', async (_caso, result) => {
      api.pay.mockResolvedValue(result);
      await atPayment();
      expect(text(page.querySelector('[data-testid="resumo"]'))).toContain(
        'Você está presenteando 1 unidade',
      );

      await brick.submit(CARD_SUBMIT);
      await settle();

      const summary = text(page.querySelector('[data-testid="resumo"]'));
      expect(summary).toContain('Par de taças');
      expect(summary).toContain('R$ 120,00');
      expect(summary).not.toContain('Você está presenteando');
    });

    it.each([
      ['esgotado', 'sold_out'],
      ['reservado por outra pessoa', 'reserved_by_other'],
    ])('no aviso de %s, o resumo fica só com foto, nome e preço', async (_caso, code) => {
      api.reserve.mockRejectedValueOnce(new ApiError(409, code));
      await render();
      await continueToPayment();

      expect(text(page.querySelector('[data-testid="resumo"]'))).not.toContain(
        'Você está presenteando',
      );
    });
  });

  describe('Pix', () => {
    async function atPix() {
      api.pay.mockResolvedValue(PIX_VIEW);
      await atPayment();
      await brick.submit(PIX_SUBMIT);
      await settle();
    }

    it('troca o Brick pelo painel do Pix com QR, copia e cola e instruções', async () => {
      await atPix();

      expect(brick.unmounts).toBe(1);
      expect(byText('h2', 'Pague com Pix')).toBeDefined();
      const qr = page.querySelector('img[data-testid="qr-pix"]') as HTMLImageElement;
      expect(normalize(qr.alt)).toBe('QR Code do Pix de R$ 120,00');
      expect(qr.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo=');
      expect(Number(qr.getAttribute('width'))).toBeGreaterThanOrEqual(200);
      expect(Number(qr.getAttribute('width'))).toBeLessThanOrEqual(240);
      expect(text(page.querySelector('[data-testid="pix-copia-e-cola"]'))).toBe(
        '00020126580014br.gov.bcb.pix0136exemplo',
      );
      expect(text(page)).toContain(
        'Abra o app do seu banco. Escolha Pix e leia o QR ou cole o código. Volte aqui: a confirmação aparece sozinha.',
      );
      expect(statusTexts()).toContain('Aguardando o pagamento');
      expect(button('Já paguei')).toBeUndefined();
      expect(text(page)).not.toMatch(/cartão/i);
      expect(text(page.querySelector('[data-testid="contador"]'))).toContain(
        hhmm(PIX_VIEW.expiresAt ?? ''),
      );
    });

    it('diz quanto o Pix vale logo depois do contador, sem repetir o horário', async () => {
      await atPix();

      const counter = page.querySelector('[data-testid="contador"]');
      expect(text(counter?.nextElementSibling)).toBe('O Pix vale por 31 minutos.');
      const summary = page.querySelector('[data-testid="resumo"]');
      expect(text(summary).split(hhmm(PIX_VIEW.pix?.expiresAt ?? '')).length).toBe(2);
    });

    it('"Aguardando o pagamento" vem logo abaixo do título "Pague com Pix"', async () => {
      await atPix();

      const title = byText('h2', 'Pague com Pix');
      expect(text(title?.nextElementSibling)).toBe('Aguardando o pagamento');
      expect(title?.nextElementSibling?.getAttribute('role')).toBe('status');
    });

    it('"Copiar código" copia e anuncia "Código copiado"', async () => {
      await atPix();

      await click(button('Copiar código'));

      expect(writeText).toHaveBeenCalledWith('00020126580014br.gov.bcb.pix0136exemplo');
      expect(statusTexts()).toContain('Código copiado');
    });

    it('se o navegador não deixa copiar, pede para selecionar o código', async () => {
      await atPix();
      writeText.mockRejectedValue(new Error('negado'));

      await click(button('Copiar código'));

      expect(statusTexts()).toContain('Não foi possível copiar. Selecione o código e copie.');
    });

    it('confere sozinho a cada 5 s e troca para confirmado com o foco no título', async () => {
      await atPix();
      api.status.mockResolvedValue(PIX_VIEW);

      clock.advance(5_000);
      await settle();
      expect(api.status).toHaveBeenCalledTimes(1);

      api.status.mockResolvedValue(view({ state: 'approved' }));
      clock.advance(5_000);
      await settle();
      expect(document.activeElement).toBe(byText('h2', 'Presente confirmado!'));
    });

    it('confere ao voltar à aba', async () => {
      await atPix();
      api.status.mockResolvedValue(PIX_VIEW);

      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
      await settle();

      expect(api.status).toHaveBeenCalledTimes(1);
    });

    it('Pix vencido: "Gerar novo Pix" aparece só depois do vencimento e remonta o Brick para pedir o CPF', async () => {
      await atPix();
      expect(button('Gerar novo Pix')).toBeUndefined();
      api.status.mockResolvedValue(
        view({ state: 'active', lastResult: 'pix_expired', expiresAt: EXPIRES }),
      );

      clock.advance(5_000);
      await settle();

      expect(text(page)).toContain('O Pix venceu. Nada foi cobrado.');
      const mounts = brick.mounts.length;
      const pays = api.pay.mock.calls.length;
      await click(button('Gerar novo Pix'));

      // O Mercado Pago exige o CPF no Pix: o pedido sai do Brick, nunca sem CPF.
      expect(api.pay.mock.calls).toHaveLength(pays);
      expect(brick.mounts).toHaveLength(mounts + 1);
      expect(page.querySelector('#pagamento-brick')).not.toBeNull();
      await brick.submit(PIX_SUBMIT);
      await settle();
      expect(api.pay).toHaveBeenLastCalledWith(
        expect.objectContaining({
          method: 'pix',
          payer: expect.objectContaining({ identification: expect.anything() }),
        }),
      );
    });
  });

  describe('ao reabrir', () => {
    beforeEach(() => {
      localStorage.setItem(
        KEY_STORAGE,
        JSON.stringify({
          tacas: { key: '0b6f8a3e-6a0c-4a8e-9a65-1f0d7e1d2c3a', savedAt: Date.now() },
        }),
      );
    });

    it('com pagamento em andamento: pergunta se continua, com o contador', async () => {
      api.status.mockResolvedValue(PIX_VIEW);
      await render();

      expect(api.status).toHaveBeenCalledWith('0b6f8a3e-6a0c-4a8e-9a65-1f0d7e1d2c3a');
      expect(text(page)).toContain('Você tem um pagamento em andamento para este presente.');
      expect(text(page.querySelector('[data-testid="contador"]'))).toContain(
        'Reservado para você até',
      );

      await click(button('Continuar pagando'));
      expect(byText('h2', 'Pague com Pix')).toBeDefined();
    });

    it('"Cancelar reserva" cancela no servidor e volta ao passo 1 com os dados', async () => {
      api.status.mockResolvedValue(view({ expiresAt: EXPIRES }));
      await render();

      await click(button('Cancelar reserva'));

      expect(api.cancel).toHaveBeenCalledWith('0b6f8a3e-6a0c-4a8e-9a65-1f0d7e1d2c3a');
      expect(field('Seu nome').value).toBe('Ana');
      expect(storedKeys()['tacas']).toBeUndefined();
    });

    it('com cartão em análise: mostra a análise direto', async () => {
      api.status.mockResolvedValue(view({ state: 'in_process', expiresAt: null }));
      await render();

      expect(text(page)).toContain(
        'Pagamento em análise. Não pague de novo. O resultado aparece aqui quando você voltar a esta página, neste mesmo aparelho e navegador. O presente fica reservado para você até lá.',
      );
      expect(link('Fale com os noivos no WhatsApp')).toBeDefined();
      expect(storedKeys()['tacas']).toBe('0b6f8a3e-6a0c-4a8e-9a65-1f0d7e1d2c3a');
    });

    it('com o pagamento aprovado enquanto estava fora: mostra a confirmação e esquece a chave', async () => {
      api.status.mockResolvedValue(view({ state: 'approved' }));
      await render();

      expect(byText('h2', 'Presente confirmado!')).toBeDefined();
      expect(text(page)).toContain('Guarde esta tela como comprovante.');
      expect(storedKeys()['tacas']).toBeUndefined();
    });

    it('com a análise recusada enquanto estava fora: avisa, esquece a chave e deixa tentar de novo', async () => {
      api.status.mockResolvedValue(view({ state: 'expired', lastResult: 'rejected' }));
      await render();

      expect(text(page)).toContain(
        'O pagamento não foi aprovado e a reserva foi liberada. Nada foi cobrado. Você pode tentar com outro cartão ou com o Pix.',
      );
      expect(storedKeys()['tacas']).toBeUndefined();
      const retry = button('Tentar de novo');
      const other = link('Escolher outro presente');
      expect(other?.getAttribute('href')).toBe('/lista-de-presentes');
      expect(other?.className).toContain('btn-secondary');
      expect(
        retry && other && retry.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      await click(retry);
      expect(byText('h2', 'Seus dados')).toBeDefined();
      expect(field('Seu nome').value).toBe('Ana');
    });

    it.each([
      [
        'reserved_by_other',
        'Alguém está pagando por este presente agora. Nada foi cobrado. Tente de novo mais tarde.',
      ],
      ['sold_out', 'Este presente acabou de ser escolhido por outra pessoa. Nada foi cobrado.'],
    ])(
      'análise recusada e, ao tentar de novo, %s: mostra o texto já aprovado',
      async (code, message) => {
        api.status.mockResolvedValue(view({ state: 'expired', lastResult: 'rejected' }));
        api.reserve.mockRejectedValue(new ApiError(409, code));
        await render();

        await click(button('Tentar de novo'));
        await continueToPayment();

        expect(text(page)).toContain(message);
      },
    );

    it('com a reserva vencida sem pagamento: começa do passo 1', async () => {
      api.status.mockResolvedValue(view({ state: 'expired' }));
      await render();

      expect(byText('h2', 'Seus dados')).toBeDefined();
      expect(storedKeys()['tacas']).toBeUndefined();
    });

    it('com chave que o servidor não conhece: esquece a chave e começa do passo 1', async () => {
      api.status.mockRejectedValue(new ApiError(404, 'reservation_not_found'));
      await render();

      expect(byText('h2', 'Seus dados')).toBeDefined();
      expect(storedKeys()['tacas']).toBeUndefined();
    });
  });

  describe('sem localStorage', () => {
    beforeEach(() => {
      for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
        vi.spyOn(Storage.prototype, method).mockImplementation(() => {
          throw new DOMException('bloqueado', 'SecurityError');
        });
      }
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('reserva e paga normalmente, só sem recuperação ao reabrir', async () => {
      await atPayment();

      expect(api.status).not.toHaveBeenCalled();
      const [input] = api.reserve.mock.calls[0] ?? [];
      expect((input as { clientKey: string }).clientKey).toMatch(/^[0-9a-f-]{36}$/);
      await brick.submit(CARD_SUBMIT);
      await settle();
      expect(byText('h2', 'Presente confirmado!')).toBeDefined();
    });
  });

  describe('carregamento', () => {
    it('presente que não existe: avisa e volta à lista', async () => {
      await render('nao-existe');

      expect(text(page)).toContain('Não encontramos este presente.');
      expect(link('Voltar à lista')).toBeDefined();
    });

    it('falha ao carregar: alerta com "Tentar de novo" e WhatsApp', async () => {
      api.listGifts.mockRejectedValueOnce(new ApiError(0, 'network'));
      await render();

      expect(alertText()).toContain('Não foi possível carregar o presente. Tente de novo.');
      expect(page.querySelector('[role="alert"] a[href^="https://wa.me/"]')).not.toBeNull();
      await click(button('Tentar de novo'));
      expect(byText('h2', 'Seus dados')).toBeDefined();
    });
  });
});
