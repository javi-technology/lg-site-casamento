import { TestBed } from '@angular/core/testing';
import { App } from './app';

describe('App', () => {
  async function render(): Promise<HTMLElement> {
    TestBed.configureTestingModule({ imports: [App] });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('mostra o título da página inicial em pt-BR num único h1', async () => {
    const page = await render();

    const headings = page.querySelectorAll('h1');
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent.trim()).toBe('Nosso casamento');
  });

  it('coloca o conteúdo no landmark principal', async () => {
    const page = await render();

    const main = page.querySelector('main');
    expect(main).not.toBeNull();
    expect(main?.querySelector('h1')).not.toBeNull();
    expect(main?.querySelector('p')?.textContent.trim()).toBe(
      'Em breve, aqui você encontrará todas as informações sobre o grande dia.',
    );
  });
});
