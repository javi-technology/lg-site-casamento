import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from './app.routes';
import { HomePage } from './pages/home/home';
import { RsvpPage } from './rsvp/rsvp-page';

describe('rotas', () => {
  async function navigate(
    url: string,
  ): Promise<{ page: HTMLElement; harness: RouterTestingHarness }> {
    TestBed.configureTestingModule({
      providers: [provideRouter(routes, withComponentInputBinding())],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    return { page: harness.routeNativeElement as HTMLElement, harness };
  }

  function text(el: Element | null | undefined): string {
    return (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  it('a raiz mostra o convite com o título da aba definido', async () => {
    const { harness } = await navigate('/');

    expect(harness.routeDebugElement?.componentInstance).toBeInstanceOf(HomePage);
    expect(TestBed.inject(Title).getTitle()).toBe('Vamos nos casar · 13 de fevereiro de 2027');
  });

  it('/confirmar-presenca mostra a confirmação de presença (#5)', async () => {
    const { harness } = await navigate('/confirmar-presenca');

    expect(harness.routeDebugElement?.componentInstance).toBeInstanceOf(RsvpPage);
    expect(TestBed.inject(Title).getTitle()).toBe('Confirmar presença · Vamos nos casar');
  });

  it.each([['/lista-de-presentes', 'Lista de presentes']])(
    '%s é um placeholder com h1 "%s" e link de voltar ao convite',
    async (url, heading) => {
      const { page } = await navigate(url);

      expect(text(page.querySelector('main h1'))).toBe(heading);
      const back = page.querySelector('a');
      expect(text(back)).toBe('Voltar ao convite');
      expect(back?.getAttribute('href')).toBe('/');
      expect(TestBed.inject(Title).getTitle()).toBe(`${heading} · Vamos nos casar`);
    },
  );

  it('endereços desconhecidos voltam ao convite', async () => {
    const { harness } = await navigate('/nao-existe');

    expect(harness.routeDebugElement?.componentInstance).toBeInstanceOf(HomePage);
  });
});
