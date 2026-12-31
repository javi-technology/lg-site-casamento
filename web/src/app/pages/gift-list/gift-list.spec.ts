import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ApiError, GiftApi, type PublicGift, type ReservationView } from '../../gifts/gift-api';
import { SITE_CONFIG, type SiteConfig } from '../../site-config.model';
import {
  PHOTO,
  PHOTO_ALT,
  TEST_CONFIG,
  deferred,
  gift,
  normalize,
  text,
  view,
} from '../../testing';
import { GiftListPage } from './gift-list';

describe('GiftListPage', () => {
  let listGifts: ReturnType<typeof vi.fn<() => Promise<PublicGift[]>>>;
  let status: ReturnType<typeof vi.fn<(key: string) => Promise<ReservationView>>>;

  async function render(config: SiteConfig = TEST_CONFIG) {
    TestBed.configureTestingModule({
      imports: [GiftListPage],
      providers: [
        provideRouter([]),
        { provide: GiftApi, useValue: { listGifts, status } },
        { provide: SITE_CONFIG, useValue: config },
      ],
    });
    const fixture = TestBed.createComponent(GiftListPage);
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r, 0));
    }
    fixture.detectChanges();
    return { fixture, page: fixture.nativeElement as HTMLElement };
  }

  const cards = (page: HTMLElement) => [...page.querySelectorAll('[data-testid="presente"]')];
  const names = (page: HTMLElement) => cards(page).map((c) => text(c.querySelector('h2')));

  beforeEach(() => {
    localStorage.clear();
    listGifts = vi.fn<() => Promise<PublicGift[]>>();
    status = vi.fn<(key: string) => Promise<ReservationView>>();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('cabeçalho e rodapé', () => {
    beforeEach(() => listGifts.mockResolvedValue([gift()]));

    it('tem "Voltar" para o convite e o h1 "Lista de presentes" com os nomes do casal', async () => {
      const { page } = await render();

      const back = page.querySelector('header a');
      expect(text(back)).toBe('Voltar');
      expect(back?.getAttribute('href')).toBe('/');
      expect(page.querySelectorAll('h1')).toHaveLength(1);
      expect(text(page.querySelector('h1'))).toBe('Lista de presentes');
      expect(text(page.querySelector('[data-testid="nomes-do-casal"]'))).toBe('Ana & Bruno');
    });

    it('sem nomes configurados, não mostra nomes', async () => {
      const { page } = await render({ ...TEST_CONFIG, coupleNames: '' });

      expect(page.querySelector('[data-testid="nomes-do-casal"]')).toBeNull();
    });

    it('tem "Confirmar presença" depois dos cards e no cabeçalho (só em telas largas)', async () => {
      const { page } = await render();

      const links = [...page.querySelectorAll('a')].filter((a) => text(a) === 'Confirmar presença');
      expect(links).toHaveLength(2);
      for (const link of links) expect(link.getAttribute('href')).toBe('/confirmar-presenca');
      expect(links[0]?.closest('header')?.className).toBeDefined();
      expect(links[0]?.className).toContain('lg:inline-flex');
      expect(links[0]?.className).toContain('hidden');
      const list = page.querySelector('ul[data-testid="lista"]');
      expect(
        list &&
          links[1] &&
          list.compareDocumentPosition(links[1]) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it('tem o WhatsApp dos noivos no rodapé', async () => {
      const { page } = await render();

      const link = page.querySelector('footer a');
      expect(text(link)).toBe('Fale com os noivos no WhatsApp');
      expect(link?.getAttribute('href')).toBe('https://wa.me/5511900000000');
    });
  });

  describe('cards', () => {
    it('mostra a ilustração 4:3 com alt descritivo, nome, preço e o botão com nome acessível', async () => {
      listGifts.mockResolvedValue([gift()]);
      const { page } = await render();

      const [card] = cards(page);
      const img = card?.querySelector('img');
      expect(img?.getAttribute('alt')).toBe(PHOTO_ALT);
      expect(img?.getAttribute('src')).toBe(PHOTO);
      expect(img?.getAttribute('width')).toBe('400');
      expect(img?.getAttribute('height')).toBe('300');
      expect(img?.getAttribute('loading')).toBe('lazy');
      expect(img?.className).toContain('aspect-[4/3]');
      expect(text(card?.querySelector('h2'))).toBe('Um pedido de iFood');
      expect(text(card?.querySelector('[data-testid="preco"]'))).toBe('R$ 100,00');
      const button = card?.querySelector('a.btn');
      expect(text(button)).toBe('Presentear');
      expect(normalize(button?.getAttribute('aria-label'))).toBe(
        'Presentear: Um pedido de iFood, R$ 100,00',
      );
      expect(button?.getAttribute('href')).toBe('/lista-de-presentes/pedido-de-ifood/presentear');
      expect(card?.querySelectorAll('a, button')).toHaveLength(1);
    });

    it('sem alt no catálogo, a imagem fica decorativa (alt vazio)', async () => {
      listGifts.mockResolvedValue([gift({ imageAlt: '' })]);
      const { page } = await render();

      expect(cards(page)[0]?.querySelector('img')?.getAttribute('alt')).toBe('');
    });

    it('sem cota (#24): nenhum texto de cota, "Já presenteado" nem foto apagada', async () => {
      listGifts.mockResolvedValue([gift(), gift({ id: 'robo-aspirador', name: 'Robô aspirador' })]);
      const { page } = await render();

      expect(page.querySelector('[data-testid="cota"]')).toBeNull();
      expect(page.querySelector('[data-testid="ja-presenteado"]')).toBeNull();
      expect(text(page)).not.toMatch(/Já presenteado|Resta|Em pagamento por outra pessoa/);
      expect(page.querySelector('img')?.className).not.toContain('grayscale');
      const buttons = [...page.querySelectorAll('[data-testid="presente"] a')].map((a) => text(a));
      expect(buttons).toEqual(['Presentear', 'Presentear']);
    });

    it('mostra os presentes na ordem do catálogo', async () => {
      listGifts.mockResolvedValue([
        gift({ id: 'b', name: 'Segundo' }),
        gift({ id: 'a', name: 'Primeiro' }),
      ]);
      const { page } = await render();

      expect(names(page)).toEqual(['Segundo', 'Primeiro']);
    });

    it('usa uma coluna, duas a partir de 640px e três a partir de 1024px, até 72rem', async () => {
      listGifts.mockResolvedValue([gift()]);
      const { page } = await render();

      const list = page.querySelector('ul[data-testid="lista"]');
      expect(list?.className).toContain('grid-cols-1');
      expect(list?.className).toContain('sm:grid-cols-2');
      expect(list?.className).toContain('lg:grid-cols-3');
      expect(page.querySelector('main')?.className).toContain('max-w-[72rem]');
    });
  });

  describe('estados', () => {
    it('carregando: cards vazios e "Carregando a lista…" em role=status', async () => {
      listGifts.mockReturnValue(deferred<PublicGift[]>().promise);
      const { page } = await render();

      expect(text(page.querySelector('[role="status"]'))).toBe('Carregando a lista…');
      const skeleton = page.querySelector('[data-testid="esqueleto"]');
      expect(skeleton?.getAttribute('aria-hidden')).toBe('true');
      expect(skeleton?.children.length).toBeGreaterThan(0);
    });

    it('erro: alerta com "Tentar de novo"; o WhatsApp só aparece depois da segunda falha', async () => {
      listGifts.mockRejectedValue(new ApiError(0, 'network'));
      const { fixture, page } = await render();

      const alert = page.querySelector('[role="alert"]');
      expect(text(alert?.querySelector('p'))).toBe(
        'Não foi possível carregar a lista. Tente de novo.',
      );
      expect(alert?.querySelector('a')).toBeNull();

      (alert?.querySelector('button') as HTMLButtonElement).click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(listGifts).toHaveBeenCalledTimes(2);
      const again = page.querySelector('[role="alert"]');
      expect(text(again?.querySelector('a'))).toBe('Fale com os noivos no WhatsApp');
    });

    it('tentar de novo com sucesso mostra a lista', async () => {
      listGifts.mockRejectedValueOnce(new ApiError(0, 'network')).mockResolvedValue([gift()]);
      const { fixture, page } = await render();

      (page.querySelector('[role="alert"] button') as HTMLButtonElement).click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(page.querySelector('[role="alert"]')).toBeNull();
      expect(cards(page)).toHaveLength(1);
    });

    it('vazia: "A lista ainda não tem presentes."', async () => {
      listGifts.mockResolvedValue([]);
      const { page } = await render();

      expect(text(page.querySelector('[data-testid="vazia"]'))).toBe(
        'A lista ainda não tem presentes.',
      );
    });
  });

  describe('ao voltar à aba', () => {
    async function settle(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
      for (let i = 0; i < 3; i++) {
        await fixture.whenStable();
        await new Promise((r) => setTimeout(r, 0));
        fixture.detectChanges();
      }
    }

    function showTab() {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    }

    it('atualiza a lista sem anunciar', async () => {
      listGifts.mockResolvedValueOnce([gift()]);
      const { fixture, page } = await render();
      listGifts.mockResolvedValueOnce([gift(), gift({ id: 'novo', name: 'Presente novo' })]);

      showTab();
      await settle(fixture);

      expect(listGifts).toHaveBeenCalledTimes(2);
      expect(names(page)).toEqual(['Um pedido de iFood', 'Presente novo']);
      expect(page.querySelector('[role="status"]')).toBeNull();
    });

    it('se a atualização falha, mantém a lista que já estava na tela', async () => {
      listGifts.mockResolvedValueOnce([gift()]);
      const { fixture, page } = await render();
      listGifts.mockRejectedValueOnce(new ApiError(0, 'network'));

      showTab();
      await settle(fixture);

      expect(cards(page)).toHaveLength(1);
      expect(page.querySelector('[role="alert"]')).toBeNull();
    });
  });
  describe('pagamento próprio neste aparelho', () => {
    const KEY = '0b6f8a3e-6a0c-4a8e-9a65-1f0d7e1d2c3a';

    function storeKey(giftId = 'pedido-de-ifood', key = KEY) {
      localStorage.setItem(
        'lg-presentes-reservas',
        JSON.stringify({ [giftId]: { key, savedAt: Date.now() } }),
      );
    }

    const own = (page: HTMLElement) => text(page.querySelector('[data-testid="minha-reserva"]'));
    const links = (page: HTMLElement) =>
      [...page.querySelectorAll('[data-testid="presente"] a')].map((a) => text(a));

    it.each([
      ['in_process', 'Seu pagamento está em análise.'],
      ['active', 'Seu pagamento está em andamento.'],
      ['pix_pending', 'Seu pagamento está em andamento.'],
      ['processing', 'Seu pagamento está em andamento.'],
    ] as const)(
      'em andamento (%s): "%s" e "Ver meu pagamento" no lugar de "Presentear"',
      async (state, expected) => {
        storeKey();
        listGifts.mockResolvedValue([gift(), gift({ id: 'robo-aspirador', name: 'Robô' })]);
        status.mockResolvedValue(view({ state }));
        const { page } = await render();

        expect(status).toHaveBeenCalledTimes(1);
        expect(status).toHaveBeenCalledWith(KEY);
        expect(own(page)).toBe(expected);
        const link = cards(page)[0]?.querySelector('a');
        expect(text(link)).toBe('Ver meu pagamento');
        expect(link?.getAttribute('href')).toBe('/lista-de-presentes/pedido-de-ifood/presentear');
        expect(link?.getAttribute('aria-label')).toBe('Ver meu pagamento: Um pedido de iFood');
        expect(links(page)).toEqual(['Ver meu pagamento', 'Presentear']);
      },
    );

    it.each([
      ['approved', 'Seu presente foi confirmado.'],
      ['refunded', 'Seu pagamento foi devolvido pelo Mercado Pago.'],
    ] as const)(
      '%s: a linha e o "Presentear" de volta, para presentear de novo',
      async (state, line) => {
        storeKey();
        listGifts.mockResolvedValue([gift()]);
        status.mockResolvedValue(view({ state }));
        const { page } = await render();

        expect(own(page)).toBe(line);
        expect(links(page)).toEqual(['Presentear']);
      },
    );

    it('pedido cancelado não muda o card', async () => {
      storeKey();
      listGifts.mockResolvedValue([gift()]);
      status.mockResolvedValue(view({ state: 'cancelled' }));
      const { page } = await render();

      expect(page.querySelector('[data-testid="minha-reserva"]')).toBeNull();
      expect(links(page)).toEqual(['Presentear']);
    });

    it('"Ver meu pagamento" tem nome acessível único por card', async () => {
      localStorage.setItem(
        'lg-presentes-reservas',
        JSON.stringify({
          'pedido-de-ifood': { key: KEY, savedAt: Date.now() },
          'robo-aspirador': { key: 'f1e2d3c4-b5a6-4978-8a9b-0c1d2e3f4a5b', savedAt: Date.now() },
        }),
      );
      listGifts.mockResolvedValue([gift(), gift({ id: 'robo-aspirador', name: 'Robô aspirador' })]);
      status.mockResolvedValue(view({ state: 'in_process' }));
      const { page } = await render();

      const labels = [...page.querySelectorAll('[data-testid="presente"] a')].map((a) =>
        a.getAttribute('aria-label'),
      );
      expect(labels).toEqual([
        'Ver meu pagamento: Um pedido de iFood',
        'Ver meu pagamento: Robô aspirador',
      ]);
    });

    it('se o servidor não conhece a chave ou falha, o card fica como sempre', async () => {
      storeKey();
      listGifts.mockResolvedValue([gift()]);
      status.mockRejectedValue(new ApiError(404, 'reservation_not_found'));
      const { page } = await render();

      expect(page.querySelector('[data-testid="minha-reserva"]')).toBeNull();
      expect(links(page)).toEqual(['Presentear']);
    });

    it('sem chave guardada, não consulta pagamento nenhum', async () => {
      listGifts.mockResolvedValue([gift()]);
      await render();

      expect(status).not.toHaveBeenCalled();
    });

    it('ignora chave de presente que não está na lista', async () => {
      storeKey('sumiu');
      listGifts.mockResolvedValue([gift()]);
      await render();

      expect(status).not.toHaveBeenCalled();
    });

    it('sem localStorage, a lista funciona normalmente', async () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new DOMException('bloqueado', 'SecurityError');
      });
      listGifts.mockResolvedValue([gift()]);
      const { page } = await render();

      expect(cards(page)).toHaveLength(1);
      expect(links(page)).toEqual(['Presentear']);
      expect(status).not.toHaveBeenCalled();
    });

    it('ao voltar à aba, atualiza também o estado do próprio pagamento', async () => {
      storeKey();
      listGifts.mockResolvedValue([gift()]);
      status.mockResolvedValueOnce(view({ state: 'in_process' }));
      const { fixture, page } = await render();
      status.mockResolvedValueOnce(view({ state: 'approved' }));

      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
      for (let i = 0; i < 3; i++) {
        await fixture.whenStable();
        await new Promise((r) => setTimeout(r, 0));
        fixture.detectChanges();
      }

      expect(own(page)).toBe('Seu presente foi confirmado.');
      expect(links(page)).toEqual(['Presentear']);
    });
  });
});
