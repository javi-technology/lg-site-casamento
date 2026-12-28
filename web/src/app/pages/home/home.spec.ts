import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { siteConfig } from '../../site-config';
import { SITE_CONFIG, type SiteConfig } from '../../site-config.model';
import { provideGiftsFlag } from '../../testing';
import { HomePage } from './home';

describe('HomePage', () => {
  async function render(
    config: Partial<SiteConfig> = {},
    giftsEnabled = true,
  ): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      imports: [HomePage],
      providers: [
        provideRouter([]),
        { provide: SITE_CONFIG, useValue: { ...siteConfig, ...config } },
        provideGiftsFlag(giftsEnabled),
      ],
    });
    const fixture = TestBed.createComponent(HomePage);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  function text(el: Element | null | undefined): string {
    return (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  function linkByText(page: HTMLElement, label: string): HTMLAnchorElement {
    const link = Array.from(page.querySelectorAll('a')).find((a) => text(a) === label);
    if (!link) throw new Error(`link "${label}" não encontrado`);
    return link;
  }

  describe('dados do convite', () => {
    it('mostra "Vamos nos casar" como único h1 dentro do main', async () => {
      const page = await render();

      const headings = page.querySelectorAll('h1');
      expect(headings).toHaveLength(1);
      expect(text(headings[0])).toBe('Vamos nos casar');
      expect(page.querySelector('main h1')).toBe(headings[0]);
    });

    it.each([
      'Sábado, 13 de fevereiro de 2027',
      'Chegada às 17h30',
      'Andar43',
      'Praça Pedro Lessa, nº 110, Edifício Mirante do Vale, sala 043/07, São Paulo – SP',
      'Traje sugerido: esporte fino',
    ])('mostra "%s"', async (expected) => {
      const page = await render();

      const found = Array.from(page.querySelectorAll('main *')).some(
        (el) => el.children.length === 0 && text(el) === expected,
      );
      expect(found).toBe(true);
    });

    it('apresenta os dados na ordem do convite, com o filete decorativo após o título', async () => {
      const page = await render();
      const main = text(page.querySelector('main'));

      const order = [
        'Vamos nos casar',
        'Lara e Greg',
        'Sábado, 13 de fevereiro de 2027',
        'Chegada às 17h30',
        'Andar43',
        'Praça Pedro Lessa',
        'Traje sugerido: esporte fino',
        'Confirmar presença',
        'Como chegar',
        'Lista de presentes',
      ].map((part) => main.indexOf(part));
      expect(order.every((pos) => pos >= 0)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);

      const rule = page.querySelector('[data-testid="filete"]');
      expect(rule?.getAttribute('aria-hidden')).toBe('true');
      // Com a configuração padrão, os nomes do casal ficam entre o título e o filete.
      expect(rule?.previousElementSibling?.getAttribute('data-testid')).toBe('nomes-do-casal');
      expect(rule?.previousElementSibling?.previousElementSibling?.tagName).toBe('H1');
    });

    it('mantém "Edifício Mirante do Vale" sem quebra de linha (espaços não separáveis)', async () => {
      const page = await render();

      expect(page.querySelector('address')?.textContent).toContain(
        'Edifício\u00a0Mirante\u00a0do\u00a0Vale',
      );
    });

    it('marca o endereço como texto selecionável', async () => {
      const page = await render();

      const address = page.querySelector('address');
      expect(text(address)).toContain('Praça Pedro Lessa, nº 110');
      expect(address?.classList.contains('select-text')).toBe(true);
    });
  });

  describe('nomes do casal', () => {
    it('não mostra nomes quando a configuração está vazia', async () => {
      const page = await render({ coupleNames: '' });

      expect(page.querySelector('[data-testid="nomes-do-casal"]')).toBeNull();
      expect(page.querySelector('[data-testid="filete"]')?.previousElementSibling?.tagName).toBe(
        'H1',
      );
    });

    it('mostra os nomes entre o h1 e o filete quando configurados', async () => {
      const page = await render({ coupleNames: 'Ana & Bruno' });

      const names = page.querySelector('[data-testid="nomes-do-casal"]');
      expect(text(names)).toBe('Ana & Bruno');
      expect(names?.previousElementSibling?.tagName).toBe('H1');
      expect(names?.nextElementSibling?.getAttribute('data-testid')).toBe('filete');
    });

    it('mostra os nomes definitivos "Lara e Greg" com a configuração padrão (#15)', async () => {
      const page = await render();

      const names = page.querySelectorAll('[data-testid="nomes-do-casal"]');
      expect(names).toHaveLength(1);
      expect(text(names[0])).toBe('Lara e Greg');
    });
  });

  describe('botões', () => {
    it('"Confirmar presença" é o botão primário e leva a /confirmar-presenca', async () => {
      const page = await render();

      const link = linkByText(page, 'Confirmar presença');
      expect(link.getAttribute('href')).toBe('/confirmar-presenca');
      expect(link.dataset['variant']).toBe('primary');
    });

    it('"Lista de presentes" é secundário e leva a /lista-de-presentes', async () => {
      const page = await render();

      const link = linkByText(page, 'Lista de presentes');
      expect(link.getAttribute('href')).toBe('/lista-de-presentes');
      expect(link.dataset['variant']).toBe('secondary');
    });

    it('"Como chegar" abre a URL do mapa configurada em nova aba, com segurança', async () => {
      const page = await render();

      const link = linkByText(page, 'Como chegar');
      expect(link.getAttribute('href')).toBe(siteConfig.mapUrl);
      expect(link.getAttribute('href')).toContain('query=Andar43%2C%20Pra%C3%A7a%20Pedro%20Lessa');
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')?.split(' ').sort()).toEqual(['noopener', 'noreferrer']);
      expect(link.getAttribute('aria-label')).toBe('Como chegar, abre o mapa em outra aba');
      expect(link.dataset['variant']).toBe('secondary');
    });

    it('"Como chegar" usa outra URL de mapa quando configurada', async () => {
      const page = await render({ mapUrl: 'https://maps.example.com/andar43' });

      expect(linkByText(page, 'Como chegar').getAttribute('href')).toBe(
        'https://maps.example.com/andar43',
      );
    });
  });

  describe('lista de presentes atrás da flag (#20)', () => {
    const actions = (page: HTMLElement) =>
      page.querySelector<HTMLElement>('nav[aria-label="Ações do convite"]');

    it('desligada: sem o botão, com "Confirmar presença" e "Como chegar" na mesma pilha', async () => {
      const page = await render({}, false);

      const nav = actions(page);
      const items = Array.from(nav?.children ?? []);
      expect(items.map((el) => text(el))).toEqual(['Confirmar presença', 'Como chegar']);
      expect(items.map((el) => (el as HTMLElement).dataset['variant'])).toEqual([
        'primary',
        'secondary',
      ]);
      // A pilha usa gap no pai, sem margem nos botões: tirar um não deixa espaço sobrando.
      expect(nav?.classList.contains('gap-3')).toBe(true);
      expect(items.some((el) => /\bm[tby]?-/.test(el.className))).toBe(false);
    });

    it('desligada: nada de presentes no DOM, nem escondido, nem em aria-label', async () => {
      const page = await render({}, false);

      expect(page.querySelector('a[href*="presentes"]')).toBeNull();
      expect(page.textContent).not.toMatch(/presente/i);
      const labels = Array.from(page.querySelectorAll('[aria-label], [title]')).map(
        (el) => `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''}`,
      );
      expect(labels.join(' ')).not.toMatch(/presente/i);
      expect(page.querySelector('[hidden], .hidden')).toBeNull();
    });

    it('ligada: "Lista de presentes" volta como terceiro botão, secundário', async () => {
      const page = await render({}, true);

      const items = Array.from(actions(page)?.children ?? []);
      expect(items.map((el) => text(el))).toEqual([
        'Confirmar presença',
        'Como chegar',
        'Lista de presentes',
      ]);
    });
  });

  describe('rodapé com WhatsApp', () => {
    it('não mostra o rodapé de WhatsApp quando o número não está configurado', async () => {
      const page = await render({ whatsappNumber: '' });

      expect(page.querySelector('footer')).toBeNull();
      expect(page.querySelector('a[href*="wa.me"]')).toBeNull();
      expect(page.textContent).not.toContain('WhatsApp');
    });

    it('mostra o convite de contato com link wa.me só com dígitos quando configurado', async () => {
      const page = await render({
        whatsappNumber: '+55 (11) 98765-4321',
        whatsappMessage: 'Olá! Tenho uma dúvida.',
      });

      const footer = page.querySelector('footer');
      expect(text(footer)).toBe('Dúvidas? Fale com os noivos no WhatsApp.');
      const link = footer?.querySelector('a');
      expect(link?.getAttribute('href')).toBe(
        'https://wa.me/5511987654321?text=Ol%C3%A1!%20Tenho%20uma%20d%C3%BAvida.',
      );
      expect(text(link)).toBe('Fale com os noivos no WhatsApp');
    });

    it('coloca o rodapé fora do main, como landmark próprio', async () => {
      const page = await render({ whatsappNumber: '5511987654321' });

      expect(page.querySelector('main footer')).toBeNull();
      expect(page.querySelector('footer')).not.toBeNull();
    });
  });
});
