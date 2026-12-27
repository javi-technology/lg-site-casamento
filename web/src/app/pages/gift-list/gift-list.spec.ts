import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ApiError, GiftApi, type PublicGift, type ReservationView } from '../../gifts/gift-api';
import { SITE_CONFIG, type SiteConfig } from '../../site-config.model';
import { TEST_CONFIG, deferred, gift, normalize, text, view } from '../../testing';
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
    it('mostra foto 4:3 decorativa, nome, preço e o botão com nome acessível', async () => {
      listGifts.mockResolvedValue([gift()]);
      const { page } = await render();

      const [card] = cards(page);
      const img = card?.querySelector('img');
      expect(img?.getAttribute('alt')).toBe('');
      expect(img?.getAttribute('src')).toBe('/presentes-exemplo/tacas.svg');
      expect(img?.className).toContain('aspect-[4/3]');
      expect(text(card?.querySelector('h2'))).toBe('Par de taças');
      expect(text(card?.querySelector('[data-testid="preco"]'))).toBe('R$ 120,00');
      const button = card?.querySelector('a.btn');
      expect(text(button)).toBe('Presentear');
      expect(normalize(button?.getAttribute('aria-label'))).toBe(
        'Presentear: Par de taças, R$ 120,00',
      );
      expect(button?.getAttribute('href')).toBe('/lista-de-presentes/tacas/presentear');
      expect(card?.querySelectorAll('a, button')).toHaveLength(1);
    });

    it.each([
      ['cota única', { quantityTotal: 1, quantityAvailable: 1 }, ''],
      ['várias livres', { quantityTotal: 5, quantityAvailable: 3 }, 'Restam 3 de 5'],
      ['uma livre', { quantityTotal: 5, quantityAvailable: 1 }, 'Resta 1'],
    ])('texto de cota com %s', async (_caso, over, expected) => {
      listGifts.mockResolvedValue([gift(over)]);
      const { page } = await render();

      expect(text(page.querySelector('[data-testid="cota"]'))).toBe(expected);
    });

    it('com tudo em pagamento por outra pessoa: aviso sem botão', async () => {
      listGifts.mockResolvedValue([
        gift({ quantityTotal: 2, quantityAvailable: 0, status: 'reserved' }),
      ]);
      const { page } = await render();

      expect(text(page.querySelector('[data-testid="cota"]'))).toBe(
        'Em pagamento por outra pessoa. Se o pagamento não sair, o presente volta a ficar disponível. Volte mais tarde.',
      );
      expect(page.querySelector('[data-testid="presente"] a')).toBeNull();
    });

    it('esgotado: "Já presenteado" com ícone no lugar do botão, e vai para o fim', async () => {
      listGifts.mockResolvedValue([
        gift({ id: 'tacas', name: 'Par de taças', quantityAvailable: 0, status: 'sold_out' }),
        gift({ id: 'xicaras', name: 'Jogo de xícaras' }),
      ]);
      const { page } = await render();

      expect(names(page)).toEqual(['Jogo de xícaras', 'Par de taças']);
      const soldOut = cards(page)[1];
      expect(soldOut?.querySelector('a, button')).toBeNull();
      const label = soldOut?.querySelector('[data-testid="ja-presenteado"]');
      expect(text(label)).toBe('Já presenteado');
      expect(label?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
      expect(soldOut?.querySelector('img')?.className).toContain('grayscale');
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

    it('atualiza as cotas sem mudar a ordem nem anunciar', async () => {
      listGifts.mockResolvedValueOnce([
        gift({ id: 'tacas', name: 'Par de taças', quantityTotal: 5, quantityAvailable: 3 }),
        gift({ id: 'xicaras', name: 'Jogo de xícaras' }),
      ]);
      const { fixture, page } = await render();
      listGifts.mockResolvedValueOnce([
        gift({
          id: 'tacas',
          name: 'Par de taças',
          quantityTotal: 5,
          quantityAvailable: 0,
          status: 'sold_out',
        }),
        gift({ id: 'xicaras', name: 'Jogo de xícaras' }),
      ]);

      showTab();
      await settle(fixture);

      expect(listGifts).toHaveBeenCalledTimes(2);
      expect(names(page)).toEqual(['Par de taças', 'Jogo de xícaras']);
      expect(text(cards(page)[0]?.querySelector('[data-testid="ja-presenteado"]'))).toBe(
        'Já presenteado',
      );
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
  describe('reserva própria neste aparelho', () => {
    const KEY = '0b6f8a3e-6a0c-4a8e-9a65-1f0d7e1d2c3a';
    const OTHER_TEXT =
      'Em pagamento por outra pessoa. Se o pagamento não sair, o presente volta a ficar disponível. Volte mais tarde.';

    function storeKey(giftId = 'tacas', key = KEY) {
      localStorage.setItem(
        'lg-presentes-reservas',
        JSON.stringify({ [giftId]: { key, savedAt: Date.now() } }),
      );
    }

    const reserved = () =>
      gift({ id: 'tacas', name: 'Par de taças', quantityAvailable: 0, status: 'reserved' });

    it('mostra "Seu pagamento está em análise." no lugar de "Em pagamento por outra pessoa"', async () => {
      storeKey();
      listGifts.mockResolvedValue([reserved(), gift({ id: 'xicaras', name: 'Jogo de xícaras' })]);
      status.mockResolvedValue(view({ state: 'in_process', expiresAt: null }));
      const { page } = await render();

      expect(status).toHaveBeenCalledTimes(1);
      expect(status).toHaveBeenCalledWith(KEY);
      const card = cards(page)[0];
      expect(text(card?.querySelector('[data-testid="cota"]'))).toBe(
        'Seu pagamento está em análise.',
      );
      expect(text(page)).not.toContain('Em pagamento por outra pessoa');
      const link = card?.querySelector('a');
      expect(text(link)).toBe('Ver meu pagamento');
      expect(link?.getAttribute('href')).toBe('/lista-de-presentes/tacas/presentear');
      expect(link?.getAttribute('aria-label')).toBe('Ver meu pagamento: Par de taças');
    });

    it.each([
      ['active', 'Seu pagamento está em andamento.'],
      ['pix_pending', 'Seu pagamento está em andamento.'],
      ['processing', 'Seu pagamento está em andamento.'],
      ['refund', 'Seu pagamento será devolvido.'],
    ] as const)('estado %s: "%s"', async (state, expected) => {
      storeKey();
      listGifts.mockResolvedValue([reserved()]);
      status.mockResolvedValue(view({ state }));
      const { page } = await render();

      expect(text(page.querySelector('[data-testid="cota"]'))).toBe(expected);
    });

    it('reserva que já acabou (vencida ou cancelada) não muda o card', async () => {
      storeKey();
      listGifts.mockResolvedValue([reserved()]);
      status.mockResolvedValue(view({ state: 'expired' }));
      const { page } = await render();

      expect(text(page.querySelector('[data-testid="cota"]'))).toBe(OTHER_TEXT);
      expect(page.querySelector('[data-testid="presente"] a')).toBeNull();
    });

    it.each([
      ['in_process', 'Seu pagamento está em análise.'],
      ['active', 'Seu pagamento está em andamento.'],
      ['pix_pending', 'Seu pagamento está em andamento.'],
      ['processing', 'Seu pagamento está em andamento.'],
      ['refund', 'Seu pagamento será devolvido.'],
    ] as const)(
      'com unidades livres e estado %s: troca "Presentear" por "Ver meu pagamento"',
      async (state, expected) => {
        storeKey();
        listGifts.mockResolvedValue([gift({ quantityTotal: 3, quantityAvailable: 2 })]);
        status.mockResolvedValue(view({ state }));
        const { page } = await render();

        expect(text(page.querySelector('[data-testid="cota"]'))).toBe(expected);
        const links = [...page.querySelectorAll('[data-testid="presente"] a')].map((a) => text(a));
        expect(links).toEqual(['Ver meu pagamento']);
      },
    );

    it('confirmado com unidades livres: a linha, depois a cota e o "Presentear" normais', async () => {
      storeKey();
      listGifts.mockResolvedValue([gift({ quantityTotal: 3, quantityAvailable: 2 })]);
      status.mockResolvedValue(view({ state: 'approved' }));
      const { page } = await render();

      const own = page.querySelector('[data-testid="minha-reserva"]');
      const quota = page.querySelector('[data-testid="cota"]');
      expect(text(own)).toBe('Seu presente foi confirmado.');
      expect(text(quota)).toBe('Restam 2 de 3');
      expect(own?.nextElementSibling).toBe(quota);
      const links = [...page.querySelectorAll('[data-testid="presente"] a')].map((a) => text(a));
      expect(links).toEqual(['Presentear']);
    });

    it('confirmado e esgotado: a linha e o "Já presenteado" normal, sem "Ver meu pagamento"', async () => {
      storeKey();
      listGifts.mockResolvedValue([gift({ quantityAvailable: 0, status: 'sold_out' })]);
      status.mockResolvedValue(view({ state: 'approved' }));
      const { page } = await render();

      expect(text(page.querySelector('[data-testid="minha-reserva"]'))).toBe(
        'Seu presente foi confirmado.',
      );
      expect(text(page.querySelector('[data-testid="ja-presenteado"]'))).toBe('Já presenteado');
      expect(page.querySelector('[data-testid="presente"] a')).toBeNull();
    });

    it('"Ver meu pagamento" tem nome acessível único por card', async () => {
      localStorage.setItem(
        'lg-presentes-reservas',
        JSON.stringify({
          tacas: { key: KEY, savedAt: Date.now() },
          xicaras: { key: 'f1e2d3c4-b5a6-4978-8a9b-0c1d2e3f4a5b', savedAt: Date.now() },
        }),
      );
      listGifts.mockResolvedValue([
        reserved(),
        gift({ id: 'xicaras', name: 'Jogo de xícaras', quantityAvailable: 0, status: 'reserved' }),
      ]);
      status.mockResolvedValue(view({ state: 'in_process', expiresAt: null }));
      const { page } = await render();

      const labels = [...page.querySelectorAll('[data-testid="presente"] a')].map((a) =>
        a.getAttribute('aria-label'),
      );
      expect(labels).toEqual([
        'Ver meu pagamento: Par de taças',
        'Ver meu pagamento: Jogo de xícaras',
      ]);
    });

    it('se o servidor não conhece a chave ou falha, o card fica como sempre', async () => {
      storeKey();
      listGifts.mockResolvedValue([reserved()]);
      status.mockRejectedValue(new ApiError(404, 'reservation_not_found'));
      const { page } = await render();

      expect(text(page.querySelector('[data-testid="cota"]'))).toBe(OTHER_TEXT);
    });

    it('sem chave guardada, não consulta reserva nenhuma', async () => {
      listGifts.mockResolvedValue([reserved()]);
      await render();

      expect(status).not.toHaveBeenCalled();
    });

    it('ignora chave de presente que não está na lista', async () => {
      storeKey('sumiu');
      listGifts.mockResolvedValue([reserved()]);
      await render();

      expect(status).not.toHaveBeenCalled();
    });

    it('sem localStorage, a lista funciona normalmente', async () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new DOMException('bloqueado', 'SecurityError');
      });
      listGifts.mockResolvedValue([reserved()]);
      const { page } = await render();

      expect(cards(page)).toHaveLength(1);
      expect(text(page.querySelector('[data-testid="cota"]'))).toBe(OTHER_TEXT);
      expect(status).not.toHaveBeenCalled();
    });

    it('ao voltar à aba, atualiza também o estado da própria reserva', async () => {
      storeKey();
      listGifts.mockResolvedValue([reserved()]);
      status.mockResolvedValueOnce(view({ state: 'in_process', expiresAt: null }));
      const { fixture, page } = await render();
      status.mockResolvedValueOnce(view({ state: 'approved' }));

      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
      for (let i = 0; i < 3; i++) {
        await fixture.whenStable();
        await new Promise((r) => setTimeout(r, 0));
        fixture.detectChanges();
      }

      expect(text(page.querySelector('[data-testid="minha-reserva"]'))).toBe(
        'Seu presente foi confirmado.',
      );
    });
  });
});
