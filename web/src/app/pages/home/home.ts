import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { INVITATION } from '../../invitation';
import { buildWhatsAppUrl } from '../../links';
import { SITE_CONFIG } from '../../site-config.model';

@Component({
  selector: 'app-home',
  imports: [RouterLink],
  templateUrl: './home.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomePage {
  private readonly config = inject(SITE_CONFIG);

  protected readonly invitation = INVITATION;
  protected readonly coupleNames = this.config.coupleNames.trim();
  protected readonly mapUrl = this.config.mapUrl;
  protected readonly whatsappUrl = buildWhatsAppUrl(
    this.config.whatsappNumber,
    this.config.whatsappMessage,
  );
}
