import { inject } from '@angular/core';
import { type CanActivateFn, RedirectCommand, Router } from '@angular/router';
import { SiteFlags } from '../site-flags';

/**
 * Rotas da lista de presentes (#6) atrás da flag (issue #20). Espera a flag antes de decidir, para
 * nada da lista aparecer; desligada, volta ao convite sem mensagem e sem deixar a URL da lista no
 * histórico (replaceUrl). Vale para a lista e para a página Presentear, onde ficam a reserva, o
 * retorno do pagamento e o comprovante.
 */
export const giftsEnabledGuard: CanActivateFn = async () => {
  const flags = inject(SiteFlags);
  const home = inject(Router).parseUrl('/');
  return (await flags.load()) ? true : new RedirectCommand(home, { replaceUrl: true });
};
