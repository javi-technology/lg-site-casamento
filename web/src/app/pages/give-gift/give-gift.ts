import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  type OnInit,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Clock } from '../../gifts/clock';
import { formatPrice } from '../../gifts/format';
import {
  ApiError,
  GiftApi,
  type PaymentConfig,
  type PublicGift,
  type ReservationView,
} from '../../gifts/gift-api';
import {
  PaymentBrick,
  toPayInput,
  type BrickController,
  type BrickSubmitData,
} from '../../gifts/payment-brick';
import { ReservationKeys } from '../../gifts/reservation-keys';
import { buildWhatsAppUrl } from '../../links';
import { SITE_CONFIG } from '../../site-config.model';

type Step =
  | 'loading'
  | 'load_error'
  | 'not_found'
  | 'resume'
  | 'details'
  | 'payment'
  | 'rejected'
  | 'pix'
  | 'pix_expired'
  | 'in_process'
  | 'unknown'
  | 'approved'
  | 'refunded';

type BrickState = 'loading' | 'ready' | 'error';

/** Passos que conferem sozinhos o pagamento no servidor. */
const POLLING_STEPS: readonly Step[] = ['pix', 'unknown'];
const POLL_MS = 5_000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Página "Presentear": passo 1 (seus dados, que abrem o pedido de pagamento) e passo 2 (Payment
 * Brick do Mercado Pago, com cartão de crédito à vista e Pix). Sem cota nem prazo de reserva
 * (#24): o pedido fica aberto até pagar ou cancelar; só o Pix vence. O estado vem sempre do
 * servidor; o navegador guarda só a chave do pedido.
 */
@Component({
  selector: 'app-give-gift',
  imports: [RouterLink],
  templateUrl: './give-gift.html',
  styleUrl: './give-gift.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GiveGiftPage implements OnInit {
  /** Vem de `:giftId` na rota (`withComponentInputBinding`). */
  readonly giftId = input.required<string>();

  private readonly api = inject(GiftApi);
  private readonly brick = inject(PaymentBrick);
  private readonly keys = inject(ReservationKeys);
  private readonly clock = inject(Clock);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly siteConfig = inject(SITE_CONFIG);

  protected readonly whatsappUrl = buildWhatsAppUrl(
    this.siteConfig.whatsappNumber,
    this.siteConfig.whatsappMessage,
  );

  protected readonly step = signal<Step>('loading');
  protected readonly gift = signal<PublicGift | null>(null);
  protected readonly config = signal<PaymentConfig | null>(null);
  protected readonly view = signal<ReservationView | null>(null);

  protected readonly name = signal('');
  protected readonly message = signal('');
  protected readonly email = signal('');
  protected readonly errors = signal<{ name?: string; email?: string }>({});
  protected readonly formError = signal('');
  protected readonly reserving = signal(false);

  protected readonly brickState = signal<BrickState>('loading');
  protected readonly submitting = signal(false);
  protected readonly announcement = signal('');
  protected readonly copyStatus = signal('');

  protected readonly price = computed(() => {
    const priceCents = this.view()?.gift.priceCents ?? this.gift()?.priceCents;
    return priceCents === undefined ? '' : formatPrice(priceCents);
  });
  protected readonly askName = computed(() => this.config()?.donorFields.name ?? true);
  protected readonly askMessage = computed(() => this.config()?.donorFields.message ?? true);
  protected readonly payerLabel = computed(
    () => this.view()?.donor.name || this.name() || this.email(),
  );

  /** Validade do Pix, no resumo, enquanto o QR está na tela. */
  protected readonly pixDeadline = computed(() => {
    const minutes = this.config()?.durations.pixMinutes;
    const iso = this.view()?.pix?.expiresAt;
    if (this.step() !== 'pix' || minutes === undefined || !iso) return null;
    return `O Pix vale por ${String(minutes)} minutos.`;
  });

  private key: string | null = null;
  private controller: BrickController | null = null;
  private mountSeq = 0;
  private stopPolling: (() => void) | null = null;
  private checking = false;

  constructor() {
    const onVisible = () => {
      if (this.document.visibilityState === 'visible' && POLLING_STEPS.includes(this.step())) {
        void this.check();
      }
    };
    this.document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      this.stopPolling?.();
      this.unmountBrick();
      this.document.removeEventListener('visibilitychange', onVisible);
    });
  }

  ngOnInit(): void {
    void this.load();
  }

  protected async load(): Promise<void> {
    this.step.set('loading');
    let gifts: PublicGift[];
    let config: PaymentConfig;
    try {
      [gifts, config] = await Promise.all([this.api.listGifts(), this.api.config()]);
    } catch {
      this.step.set('load_error');
      return;
    }
    const gift = gifts.find((g) => g.id === this.giftId());
    if (!gift) {
      this.step.set('not_found');
      return;
    }
    this.gift.set(gift);
    this.config.set(config);

    const key = this.keys.get(gift.id);
    if (key) {
      try {
        const view = await this.api.status(key);
        if (this.resume(key, view)) return;
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) {
          this.step.set('load_error');
          return;
        }
      }
      this.forgetKey();
    }
    this.step.set('details');
  }

  /** Reabre um pedido guardado. Devolve false se ele foi cancelado. */
  private resume(key: string, view: ReservationView): boolean {
    this.key = key;
    this.prefill(view);
    switch (view.state) {
      case 'active':
        if (view.lastResult) {
          // A tentativa terminou (cartão recusado ou Pix vencido) enquanto a pessoa estava fora.
          this.applyView(view);
          return true;
        }
        this.view.set(view);
        this.step.set('resume');
        return true;
      case 'pix_pending':
      case 'processing':
        this.view.set(view);
        this.step.set('resume');
        return true;
      case 'in_process':
      case 'refunded':
      case 'approved':
        this.applyView(view);
        return true;
      case 'cancelled':
        this.key = null;
        return false;
    }
  }

  private prefill(view: ReservationView): void {
    this.name.set(view.donor.name);
    this.message.set(view.donor.message);
    this.email.set(view.donor.email);
  }

  protected continuePaying(): void {
    const view = this.view();
    if (view) this.applyView(view);
  }

  protected async cancelReservation(): Promise<void> {
    if (!this.key) return;
    try {
      const view = await this.api.cancel(this.key);
      if (view.state !== 'cancelled') {
        this.applyView(view);
        return;
      }
    } catch {
      await this.check();
      return;
    }
    this.forgetKey();
    this.view.set(null);
    this.step.set('details');
  }

  protected onInput(field: 'name' | 'message' | 'email', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this[field].set(value);
  }

  /** "Continuar para o pagamento": valida, abre (ou atualiza) o pedido e monta o Brick. */
  protected async continue(retried = false): Promise<void> {
    const errors: { name?: string; email?: string } = {};
    if (this.askName() && !this.name().trim()) errors.name = 'Informe seu nome.';
    const email = this.email().trim();
    if (!email) errors.email = 'Informe seu e-mail.';
    else if (!EMAIL_PATTERN.test(email)) {
      errors.email = 'Informe um e-mail válido, como nome@exemplo.com.';
    }
    this.errors.set(errors);
    this.formError.set('');
    if (errors.name || errors.email) {
      this.focusAfterRender(errors.name ? 'nome' : 'email');
      return;
    }
    if (this.reserving()) return;

    const giftId = this.giftId();
    this.key ??= this.keys.get(giftId) ?? this.keys.create(giftId);
    this.reserving.set(true);
    try {
      const view = await this.api.reserve({
        giftId,
        clientKey: this.key,
        name: this.askName() ? this.name().trim() : '',
        message: this.askMessage() ? this.message().trim() : '',
        email,
      });
      if (view.state === 'active' || retried) {
        this.applyView(view);
      } else {
        // A chave guardada era de um pedido que já acabou: começa outro.
        this.forgetKey();
        this.reserving.set(false);
        await this.continue(true);
      }
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'network';
      if (code === 'key_conflict' && !retried) {
        this.forgetKey();
        this.reserving.set(false);
        await this.continue(true);
      } else {
        this.formError.set('Não foi possível continuar agora. Nada foi cobrado. Tente de novo.');
      }
    } finally {
      this.reserving.set(false);
    }
  }

  protected editDetails(): void {
    this.unmountBrick();
    this.step.set('details');
  }

  /** Depois de um presente confirmado ou devolvido: começa um pedido novo para o mesmo presente. */
  protected startOver(): void {
    this.forgetKey();
    this.view.set(null);
    this.step.set('details');
  }

  /** Remonta o Brick: nova tentativa de cartão ou novo Pix (o Brick pede o CPF de novo). */
  protected retryPayment(): void {
    this.step.set('payment');
    void this.mountBrick();
  }

  protected async copyPixCode(): Promise<void> {
    const code = this.view()?.pix?.qrCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      this.copyStatus.set('Código copiado');
    } catch {
      this.copyStatus.set('Não foi possível copiar. Selecione o código e copie.');
    }
  }

  /** Leva a tela ao estado que o servidor devolveu. */
  private applyView(view: ReservationView): void {
    this.view.set(view);
    let next: Step;
    switch (view.state) {
      case 'approved':
        next = 'approved';
        this.forgetKey();
        break;
      case 'pix_pending':
        next = 'pix';
        break;
      case 'processing':
        next = 'unknown';
        break;
      case 'in_process':
        next = 'in_process';
        break;
      case 'refunded':
        next = 'refunded';
        this.forgetKey();
        break;
      case 'cancelled':
        this.forgetKey();
        this.view.set(null);
        next = 'details';
        break;
      case 'active':
        if (view.lastResult === 'rejected') next = 'rejected';
        else if (view.lastResult === 'pix_expired') next = 'pix_expired';
        else next = 'payment';
        break;
    }
    const previous = this.step();
    if (next !== 'payment') this.unmountBrick();
    this.step.set(next);
    if (next !== 'pix') this.copyStatus.set('');

    if (POLLING_STEPS.includes(next)) this.startPolling();
    else this.stopPollingNow();

    if (next === 'payment' && (previous !== 'payment' || !this.controller)) void this.mountBrick();
    if (next === 'approved') this.focusAfterRender('titulo-confirmado');
    if (next === 'rejected') this.focusAfterRender('titulo-recusado');
  }

  private async mountBrick(): Promise<void> {
    const seq = ++this.mountSeq;
    const config = this.config();
    const view = this.view();
    if (!config || !view) return;
    this.brickState.set('loading');
    this.announcement.set('Carregando o pagamento…');
    await this.afterRender();
    if (seq !== this.mountSeq || this.step() !== 'payment') return;
    try {
      const controller = await this.brick.mount('pagamento-brick', {
        publicKey: config.publicKey,
        amountCents: view.gift.priceCents,
        email: this.email().trim(),
        callbacks: {
          onReady: () => {
            if (seq !== this.mountSeq) return;
            this.brickState.set('ready');
            this.announcement.set('Formulário de pagamento carregado.');
            this.focusAfterRender('titulo-pagamento');
          },
          onSubmit: (data) => this.onBrickSubmit(data),
          onError: () => {
            if (seq === this.mountSeq && this.brickState() === 'loading') this.brickFailed();
          },
        },
      });
      if (seq !== this.mountSeq) {
        controller.unmount();
        return;
      }
      this.controller = controller;
    } catch {
      if (seq === this.mountSeq) this.brickFailed();
    }
  }

  private brickFailed(): void {
    this.brickState.set('error');
    this.announcement.set('');
  }

  private unmountBrick(): void {
    this.mountSeq += 1;
    const controller = this.controller;
    this.controller = null;
    try {
      controller?.unmount();
    } catch {
      // O Brick já saiu da página.
    }
  }

  private async onBrickSubmit(data: BrickSubmitData): Promise<void> {
    if (this.submitting() || !this.key) return;
    this.submitting.set(true);
    this.announcement.set('Processando pagamento…');
    try {
      const view = await this.api.pay(toPayInput(this.key, data));
      this.submitting.set(false);
      this.applyView(view);
    } catch (error) {
      this.submitting.set(false);
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
        await this.check();
      } else {
        this.toUnknown();
      }
    }
  }

  /** Sem resposta do servidor: nunca pedir para pagar de novo antes de conferir. */
  private toUnknown(): void {
    this.unmountBrick();
    this.step.set('unknown');
    this.startPolling();
    void this.check();
  }

  private startPolling(): void {
    if (this.stopPolling) return;
    this.stopPolling = this.clock.every(POLL_MS, () => {
      void this.check();
    });
  }

  private stopPollingNow(): void {
    this.stopPolling?.();
    this.stopPolling = null;
  }

  /** Consulta o estado do pedido no servidor e atualiza a tela. */
  private async check(): Promise<void> {
    if (this.checking || !this.key) return;
    this.checking = true;
    try {
      const view = await this.api.status(this.key);
      const step = this.step();
      if (view.state === 'processing' && step === 'unknown') this.view.set(view);
      else if (view.state === 'pix_pending' && step === 'pix') this.view.set(view);
      else this.applyView(view);
    } catch {
      // Sem resposta: tenta de novo no próximo intervalo.
    } finally {
      this.checking = false;
    }
  }

  private forgetKey(): void {
    this.keys.clear(this.giftId());
    this.key = null;
  }

  private afterRender(): Promise<void> {
    return new Promise((resolve) => {
      afterNextRender(
        () => {
          resolve();
        },
        { injector: this.injector },
      );
    });
  }

  private focusAfterRender(id: string): void {
    void this.afterRender().then(() => {
      this.document.getElementById(id)?.focus();
    });
  }
}
