import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { RouterLink } from '@angular/router';
import { formatPrice, giftAccessibleName, quotaText, sortSoldOutLast } from '../../gifts/format';
import { GiftApi, type PublicGift } from '../../gifts/gift-api';
import { buildWhatsAppUrl } from '../../links';
import { SITE_CONFIG } from '../../site-config.model';

type LoadState = 'loading' | 'error' | 'ready';

interface GiftCard {
  gift: PublicGift;
  price: string;
  quota: string | null;
  accessibleName: string;
}

@Component({
  selector: 'app-gift-list',
  imports: [RouterLink],
  templateUrl: './gift-list.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GiftListPage {
  private readonly api = inject(GiftApi);
  private readonly config = inject(SITE_CONFIG);
  private readonly document = inject(DOCUMENT);

  protected readonly coupleNames = this.config.coupleNames.trim();
  protected readonly whatsappUrl = buildWhatsAppUrl(
    this.config.whatsappNumber,
    this.config.whatsappMessage,
  );
  protected readonly skeleton = [1, 2, 3];

  protected readonly state = signal<LoadState>('loading');
  protected readonly failures = signal(0);
  private readonly gifts = signal<PublicGift[]>([]);
  /** Ordem fixada na primeira carga: os esgotados vão para o fim e ninguém se move depois. */
  private order: string[] | null = null;

  protected readonly cards = computed<GiftCard[]>(() =>
    this.gifts().map((gift) => ({
      gift,
      price: formatPrice(gift.priceCents),
      quota: quotaText(gift),
      accessibleName: giftAccessibleName(gift),
    })),
  );

  constructor() {
    void this.load();
    const onVisible = () => {
      if (this.document.visibilityState === 'visible' && this.state() === 'ready') {
        void this.refresh();
      }
    };
    this.document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      this.document.removeEventListener('visibilitychange', onVisible);
    });
  }

  protected async load(): Promise<void> {
    this.state.set('loading');
    try {
      this.show(await this.api.listGifts());
      this.state.set('ready');
    } catch {
      this.failures.update((n) => n + 1);
      this.state.set('error');
    }
  }

  /** Atualiza as cotas em silêncio; se falhar, a lista na tela fica como está. */
  private async refresh(): Promise<void> {
    try {
      this.show(await this.api.listGifts());
    } catch {
      // Mantém o que já estava na tela.
    }
  }

  private show(gifts: PublicGift[]): void {
    if (!this.order) {
      this.order = sortSoldOutLast(gifts).map((g) => g.id);
    }
    const known = new Set(this.order);
    this.order.push(...gifts.filter((g) => !known.has(g.id)).map((g) => g.id));
    const byId = new Map(gifts.map((g) => [g.id, g]));
    this.gifts.set(
      this.order.map((id) => byId.get(id)).filter((g): g is PublicGift => g !== undefined),
    );
  }
}
