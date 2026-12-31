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
} from '../../gifts/format';
import { GiftApi, type PublicGift, type ReservationState } from '../../gifts/gift-api';
import { ReservationKeys } from '../../gifts/reservation-keys';
import { buildWhatsAppUrl } from '../../links';
import { SITE_CONFIG } from '../../site-config.model';

type LoadState = 'loading' | 'error' | 'ready';

interface GiftCard {
  gift: PublicGift;
  price: string;
  accessibleName: string;
  /** Estado do pagamento deste aparelho para o presente (em andamento, confirmado, devolvido). */
  ownLine: string | null;
  /** Pagamento deste aparelho em andamento: "Ver meu pagamento" no lugar de "Presentear". */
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

  protected readonly cards = computed<GiftCard[]>(() =>
    this.gifts().map((gift) => {
      const state = this.ownStates().get(gift.id);
      return {
        gift,
        price: formatPrice(gift.priceCents),
        accessibleName: giftAccessibleName(gift),
        ownLine: state ? ownReservationText(state) : null,
        own: !!state && ownReservationBlocks(state),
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
      this.gifts.set(gifts);
      this.state.set('ready');
    } catch {
      this.failures.update((n) => n + 1);
      this.state.set('error');
    }
  }

  /** Atualiza a lista em silêncio; se falhar, a lista na tela fica como está. */
  private async refresh(): Promise<void> {
    try {
      const gifts = await this.api.listGifts();
      await this.loadOwnStates(gifts);
      this.gifts.set(gifts);
    } catch {
      // Mantém o que já estava na tela.
    }
  }

  /** Consulta, pela chave guardada, os pagamentos deste aparelho; falhas não mudam o card. */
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
}
