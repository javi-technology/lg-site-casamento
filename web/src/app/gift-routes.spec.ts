import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from './app.routes';
import { FETCH, GiftApi } from './gifts/gift-api';
import { GiftListPage } from './pages/gift-list/gift-list';
import { GiveGiftPage } from './pages/give-gift/give-gift';
import { HomePage } from './pages/home/home';
import { deferred } from './testing';

const HOME_TITLE = 'Lara e Greg · Vamos nos casar';

describe('rotas da lista de presentes', () => {
  /** Monta o roteador com a flag de /api/site respondida por `flag` (pode ficar pendente). */
  async function setup(flag: Promise<boolean>) {
    const pending = deferred<never>().promise;
    const api = { listGifts: vi.fn(() => pending), config: vi.fn(() => pending) };
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        { provide: GiftApi, useValue: api },
        {
          provide: FETCH,
          useValue: async () =>
            new Response(JSON.stringify({ giftsEnabled: await flag }), { status: 200 }),
        },
      ],
    });
    const harness = await RouterTestingHarness.create();
    return { harness, api };
  }

  async function navigate(url: string, enabled = true) {
    const { harness } = await setup(Promise.resolve(enabled));
    await harness.navigateByUrl(url);
    return harness;
  }

  describe('com a flag ligada', () => {
    it('/lista-de-presentes abre a lista com o título da aba', async () => {
      const harness = await navigate('/lista-de-presentes');

      expect(harness.routeDebugElement?.componentInstance).toBeInstanceOf(GiftListPage);
      expect(TestBed.inject(Title).getTitle()).toBe(`Lista de presentes · ${HOME_TITLE}`);
    });

    it('/lista-de-presentes/:id/presentear abre a página Presentear com o id da rota', async () => {
      const harness = await navigate('/lista-de-presentes/par-de-tacas/presentear');

      const page = harness.routeDebugElement?.componentInstance as GiveGiftPage;
      expect(page).toBeInstanceOf(GiveGiftPage);
      expect(page.giftId()).toBe('par-de-tacas');
      expect(TestBed.inject(Title).getTitle()).toBe(`Presentear · ${HOME_TITLE}`);
    });

    it('o estado do pagamento nunca vem da URL: parâmetros extras são ignorados', async () => {
      const harness = await navigate(
        '/lista-de-presentes/par-de-tacas/presentear?status=approved&state=approved',
      );

      const page = harness.routeNativeElement as HTMLElement;
      expect(page.textContent).not.toContain('Presente confirmado!');
    });
  });

  describe('com a flag desligada (#20)', () => {
    it.each([
      '/lista-de-presentes',
      '/lista-de-presentes/',
      '/lista-de-presentes/par-de-tacas/presentear',
      '/lista-de-presentes/par-de-tacas/presentear?status=approved&payment_id=1',
    ])('%s volta ao convite, com o título do convite', async (url) => {
      const harness = await navigate(url, false);

      expect(harness.routeDebugElement?.componentInstance).toBeInstanceOf(HomePage);
      expect(TestBed.inject(Router).url).toBe('/');
      expect(TestBed.inject(Title).getTitle()).toBe(HOME_TITLE);
    });

    it('troca o endereço sem deixar a URL da lista no histórico (replaceUrl)', async () => {
      const { harness } = await setup(Promise.resolve(false));
      const location = TestBed.inject(Location);
      const go = vi.spyOn(location, 'go');
      const replace = vi.spyOn(location, 'replaceState');

      await harness.navigateByUrl('/lista-de-presentes');

      expect(go).not.toHaveBeenCalled();
      expect(replace).toHaveBeenCalled();
      expect(location.path()).toBe('');
    });

    it('o guard espera a flag: nada da lista aparece nem é buscado enquanto ela carrega', async () => {
      const flag = deferred<boolean>();
      const { harness, api } = await setup(flag.promise);

      const navigation = harness.navigateByUrl('/lista-de-presentes');
      await new Promise((resolve) => setTimeout(resolve));
      harness.detectChanges();

      expect(harness.routeDebugElement?.componentInstance).not.toBeInstanceOf(GiftListPage);
      expect(TestBed.inject(Title).getTitle()).not.toContain('presentes');

      flag.resolve(false);
      await navigation;

      expect(harness.routeDebugElement?.componentInstance).toBeInstanceOf(HomePage);
      expect(api.listGifts).not.toHaveBeenCalled();
      expect(api.config).not.toHaveBeenCalled();
      expect(harness.routeNativeElement?.textContent ?? '').not.toMatch(/presente/i);
      expect(TestBed.inject(Title).getTitle()).toBe(HOME_TITLE);
    });
  });
});
