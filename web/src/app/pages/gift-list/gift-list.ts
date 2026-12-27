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
import {
  formatPrice,
  giftAccessibleName,
  ownReservationBlocks,
  ownReservationText,
  quotaText,
  sortSoldOutLast,
} from '../../gifts/format';
import { GiftApi, type PublicGift, type ReservationState } from '../../gifts/gift-api';
import { ReservationKeys } from '../../gifts/reservation-keys';
import { buildWhatsAppUrl } from '../../links';
import { SITE_CONFIG } from '../../site-config.model';

type LoadState = 'loading' | 'error' | 'ready';

interface GiftCard {
  gift: PublicGift;
  price: string;
  quota: string | null;
  accessibleName: string;
  /** Linha própria que fica acima da cota normal (presente já confirmado). */
  ownLine: string | null;
  /** Reserva deste aparelho em andamento ou em estorno: "Ver meu pagamento" no lugar do botão. */
  own: boolean;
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
  private readonly keys = inject(ReservationKeys);

  protected readonly coupleNames = this.config.coupleNames.trim();
  protected readonly whatsappUrl = buildWhatsAppUrl(
    this.config.whatsappNumber,
    this.config.whatsappMessage,
  );
  protected readonly skeleton = [1, 2, 3];

  protected readonly state = signal<LoadState>('loading');
  protected readonly failures = signal(0);
  private readonly gifts = signal<PublicGift[]>([]);
  /** Estado das reservas deste aparelho, por presente (só quem tem a chave consulta). */
  private readonly ownStates = signal<ReadonlyMap<string, ReservationState>>(new Map());
  /** Ordem fixada na primeira carga: os esgotados vão para o fim e ninguém se move depois. */
  private order: string[] | null = null;

  protected readonly cards = computed<GiftCard[]>(() =>
    this.gifts().map((gift) => {
      const state = this.ownStates().get(gift.id);
      const ownText = state ? ownReservationText(state) : null;
      const blocks = !!state && ownReservationBlocks(state);
      return {
        gift,
        price: formatPrice(gift.priceCents),
        quota: blocks ? ownText : quotaText(gift),
        accessibleName: giftAccessibleName(gift),
        ownLine: blocks ? null : ownText,
        own: blocks,
      };
    }),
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
      const gifts = await this.api.listGifts();
      await this.loadOwnStates(gifts);
      this.show(gifts);
      this.state.set('ready');
    } catch {
      this.failures.update((n) => n + 1);
      this.state.set('error');
    }
  }

  /** Atualiza as cotas em silêncio; se falhar, a lista na tela fica como está. */
  private async refresh(): Promise<void> {
    try {
      const gifts = await this.api.listGifts();
      await this.loadOwnStates(gifts);
      this.show(gifts);
    } catch {
      // Mantém o que já estava na tela.
    }
  }

  /** Consulta, pela chave guardada, as reservas deste aparelho; falhas não mudam o card. */
  private async loadOwnStates(gifts: readonly PublicGift[]): Promise<void> {
    const ids = new Set(gifts.map((g) => g.id));
    const mine = this.keys.all().filter((entry) => ids.has(entry.giftId));
    const results = await Promise.all(
      mine.map(async ({ giftId, key }) => {
        try {
          return [giftId, (await this.api.status(key)).state] as const;
        } catch {
          return null;
        }
      }),
    );
    this.ownStates.set(new Map(results.filter((r) => r !== null)));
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
