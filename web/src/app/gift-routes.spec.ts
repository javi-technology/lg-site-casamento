import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from './app.routes';
import { GiftApi } from './gifts/gift-api';
import { GiftListPage } from './pages/gift-list/gift-list';
import { GiveGiftPage } from './pages/give-gift/give-gift';
import { deferred } from './testing';

describe('rotas da lista de presentes', () => {
  async function navigate(url: string) {
    const pending = deferred<never>().promise;
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        {
          provide: GiftApi,
          useValue: { listGifts: () => pending, config: () => pending },
        },
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    return harness;
  }

  it('/lista-de-presentes abre a lista com o título da aba', async () => {
    const harness = await navigate('/lista-de-presentes');

    expect(harness.routeDebugElement?.componentInstance).toBeInstanceOf(GiftListPage);
    expect(TestBed.inject(Title).getTitle()).toBe(
      'Lista de presentes · Lara e Greg · Vamos nos casar',
    );
  });

  it('/lista-de-presentes/:id/presentear abre a página Presentear com o id da rota', async () => {
    const harness = await navigate('/lista-de-presentes/par-de-tacas/presentear');

    const page = harness.routeDebugElement?.componentInstance as GiveGiftPage;
    expect(page).toBeInstanceOf(GiveGiftPage);
    expect(page.giftId()).toBe('par-de-tacas');
    expect(TestBed.inject(Title).getTitle()).toBe('Presentear · Lara e Greg · Vamos nos casar');
  });

  it('o estado do pagamento nunca vem da URL: parâmetros extras são ignorados', async () => {
    const harness = await navigate(
      '/lista-de-presentes/par-de-tacas/presentear?status=approved&state=approved',
    );

    const page = harness.routeNativeElement as HTMLElement;
    expect(page.textContent).not.toContain('Presente confirmado!');
  });
});
