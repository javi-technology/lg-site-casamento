import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockGiftsFlag } from './support/flag';

// Lista de presentes atrás da flag config/site.giftsEnabled (issue #20), em Chromium, com
// /api/site e /api/rsvp simulados. Parecer do Ateliê: sem a flag, nada de presentes no convite (#3)
// nem na confirmação de presença (#5), sem sobrar espaço; a flag é resolvida antes da primeira
// renderização; a rota direta da lista volta ao convite com replaceUrl. Com FLAG_PRINTS_DIR
// definido, salva os prints em 320, 360 e 1440 px.

const WIDTHS = [320, 360, 1440];
const PRINTS = process.env['FLAG_PRINTS_DIR'];
const BEFORE_DEADLINE = new Date('2027-01-05T10:00:00-03:00');
const COUPLE_NAMES: Record<string, string> = { padrao: 'Lara e Greg', exemplo: 'Ana & Bruno' };
const homeTitle = (): string => `${COUPLE_NAMES[test.info().project.name] ?? ''} · Vamos nos casar`;

/** Registra se algo de presentes chegou a aparecer na tela e como estava a primeira renderização. */
async function watchGifts(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { sawGifts: boolean; firstRender: string[] | null };
    w.sawGifts = false;
    w.firstRender = null;
    new MutationObserver(() => {
      const main = document.querySelector('main');
      if (/presente/i.test(main?.textContent ?? '')) w.sawGifts = true;
      // Primeira renderização completa: o h1 já com o texto (o Angular cria os elementos e depois
      // preenche textos e blocos @if na mesma passagem, antes de pintar).
      if (!w.firstRender && (document.querySelector('main h1')?.textContent ?? '').trim()) {
        w.firstRender = [...document.querySelectorAll('main a.btn')].map((a) =>
          (a.textContent ?? '').trim(),
        );
      }
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
}

const sawGifts = (page: Page) =>
  page.evaluate(() => (window as unknown as { sawGifts: boolean }).sawGifts);
const firstRender = (page: Page) =>
  page.evaluate(() => (window as unknown as { firstRender: string[] | null }).firstRender);

async function shot(page: Page, name: string, width: number): Promise<void> {
  if (!PRINTS) return;
  mkdirSync(PRINTS, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: join(PRINTS, `${name}-${String(width)}px.png`),
    fullPage: true,
    animations: 'disabled',
    caret: 'hide',
  });
}

async function axe(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .exclude('.honeypot')
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

/** Espaços da pilha de ações do convite: gaps entre botões e do último botão à borda do cartão. */
async function homeSpacing(page: Page) {
  return page.locator('main').evaluate((main) => {
    const buttons = [...main.querySelectorAll('nav a.btn')].map((el) =>
      el.getBoundingClientRect(),
    );
    const card = main.getBoundingClientRect();
    const last = buttons[buttons.length - 1];
    return {
      gaps: buttons.slice(1).map((box, i) => Math.round(box.top - (buttons[i]?.bottom ?? 0))),
      bottom: Math.round(card.bottom - (last?.bottom ?? 0)),
    };
  });
}

type Rsvp = 'confirmado' | 'alterado' | 'recusado';

async function answerRsvp(page: Page, width: number, state: Rsvp): Promise<void> {
  let submits = 0;
  await page.route('**/api/rsvp', async (route: Route) => {
    submits += 1;
    const body = route.request().postDataJSON() as { name: string; attending: boolean };
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        editToken: 'tok',
        name: body.name,
        attending: body.attending,
        updated: submits > 1,
      }),
    });
  });
  await page.clock.setFixedTime(BEFORE_DEADLINE);
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/confirmar-presenca');
  await page.getByLabel('Nome completo').fill('Ana Souza');
  if (state === 'recusado') {
    await page.getByLabel('Não poderei comparecer').check();
  } else {
    await page.getByLabel('Confirmarei presença').check();
    await page.getByLabel('RG ou CPF').fill('529.982.247-25');
  }
  await page.getByRole('button', { name: 'Enviar resposta' }).click();
  if (state === 'alterado') {
    await page.getByRole('button', { name: 'Alterar minha resposta' }).click();
    await page.getByLabel('RG ou CPF').fill('529.982.247-25');
    await page.getByRole('button', { name: 'Enviar resposta' }).click();
    await expect(page.getByText('Resposta atualizada.')).toBeVisible();
  }
  await expect(page.locator('h1')).toHaveText(
    state === 'recusado' ? 'Resposta registrada' : 'Presença confirmada!',
  );
}

for (const width of WIDTHS) {
  test.describe(`em ${String(width)} px`, () => {
    test.describe('flag desligada', () => {
      test('convite: só "Confirmar presença" e "Como chegar", com o mesmo espaçamento', async ({
        page,
      }) => {
        await mockGiftsFlag(page, true);
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/');
        await expect(page.getByRole('link', { name: 'Lista de presentes' })).toBeVisible();
        const on = await homeSpacing(page);

        await page.unrouteAll();
        await mockGiftsFlag(page, false);
        await watchGifts(page);
        await page.goto('/');
        await expect(page.locator('h1')).toBeVisible();

        const buttons = page.locator('main nav a.btn');
        await expect(buttons).toHaveText(['Confirmar presença', 'Como chegar']);
        await expect(buttons.first()).toHaveAttribute('data-variant', 'primary');
        await expect(buttons.last()).toHaveAttribute('data-variant', 'secondary');
        const off = await homeSpacing(page);
        expect(off.gaps).toEqual(on.gaps.slice(0, 1));
        expect(off.bottom).toBe(on.bottom);
        expect(await sawGifts(page)).toBe(false);
        await axe(page);
        await shot(page, 'convite-flag-desligada', width);
      });

      for (const state of ['confirmado', 'alterado', 'recusado'] as const) {
        test(`presença ${state}: sem atalhos de presentes`, async ({ page }) => {
          await mockGiftsFlag(page, false);
          await answerRsvp(page, width, state);

          await expect(page.getByText(/presente/i)).toHaveCount(0);
          const steps = page.getByRole('navigation', { name: 'Próximos passos' });
          if (state === 'recusado') {
            await expect(steps).toHaveCount(0);
          } else {
            const map = steps.getByRole('link');
            await expect(map).toHaveText(['Como chegar']);
            await expect(map).toHaveClass(/btn-primary/);
          }
          await expect(page.getByRole('button', { name: 'Alterar minha resposta' })).toBeVisible();
          await expect(
            page.getByRole('button', { name: 'Responder por outra pessoa' }),
          ).toBeVisible();
          await axe(page);
          await shot(page, `presenca-${state}-flag-desligada`, width);
        });
      }

      test('rota direta da lista volta ao convite, sem a lista piscar', async ({ page }) => {
        await mockGiftsFlag(page, false);
        await watchGifts(page);
        const giftCalls: string[] = [];
        page.on('request', (request) => {
          if (/\/api\/(presentes|config|reservas|pagamentos)/.test(request.url())) {
            giftCalls.push(request.url());
          }
        });
        await page.setViewportSize({ width, height: 900 });

        await page.goto('/confirmar-presenca');
        await page.goto('/lista-de-presentes');

        await expect(page).toHaveURL(/\/$/);
        await expect(page.locator('h1')).toHaveText('Vamos nos casar');
        await expect(page).toHaveTitle(homeTitle());
        expect(await sawGifts(page)).toBe(false);
        expect(giftCalls).toEqual([]);
        await shot(page, 'rota-direta-flag-desligada', width);

        // replaceUrl: a URL da lista não fica no histórico.
        await page.goBack();
        await expect(page).toHaveURL(/\/confirmar-presenca$/);
      });
    });

    test.describe('flag ligada', () => {
      test('convite: "Lista de presentes" já na primeira renderização', async ({ page }) => {
        await mockGiftsFlag(page, true, 500);
        await watchGifts(page);
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/');

        await expect(page.locator('main nav a.btn')).toHaveText([
          'Confirmar presença',
          'Como chegar',
          'Lista de presentes',
        ]);
        expect(await firstRender(page)).toEqual([
          'Confirmar presença',
          'Como chegar',
          'Lista de presentes',
        ]);
        await shot(page, 'convite-flag-ligada', width);
      });

      for (const state of ['confirmado', 'alterado', 'recusado'] as const) {
        test(`presença ${state}: com o atalho da lista`, async ({ page }) => {
          await mockGiftsFlag(page, true);
          await answerRsvp(page, width, state);

          const steps = page.getByRole('navigation', { name: 'Próximos passos' }).getByRole('link');
          await expect(steps.first()).toHaveText('Ver lista de presentes');
          await expect(steps.first()).toHaveClass(/btn-primary/);
          await shot(page, `presenca-${state}-flag-ligada`, width);
        });
      }

      test('rota direta abre a lista', async ({ page }) => {
        await mockGiftsFlag(page, true);
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/lista-de-presentes');

        await expect(page).toHaveURL(/\/lista-de-presentes$/);
        await expect(page.locator('h1')).toHaveText('Lista de presentes');
      });
    });
  });
}

test('sem resposta de /api/site, o convite abre com a lista desligada depois da espera', async ({
  page,
}) => {
  await mockGiftsFlag(page, 'pending');
  await watchGifts(page);
  await page.goto('/');

  await expect(page.locator('h1')).toHaveText('Vamos nos casar', { timeout: 10_000 });
  await expect(page.locator('main nav a.btn')).toHaveText(['Confirmar presença', 'Como chegar']);
  expect(await sawGifts(page)).toBe(false);
});

test('com /api/site fora do ar, a lista fica desligada', async ({ page }) => {
  await page.route('**/api/site', (route) =>
    route.fulfill({ status: 503, body: '{"error":"internal"}' }),
  );
  await page.goto('/');

  await expect(page.locator('main nav a.btn')).toHaveText(['Confirmar presença', 'Como chegar']);
});
