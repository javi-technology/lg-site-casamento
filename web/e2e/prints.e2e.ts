import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  mockApi,
  mockMercadoPagoSdk,
  pixView,
  storeReservationKey,
  view,
  type Scenario,
} from './support/presentes';

// Prints dos estados da lista e da página Presentear para revisão do Ateliê. Só roda com
// PRINTS_DIR definido (ex.: PRINTS_DIR=~/orca/qa/lg-24 npm run e2e -w web --
// --project=exemplo prints). Não faz parte do teste de layout. Celular: 320, 360 e 390 px;
// desktop: 1440 px.
const dir = process.env['PRINTS_DIR'];
const LIST = '/lista-de-presentes';
const GIVE = '/lista-de-presentes/pedido-de-ifood/presentear';

test.skip(!dir, 'defina PRINTS_DIR para gerar os prints');

async function shot(page: Page, name: string, width: number) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${dir ?? '.'}/${name}-${String(width)}.png`, fullPage: true });
}

/** Rola até a foto lazy do card e espera ela carregar antes do print. */
async function photoLoaded(card: Locator) {
  const img = card.locator('img');
  await img.scrollIntoViewIfNeeded();
  await expect
    .poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
}

async function fill(page: Page) {
  await page.getByLabel('Seu nome').fill('Ana');
  await page.getByLabel('Mensagem para os noivos (opcional)').fill('Felicidades!');
  await page.getByLabel('E-mail').fill('ana@example.com');
  await page.getByRole('button', { name: 'Continuar para o pagamento' }).click();
}

async function payWith(page: Page, method: 'Pix' | 'Cartão de crédito') {
  await page.getByLabel(method).check();
  await page.getByRole('button', { name: /^Pagar R\$/ }).click();
}

async function atPayment(page: Page, scenario: Scenario = {}) {
  await mockApi(page, scenario);
  await mockMercadoPagoSdk(page);
  await page.goto(GIVE);
  await fill(page);
  await expect(page.locator('[data-testid="brick-falso"]')).toBeVisible();
}

for (const width of [320, 360, 390, 1440]) {
  test.describe(`prints em ${String(width)} px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
    });

    test('lista e cards sem cota', async ({ page }) => {
      await mockApi(page);
      await page.goto(LIST);
      await expect(page.locator('[data-testid="presente"]')).toHaveCount(20);
      // As fotos têm loading="lazy": rola até cada uma e espera todas carregarem antes do print.
      const images = page.locator('[data-testid="presente"] img');
      for (let i = 0; i < 20; i++) await images.nth(i).scrollIntoViewIfNeeded();
      await expect
        .poll(() =>
          images.evaluateAll(
            (els) => (els as HTMLImageElement[]).filter((img) => img.naturalWidth > 0).length,
          ),
        )
        .toBe(20);
      await page.evaluate(() => {
        window.scrollTo(0, 0);
      });
      await shot(page, 'lista', width);
      await page.setViewportSize({ width, height: 900 });
      await page.screenshot({ path: `${dir ?? '.'}/lista-topo-${String(width)}.png` });
      await page
        .locator('[data-testid="presente"]')
        .first()
        .screenshot({ path: `${dir ?? '.'}/card-${String(width)}.png` });
      await page
        .locator('[data-testid="presente"]', { hasText: 'Pet sitter' })
        .screenshot({ path: `${dir ?? '.'}/card-nome-longo-${String(width)}.png` });
    });

    test('carregando', async ({ page }) => {
      await mockApi(page, { gifts: 'pending' });
      await page.goto(LIST);
      await expect(page.getByText('Carregando a lista…')).toBeVisible();
      await shot(page, 'carregando', width);
    });

    test('erro', async ({ page }) => {
      await mockApi(page, { gifts: 'error' });
      await page.goto(LIST);
      await page.getByRole('button', { name: 'Tentar de novo' }).click();
      await expect(page.getByRole('alert').getByRole('link')).toBeVisible();
      await shot(page, 'erro', width);
    });

    test('Presentear: o Brick não carrega', async ({ page }) => {
      await mockApi(page);
      await mockMercadoPagoSdk(page, { fail: true });
      await page.goto(GIVE);
      await fill(page);
      await expect(
        page.getByRole('alert').filter({ hasText: 'Não foi possível abrir o pagamento' }),
      ).toBeVisible();
      await shot(page, 'brick-erro', width);
    });

    test('Presentear: seus dados, com erro de campo', async ({ page }) => {
      await mockApi(page);
      await page.goto(GIVE);
      await page.getByRole('button', { name: 'Continuar para o pagamento' }).click();
      await shot(page, 'presentear-dados-erro', width);
    });

    test('Presentear com Pix e com cartão', async ({ page }) => {
      await atPayment(page);
      await shot(page, 'presentear-pix', width);
      await page.getByLabel('Cartão de crédito').check();
      await shot(page, 'presentear-cartao', width);
    });

    test('painel do Pix', async ({ page }) => {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await atPayment(page, { pay: { body: pixView() }, status: { body: pixView() } });
      await payWith(page, 'Pix');
      await page.getByRole('button', { name: 'Copiar código' }).click();
      await shot(page, 'pix-qr', width);
    });

    test('aprovado', async ({ page }) => {
      await atPayment(page);
      await payWith(page, 'Cartão de crédito');
      await expect(page.getByRole('heading', { name: 'Presente confirmado!' })).toBeVisible();
      await shot(page, 'aprovado', width);
    });

    test('recusado', async ({ page }) => {
      await atPayment(page, { pay: { body: view({ lastResult: 'rejected' }) } });
      await payWith(page, 'Cartão de crédito');
      await expect(
        page.getByRole('heading', { name: 'O pagamento não foi aprovado.' }),
      ).toBeVisible();
      await shot(page, 'recusado', width);
    });

    test('em análise', async ({ page }) => {
      await atPayment(page, { pay: { body: view({ state: 'in_process' }) } });
      await payWith(page, 'Cartão de crédito');
      await expect(page.getByText('Pagamento em análise.')).toBeVisible();
      await shot(page, 'em-analise', width);
    });

    test('sem confirmação (falha de rede)', async ({ page }) => {
      await atPayment(page, {
        pay: { status: 503, body: { error: 'internal' } },
        status: { body: view({ state: 'processing' }) },
      });
      await page.route('**/api/pagamentos', (route) => route.abort());
      await payWith(page, 'Cartão de crédito');
      await expect(
        page.getByText('Não conseguimos confirmar se o pagamento foi feito.'),
      ).toBeVisible();
      await shot(page, 'sem-confirmacao', width);
    });

    test('pagamento devolvido pelo Mercado Pago', async ({ page }) => {
      await mockApi(page, { status: { body: view({ state: 'refunded' }) } });
      await page.goto(LIST);
      await storeReservationKey(page);
      await page.goto(GIVE);
      await expect(page.getByText('Seu pagamento foi devolvido pelo Mercado Pago.')).toBeVisible();
      await shot(page, 'devolvido', width);
    });

    for (const [state, name, line] of [
      ['in_process', 'card-meu-pagamento-em-analise', 'Seu pagamento está em análise.'],
      ['pix_pending', 'card-meu-pagamento-em-andamento', 'Seu pagamento está em andamento.'],
      ['approved', 'card-meu-presente-confirmado', 'Seu presente foi confirmado.'],
      [
        'refunded',
        'card-meu-pagamento-devolvido',
        'Seu pagamento foi devolvido pelo Mercado Pago.',
      ],
    ] as const) {
      test(`card com o próprio pagamento: ${state}`, async ({ page }) => {
        await mockApi(page, { status: { body: view({ state }) } });
        await page.goto(LIST);
        await storeReservationKey(page, 'robo-aspirador');
        await page.reload();
        const card = page.locator('[data-testid="presente"]', { hasText: 'Robô aspirador' });
        await expect(card.getByText(line)).toBeVisible();
        await photoLoaded(card);
        await card.screenshot({ path: `${dir ?? '.'}/${name}-${String(width)}.png` });
      });
    }

    test('reabrir com a análise recusada', async ({ page }) => {
      await mockApi(page, { status: { body: view({ state: 'active', lastResult: 'rejected' }) } });
      await page.goto(LIST);
      await storeReservationKey(page);
      await page.goto(GIVE);
      await expect(
        page.getByRole('heading', { name: 'O pagamento não foi aprovado.' }),
      ).toBeVisible();
      await shot(page, 'analise-recusada', width);
    });

    test('reabrir com pagamento em andamento', async ({ page }) => {
      await mockApi(page, { status: { body: pixView() } });
      await page.goto(LIST);
      await storeReservationKey(page);
      await page.goto(GIVE);
      await expect(page.getByText('Você tem um pagamento em andamento')).toBeVisible();
      await shot(page, 'reabrir', width);
    });
  });
}
