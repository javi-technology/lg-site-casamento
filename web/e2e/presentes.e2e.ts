import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  GIFTS,
  mockApi,
  mockMercadoPagoSdk,
  pixView,
  storeReservationKey,
  view,
} from './support/presentes';

// Teste de layout da lista de presentes e da página Presentear em navegador real, com a API e o
// SDK do Mercado Pago simulados. Larguras aprovadas pelo Ateliê; 720 px = 1440 px com zoom de
// 200%, e 320 px cobre o reflow a 400% de uma tela de 1280 px.
const WIDTHS = [320, 359, 360, 390, 720, 768, 1024, 1440];
const LIST = '/lista-de-presentes';
const GIVE = '/lista-de-presentes/pedido-de-ifood/presentear';

async function expectSoundLayout(page: Page, state: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `rolagem horizontal em "${state}"`).toBeLessThanOrEqual(0);

  const targets = await page.locator('a:visible, button:visible').evaluateAll((els) =>
    els.map((el) => {
      const box = el.getBoundingClientRect();
      return {
        name: (el.getAttribute('aria-label') ?? el.textContent).trim(),
        button: el.classList.contains('btn'),
        width: box.width,
        height: box.height,
      };
    }),
  );
  for (const target of targets) {
    const min = target.button ? 48 : 44;
    expect
      .soft(target.height, `altura de "${target.name}" em "${state}"`)
      .toBeGreaterThanOrEqual(min);
    expect
      .soft(target.width, `largura de "${target.name}" em "${state}"`)
      .toBeGreaterThanOrEqual(44);
  }

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.help}`),
    `axe em "${state}"`,
  ).toEqual([]);
}

async function fillDetails(page: Page): Promise<void> {
  await page.getByLabel('Seu nome').fill('Ana');
  await page.getByLabel('Mensagem para os noivos (opcional)').fill('Felicidades!');
  await page.getByLabel('E-mail').fill('ana@example.com');
  await page.getByRole('button', { name: 'Continuar para o pagamento' }).click();
}

for (const width of WIDTHS) {
  test(`em ${String(width)} px: lista e Presentear sem rolagem horizontal, com alvos de toque e axe`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockApi(page, { pay: { body: pixView() } });
    await mockMercadoPagoSdk(page);

    await page.goto(LIST);
    await expect(page.getByRole('heading', { level: 1, name: 'Lista de presentes' })).toBeVisible();
    await expect(page.locator('[data-testid="presente"]')).toHaveCount(GIFTS.length);
    await expectSoundLayout(page, 'lista');

    await page.getByRole('link', { name: /^Presentear: Um pedido de iFood/ }).click();
    await expect(page.getByRole('heading', { name: 'Seus dados' })).toBeVisible();
    await expectSoundLayout(page, 'seus dados');

    await fillDetails(page);
    await expect(
      page.getByRole('status').filter({ hasText: 'Formulário de pagamento carregado.' }),
    ).toBeAttached();
    await expectSoundLayout(page, 'pagamento');

    await page.getByRole('button', { name: /^Pagar R\$/ }).click();
    await expect(page.getByRole('heading', { name: 'Pague com Pix' })).toBeVisible();
    await expectSoundLayout(page, 'pix');
  });
}

/**
 * A frase do WhatsApp cabe no alerta: nada passa da borda e nenhum ponto final fica sozinho no
 * começo de uma linha (o ponto é comparado com o caractere visível anterior).
 */
async function expectWhatsappSentenceFits(alert: Locator) {
  const box = await alert.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  expect(box.scroll).toBeLessThanOrEqual(box.client);
  const orphans = await alert.evaluate((el) => {
    const found: string[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let prev: { node: Text; i: number } | null = null;
    const top = (node: Text, i: number) => {
      const range = document.createRange();
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      return Math.round(range.getBoundingClientRect().top);
    };
    for (
      let node = walker.nextNode() as Text | null;
      node;
      node = walker.nextNode() as Text | null
    ) {
      for (let i = 0; i < node.data.length; i++) {
        if (/\s/.test(node.data.charAt(i))) continue;
        if (
          node.data.charAt(i) === '.' &&
          prev &&
          Math.abs(top(node, i) - top(prev.node, prev.i)) > 12
        ) {
          found.push(node.data);
        }
        prev = { node, i };
      }
    }
    return found;
  });
  expect(orphans).toEqual([]);
}

test.describe('grade da lista', () => {
  for (const [width, columns] of [
    [320, 1],
    [639, 1],
    [640, 2],
    [1023, 2],
    [1024, 3],
    [1440, 3],
  ] as const) {
    test(`${String(columns)} coluna(s) em ${String(width)} px, com no máximo 72rem`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockApi(page);
      await page.goto(LIST);

      const cards = page.locator('[data-testid="presente"]');
      await expect(cards).toHaveCount(GIFTS.length);
      const boxes = await cards.evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect),
      );
      const firstRow = boxes.filter((b) => Math.abs(b.y - (boxes[0]?.y ?? 0)) < 1);
      expect(firstRow).toHaveLength(columns);
      const list = await page.locator('[data-testid="lista"]').boundingBox();
      expect(list?.width ?? 0).toBeLessThanOrEqual(72 * 16);
    });
  }

  test('cards da mesma linha têm a mesma altura e o botão alinhado à base', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page);
    await page.goto(LIST);

    const rows = await page.locator('[data-testid="presente"]').evaluateAll((els) =>
      els.map((el) => {
        const card = el.getBoundingClientRect();
        const action = el.querySelector('a.btn');
        return {
          y: card.y,
          height: card.height,
          bottom: card.bottom,
          actionBottom: action?.getBoundingClientRect().bottom ?? null,
        };
      }),
    );
    const firstRow = rows.slice(0, 3);
    for (const card of firstRow) expect(card.height).toBeCloseTo(firstRow[0]?.height ?? 0, 0);
    const actions = firstRow.map((c) => c.actionBottom).filter((b): b is number => b !== null);
    for (const bottom of actions) expect(bottom).toBeCloseTo(actions[0] ?? 0, 0);
  });

  test('sem cota (#24): os 20 presentes na ordem da issue, todos com "Presentear"', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await mockApi(page);
    await page.goto(LIST);

    const names = await page.locator('[data-testid="presente"] h2').allTextContents();
    expect(names.map((n) => n.trim())).toEqual(GIFTS.map((g) => g.name));
    const cards = page.locator('[data-testid="presente"]');
    await expect(cards.getByRole('link', { name: /^Presentear: / })).toHaveCount(GIFTS.length);
    await expect(page.getByText(/Já presenteado|Resta|Em pagamento por outra pessoa/)).toHaveCount(
      0,
    );
    await expect(page.getByRole('link', { name: 'Confirmar presença' })).toHaveCount(1);
  });

  test('as 20 ilustrações carregam, decorativas (alt vazio), 400×300 e lazy loading', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page);
    await page.goto(LIST);

    const images = page.locator('[data-testid="presente"] img');
    await expect(images).toHaveCount(GIFTS.length);
    for (let i = 0; i < GIFTS.length; i++) await images.nth(i).scrollIntoViewIfNeeded();
    const info = await images.evaluateAll((els) =>
      (els as HTMLImageElement[]).map((img) => ({
        src: img.getAttribute('src'),
        alt: img.alt,
        width: img.getAttribute('width'),
        height: img.getAttribute('height'),
        loading: img.getAttribute('loading'),
      })),
    );
    expect(info).toEqual(
      GIFTS.map((g) => ({
        src: g.imageUrl,
        alt: '',
        width: '400',
        height: '300',
        loading: 'lazy',
      })),
    );
    await expect
      .poll(() =>
        images.evaluateAll(
          (els) =>
            (els as HTMLImageElement[]).filter((img) => img.complete && img.naturalWidth > 0)
              .length,
        ),
      )
      .toBe(GIFTS.length);
  });

  test('em telas largas, "Confirmar presença" também aparece no cabeçalho', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page);
    await page.goto(LIST);

    await expect(
      page.getByRole('banner').getByRole('link', { name: 'Confirmar presença' }),
    ).toBeVisible();
  });
});

test.describe('estados da lista', () => {
  test('carregando', async ({ page }) => {
    await mockApi(page, { gifts: 'pending' });
    await page.goto(LIST);

    await expect(page.getByRole('status')).toHaveText('Carregando a lista…');
    await expectSoundLayout(page, 'carregando');
  });

  test('erro, com WhatsApp depois da segunda falha', async ({ page }) => {
    await mockApi(page, { gifts: 'error' });
    await page.goto(LIST);

    await expect(page.getByRole('alert')).toContainText(
      'Não foi possível carregar a lista. Tente de novo.',
    );
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(page.getByRole('alert')).toContainText('Não foi possível carregar a lista.');
    await expectSoundLayout(page, 'erro');
  });

  for (const width of [320, 360]) {
    test(`erro em ${String(width)} px: o link do WhatsApp leva o ponto final e nada estoura o alerta`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockApi(page, { gifts: 'error' });
      await page.goto(LIST);
      await page.getByRole('button', { name: 'Tentar de novo' }).click();
      const alert = page.getByRole('alert');
      await expect(alert.getByRole('link')).toHaveText('fale com os noivos no WhatsApp.');

      await expectWhatsappSentenceFits(alert);
    });
  }

  test('vazia', async ({ page }) => {
    await mockApi(page, { gifts: [] });
    await page.goto(LIST);

    await expect(page.getByText('A lista ainda não tem presentes.')).toBeVisible();
  });
});

test.describe('Presentear', () => {
  test('cartão aprovado mostra a confirmação com o foco no título', async ({ page }) => {
    await mockApi(page);
    await mockMercadoPagoSdk(page);
    await page.goto(GIVE);
    await fillDetails(page);

    await page.getByLabel('Cartão de crédito').check();
    await page.getByRole('button', { name: /^Pagar R\$/ }).click();

    const title = page.getByRole('heading', { name: 'Presente confirmado!' });
    await expect(title).toBeFocused();
    await expectSoundLayout(page, 'aprovado');
    await page.getByRole('link', { name: 'Voltar à lista' }).last().click();
    await expect(page).toHaveURL(/\/lista-de-presentes$/);
  });

  test('o Brick que não carrega mostra o alerta sem cobrança', async ({ page }) => {
    await mockApi(page);
    await mockMercadoPagoSdk(page, { fail: true });
    await page.goto(GIVE);
    await fillDetails(page);

    await expect(page.getByRole('alert')).toContainText(
      'Não foi possível abrir o pagamento. Nada foi cobrado. Tente de novo.',
    );
    await expectSoundLayout(page, 'brick com erro');
  });

  test('o alerta do Brick em 320 px: o link do WhatsApp leva o ponto final e nada estoura', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await mockApi(page);
    await mockMercadoPagoSdk(page, { fail: true });
    await page.goto(GIVE);
    await fillDetails(page);
    const alert = page.getByRole('alert').filter({ hasText: 'Não foi possível abrir o pagamento' });
    await expect(alert.getByRole('link')).toHaveText('fale com os noivos no WhatsApp.');

    await expectWhatsappSentenceFits(alert);
  });

  test('na lista, quem tem o próprio pagamento vê o seu estado e "Ver meu pagamento"', async ({
    page,
  }) => {
    await mockApi(page, { status: { body: view({ state: 'in_process' }) } });
    await page.goto(LIST);
    await storeReservationKey(page, 'robo-aspirador');
    await page.reload();

    const card = page.locator('[data-testid="presente"]', { hasText: 'Robô aspirador' });
    await expect(card.getByText('Seu pagamento está em análise.')).toBeVisible();
    await expect(
      card.getByRole('link', { name: 'Ver meu pagamento: Robô aspirador' }),
    ).toBeVisible();
    await expectSoundLayout(page, 'lista com pagamento próprio');
  });

  test('pagamento devolvido pelo Mercado Pago passa no layout e deixa presentear de novo', async ({
    page,
  }) => {
    await mockApi(page, { status: { body: view({ state: 'refunded' }) } });
    await page.goto(LIST);
    await storeReservationKey(page);
    await page.goto(GIVE);

    await expect(page.getByText('Seu pagamento foi devolvido pelo Mercado Pago.')).toBeVisible();
    await expectSoundLayout(page, 'devolvido');
    await page.getByRole('button', { name: 'Presentear de novo' }).click();
    await expect(page.getByRole('heading', { name: 'Seus dados' })).toBeVisible();
  });

  test('ao reabrir com pagamento em andamento, oferece continuar ou cancelar', async ({ page }) => {
    await mockApi(page, { status: { body: pixView() } });
    await page.goto(LIST);
    await storeReservationKey(page);
    await page.goto(GIVE);

    await expect(
      page.getByText('Você tem um pagamento em andamento para este presente.'),
    ).toBeVisible();
    await expectSoundLayout(page, 'reabrir');
    await page.getByRole('button', { name: 'Continuar pagando' }).click();
    await expect(page.getByRole('heading', { name: 'Pague com Pix' })).toBeVisible();
  });

  test('em análise e recusado passam no layout', async ({ page }) => {
    let result = view({ state: 'active', lastResult: 'rejected' });
    await mockApi(page, { pay: () => ({ body: result }) });
    await mockMercadoPagoSdk(page);
    await page.goto(GIVE);
    await fillDetails(page);
    await page.getByLabel('Cartão de crédito').check();
    await page.getByRole('button', { name: /^Pagar R\$/ }).click();

    await expect(
      page.getByRole('heading', { name: 'O pagamento não foi aprovado.' }),
    ).toBeFocused();
    await expectSoundLayout(page, 'recusado');

    result = view({ state: 'in_process' });
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await page.getByLabel('Cartão de crédito').check();
    await page.getByRole('button', { name: /^Pagar R\$/ }).click();
    await expect(page.getByText('Pagamento em análise. Não pague de novo.')).toBeVisible();
    await expectSoundLayout(page, 'em análise');
  });
});

test('todo elemento focável da lista mostra o anel de foco #1F3A8A de 3 px com afastamento de 3 px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await page.goto(LIST);
  await expect(page.locator('[data-testid="presente"]')).toHaveCount(GIFTS.length);
  const count = await page.locator('a:visible, button:visible').count();

  for (let i = 0; i < count; i++) {
    await page.keyboard.press('Tab');
    const ring = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const style = getComputedStyle(el);
      return {
        style: style.outlineStyle,
        width: style.outlineWidth,
        color: style.outlineColor,
        offset: style.outlineOffset,
      };
    });
    expect(ring, `foco no elemento ${String(i + 1)}`).toMatchObject({
      style: 'solid',
      width: '3px',
      color: 'rgb(31, 58, 138)',
      offset: '3px',
    });
  }
});
