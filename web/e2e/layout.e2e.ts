import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

// Larguras aprovadas pelo Ateliê. Zoom de 200% numa tela de 1440 px equivale a 720 px CSS;
// reflow a 400% numa tela de 1280 px equivale a 320 px CSS (WCAG 1.4.10).
const WIDTHS = [
  { width: 320, label: '320 px (e reflow a 400% de 1280 px)' },
  { width: 359, label: '359 px' },
  { width: 360, label: '360 px' },
  { width: 390, label: '390 px' },
  { width: 720, label: '1440 px com zoom de 200%' },
  { width: 768, label: '768 px' },
  { width: 1024, label: '1024 px' },
  { width: 1440, label: '1440 px' },
];

const PAGES = ['/', '/confirmar-presenca', '/lista-de-presentes'];

async function open(page: Page, width: number, path: string): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(path);
  await expect(page.locator('h1')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

for (const { width, label } of WIDTHS) {
  test.describe(`em ${label}`, () => {
    for (const path of PAGES) {
      test(`${path} não tem rolagem horizontal`, async ({ page }) => {
        await open(page, width, path);

        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);
      });

      test(`${path} passa no axe (WCAG 2.1 AA, incluindo contraste)`, async ({ page }) => {
        await open(page, width, path);

        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
      });

      test(`${path} tem alvos de toque de 44 px (botões de 48 px)`, async ({ page }) => {
        await open(page, width, path);

        const targets = await page.locator('a, button').evaluateAll((els) =>
          els.map((el) => {
            const box = el.getBoundingClientRect();
            return {
              name: el.textContent.trim(),
              button: el.classList.contains('btn'),
              width: box.width,
              height: box.height,
            };
          }),
        );
        expect(targets.length).toBeGreaterThan(0);
        for (const target of targets) {
          const min = target.button ? 48 : 44;
          expect.soft(target.height, `altura de "${target.name}"`).toBeGreaterThanOrEqual(min);
          expect.soft(target.width, `largura de "${target.name}"`).toBeGreaterThanOrEqual(44);
        }
      });
    }

    test('os botões ocupam a largura toda abaixo de 640 px e têm 14rem ou mais acima', async ({
      page,
    }) => {
      await open(page, width, '/');

      const buttons = page.locator('.btn');
      await expect(buttons).toHaveCount(3);
      const container = await page.locator('nav').boundingBox();
      for (const box of await buttons.evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect),
      )) {
        if (width < 640) {
          expect(box.width).toBeCloseTo(container?.width ?? 0, 0);
        } else {
          expect(box.width).toBeGreaterThanOrEqual(14 * 16);
          const center = box.x + box.width / 2;
          const containerCenter = (container?.x ?? 0) + (container?.width ?? 0) / 2;
          expect(Math.abs(center - containerCenter)).toBeLessThanOrEqual(1);
        }
      }
    });

    test('o cartão fica numa coluna centrada de até 36rem com 24 px de margem', async ({
      page,
    }) => {
      await open(page, width, '/');

      const card = await page.locator('main').boundingBox();
      expect(card).not.toBeNull();
      if (!card) return;
      expect(card.width).toBeLessThanOrEqual(36 * 16);
      expect(card.x).toBeGreaterThanOrEqual(24);
      expect(Math.abs(card.x + card.width / 2 - width / 2)).toBeLessThanOrEqual(1);
    });
  });
}

test('todo elemento focável mostra o anel de foco de 3 px #1F3A8A com afastamento de 3 px', async ({
  page,
}) => {
  await open(page, 390, '/');
  const count = await page.locator('a, button').count();

  for (let i = 0; i < count; i++) {
    await page.keyboard.press('Tab');
    const ring = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const style = getComputedStyle(el);
      return {
        name: el.textContent.trim(),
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

test('"Como chegar" abre o mapa em outra aba', async ({ page, context }) => {
  await open(page, 390, '/');
  await context.route('https://www.google.com/**', (route) =>
    route.fulfill({ body: 'mapa', contentType: 'text/plain' }),
  );

  const [popup] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link', { name: 'Como chegar, abre o mapa em outra aba' }).click(),
  ]);
  expect(popup.url()).toContain('https://www.google.com/maps/search/?api=1&query=Andar43');
  expect(page.url()).toMatch(/\/$/);
});

test('os botões internos navegam para as rotas e voltam ao convite', async ({ page }) => {
  await open(page, 390, '/');

  await page.getByRole('link', { name: 'Confirmar presença' }).click();
  await expect(page).toHaveURL(/\/confirmar-presenca$/);
  await expect(page).toHaveTitle('Confirmar presença · Vamos nos casar');
  await page.getByRole('link', { name: 'Voltar ao convite' }).click();
  await expect(page).toHaveTitle('Vamos nos casar · 13 de fevereiro de 2027');

  await page.getByRole('link', { name: 'Lista de presentes' }).click();
  await expect(page).toHaveURL(/\/lista-de-presentes$/);
});
