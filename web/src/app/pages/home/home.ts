import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { INVITATION } from '../../invitation';
import { buildWhatsAppUrl } from '../../links';
import { SITE_CONFIG } from '../../site-config.model';
import { SiteFlags } from '../../site-flags';

@Component({
  selector: 'app-home',
  imports: [RouterLink],
  templateUrl: './home.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomePage {
  private readonly config = inject(SITE_CONFIG);

  /** Botão da lista de presentes só com a flag ligada (#20); a flag já vem resolvida do bootstrap. */
  protected readonly giftsEnabled = inject(SiteFlags).giftsEnabled;
  protected readonly invitation = INVITATION;
  /** Endereço exibido: o nome do prédio não quebra de linha (espaços não separáveis). */
  protected readonly address = INVITATION.address.replace(
    'Edifício Mirante do Vale',
    'Edifício\u00a0Mirante\u00a0do\u00a0Vale',
  );
  protected readonly coupleNames = this.config.coupleNames.trim();
  protected readonly mapUrl = this.config.mapUrl;
  protected readonly whatsappUrl = buildWhatsAppUrl(
    this.config.whatsappNumber,
    this.config.whatsappMessage,
  );
}
