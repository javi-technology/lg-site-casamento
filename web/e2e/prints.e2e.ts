import { expect, type Page, test } from '@playwright/test';
import {
  mockApi,
  mockMercadoPagoSdk,
  pixView,
  storeReservationKey,
  view,
  type Scenario,
} from './support/presentes';

// Prints dos estados da lista e da página Presentear para revisão do Ateliê. Só roda com
// PRINTS_DIR definido (ex.: PRINTS_DIR=~/orca/qa/lg-site-casamento-6 npm run e2e -w web --
// --project=exemplo prints). Não faz parte do teste de layout.
const dir = process.env['PRINTS_DIR'];
const LIST = '/lista-de-presentes';
const GIVE = '/lista-de-presentes/par-de-tacas/presentear';

test.skip(!dir, 'defina PRINTS_DIR para gerar os prints');

async function shot(page: Page, name: string, width: number) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${dir ?? '.'}/${name}-${String(width)}.png`, fullPage: true });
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

for (const width of [320, 360, 1440]) {
  test.describe(`prints em ${String(width)} px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
    });

    test('lista, cota e já presenteado', async ({ page }) => {
      await mockApi(page);
      await page.goto(LIST);
      await expect(page.locator('[data-testid="presente"]').first()).toBeVisible();
      await shot(page, 'lista', width);
      await page
        .locator('[data-testid="presente"]')
        .nth(1)
        .screenshot({
          path: `${dir ?? '.'}/cota-${String(width)}.png`,
        });
      await page
        .locator('[data-testid="presente"]')
        .last()
        .screenshot({
          path: `${dir ?? '.'}/ja-presenteado-${String(width)}.png`,
        });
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

    test('contador com aviso dos 5 minutos', async ({ page }) => {
      await atPayment(page, { reserve: { body: view({}, 5) } });
      await expect(page.getByRole('status').filter({ hasText: 'Faltam 5 minutos' })).toBeAttached();
      await page.locator('[data-testid="resumo"]').screenshot({
        path: `${dir ?? '.'}/contador-${String(width)}.png`,
      });
    });

    test('painel do Pix', async ({ page }) => {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await atPayment(page, { pay: { body: pixView() }, status: { body: pixView() } });
      await payWith(page, 'Pix');
      await page.getByRole('button', { name: 'Copiar código' }).click();
      await shot(page, 'pix-qr', width);
    });

    test('expirado', async ({ page }) => {
      await atPayment(page, {
        reserve: { body: view({}, 0.05) },
        status: { body: view({ state: 'expired', expiresAt: null }) },
      });
      await expect(page.getByText('O tempo da reserva acabou. Nada foi cobrado.')).toBeVisible();
      await shot(page, 'expirado', width);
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
      await atPayment(page, { pay: { body: view({ state: 'in_process', expiresAt: null }) } });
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

    test('esgotado e reservado por outra pessoa', async ({ page }) => {
      await mockApi(page, { reserve: { status: 409, body: { error: 'sold_out' } } });
      await page.goto(GIVE);
      await fill(page);
      await expect(page.getByText('Este presente acabou de ser escolhido')).toBeVisible();
      await shot(page, 'esgotado', width);

      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await mockApi(page, { reserve: { status: 409, body: { error: 'reserved_by_other' } } });
      await page.goto(GIVE);
      await fill(page);
      await expect(page.getByText('Alguém está pagando por este presente agora.')).toBeVisible();
      await shot(page, 'reservado-por-outra-pessoa', width);
    });

    test('estorno do Pix pago tarde', async ({ page }) => {
      await atPayment(page, { pay: { body: view({ state: 'refund', expiresAt: null }) } });
      await payWith(page, 'Pix');
      await expect(page.getByText('Vamos devolver o valor')).toBeVisible();
      await shot(page, 'estorno', width);
    });

    test('lista com a própria reserva em análise', async ({ page }) => {
      await mockApi(page, { status: { body: view({ state: 'in_process', expiresAt: null }) } });
      await page.goto(LIST);
      await storeReservationKey(page, 'cafeteira');
      await page.reload();
      const card = page.locator('[data-testid="presente"]', { hasText: 'Cafeteira' });
      await expect(card.getByText('Seu pagamento está em análise.')).toBeVisible();
      await card.screenshot({ path: `${dir ?? '.'}/lista-minha-reserva-${String(width)}.png` });
    });

    test('lista com o próprio presente confirmado e unidades livres', async ({ page }) => {
      await mockApi(page, { status: { body: view({ state: 'approved' }) } });
      await page.goto(LIST);
      await storeReservationKey(page, 'jogo-de-xicaras');
      await page.reload();
      const card = page.locator('[data-testid="presente"]', { hasText: 'Jogo de xícaras' });
      await expect(card.getByText('Seu presente foi confirmado.')).toBeVisible();
      await card.screenshot({ path: `${dir ?? '.'}/lista-confirmado-${String(width)}.png` });
    });

    test('reabrir com a análise recusada', async ({ page }) => {
      await mockApi(page, { status: { body: view({ state: 'expired', lastResult: 'rejected' }) } });
      await page.goto(LIST);
      await storeReservationKey(page);
      await page.goto(GIVE);
      await expect(page.getByText('O pagamento não foi aprovado e a reserva')).toBeVisible();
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
