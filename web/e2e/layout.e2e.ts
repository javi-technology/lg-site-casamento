import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { mockGiftsFlag } from './support/flag';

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

// Layout com a lista de presentes ligada (#20); o caso desligado fica em flag-presentes.e2e.ts.
test.beforeEach(async ({ page }) => {
  await mockGiftsFlag(page, true);
});

// Nomes do casal em cada projeto: site-config.ts (padrao) ou site-config.example.ts (exemplo).
const COUPLE_NAMES: Record<string, string> = { padrao: 'Lara e Greg', exemplo: 'Ana & Bruno' };
const coupleNamesFor = (): string => COUPLE_NAMES[test.info().project.name] ?? '';
const siteTitleFor = (): string => `${coupleNamesFor()} · Vamos nos casar`;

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

        const targets = await page.locator('a:visible, button:visible').evaluateAll((els) =>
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

    test('o cartão fica numa coluna centrada de até 36rem, com margem e preenchimento da largura', async ({
      page,
    }) => {
      await open(page, width, '/');

      const card = await page.locator('main').boundingBox();
      expect(card).not.toBeNull();
      if (!card) return;
      expect(card.width).toBeLessThanOrEqual(36 * 16);
      expect(Math.abs(card.x + card.width / 2 - width / 2)).toBeLessThanOrEqual(1);
      const padding = await page
        .locator('main')
        .evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft));
      if (width < 400) {
        // Telas estreitas: margem de 12 a 16 px e preenchimento de 20 px.
        expect(card.x).toBeGreaterThanOrEqual(12);
        expect(card.x).toBeLessThanOrEqual(16);
        expect(padding).toBe(20);
      } else {
        expect(card.x).toBeGreaterThanOrEqual(24);
      }
    });

    test('os nomes do casal ficam numa linha só, centrados, sem rolagem (#15)', async ({
      page,
    }) => {
      await open(page, width, '/');

      const names = page.getByTestId('nomes-do-casal');
      await expect(names).toHaveText(coupleNamesFor());
      const { lines, lineHeight, overflow } = await names.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const tops = new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top)));
        return {
          lines: tops.size,
          lineHeight: parseFloat(getComputedStyle(el).lineHeight),
          overflow: el.scrollWidth - el.clientWidth,
        };
      });
      expect(lines).toBe(1);
      expect((await names.boundingBox())?.height ?? Infinity).toBeLessThanOrEqual(lineHeight + 1);
      expect(overflow).toBeLessThanOrEqual(0);
      expect(await names.evaluate((el) => getComputedStyle(el).textAlign)).toBe('center');

      const dir = process.env['QA_SCREENSHOTS_DIR'];
      if (dir && (width === 320 || width === 360)) {
        mkdirSync(dir, { recursive: true });
        await page.screenshot({
          path: join(dir, `home-${String(width)}px-${test.info().project.name}.png`),
          fullPage: true,
          animations: 'disabled',
          caret: 'hide',
        });
      }
    });

    test('a chegada tem o tamanho da data, na cor de texto normal', async ({ page }) => {
      await open(page, width, '/');

      const style = (text: string) =>
        page.getByText(text, { exact: true }).evaluate((el) => {
          const s = getComputedStyle(el);
          return { size: s.fontSize, color: s.color };
        });
      const date = await style('Sábado, 13 de fevereiro de 2027');
      const arrival = await style('Chegada às 17h30');
      expect(arrival.size).toBe(date.size);
      expect(arrival.color).toBe('rgb(31, 36, 48)');
    });

    test('o título quebra de forma equilibrada', async ({ page }) => {
      await open(page, width, '/');

      const h1 = await page.locator('h1').evaluate((el) => {
        const s = getComputedStyle(el);
        const range = document.createRange();
        range.selectNodeContents(el);
        const rects = Array.from(range.getClientRects());
        const lines = new Map<number, number>();
        for (const r of rects) {
          const top = Math.round(r.top);
          lines.set(top, (lines.get(top) ?? 0) + r.width);
        }
        return {
          wrap: s.textWrapStyle,
          size: parseFloat(s.fontSize),
          widths: [...lines.values()],
          available: el.clientWidth,
        };
      });
      expect(h1.wrap).toBe('balance');
      expect(h1.size).toBeGreaterThanOrEqual(36);
      // No máximo duas linhas; se quebrar, as duas ficam equilibradas (sem palavra órfã).
      expect(h1.widths.length).toBeLessThanOrEqual(2);
      for (const lineWidth of h1.widths) expect(lineWidth).toBeLessThanOrEqual(h1.available);
      if (h1.widths.length === 2) {
        const [first = 0, second = 0] = h1.widths;
        expect(Math.min(first, second) / Math.max(first, second)).toBeGreaterThanOrEqual(0.6);
      }
      if (width === 320) expect(h1.size).toBe(36);
    });

    test('o nome do prédio não quebra no meio', async ({ page }) => {
      await open(page, width, '/');

      const tops = await page.locator('address').evaluate((el) => {
        const text = el.firstChild;
        const start = el.textContent.indexOf('Edifício');
        const range = document.createRange();
        if (!text) return [];
        range.setStart(text, start);
        range.setEnd(text, start + 'Edifício Mirante do Vale'.length);
        return Array.from(range.getClientRects(), (r) => Math.round(r.top));
      });
      expect(new Set(tops).size).toBe(1);
    });
  });
}

test('todo elemento focável mostra o anel de foco de 3 px #1F3A8A com afastamento de 3 px', async ({
  page,
}) => {
  await open(page, 390, '/');
  const count = await page.locator('a:visible, button:visible').count();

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
  await expect(page).toHaveTitle(`Confirmar presença · ${siteTitleFor()}`);
  // A confirmação de presença (#5) não tem link de volta; volta pelo histórico.
  await page.goBack();
  await expect(page).toHaveTitle(siteTitleFor());

  await page.getByRole('link', { name: 'Lista de presentes' }).click();
  await expect(page).toHaveURL(/\/lista-de-presentes$/);
});

test('mostra os nomes definitivos do casal e o WhatsApp dos noivos (#15)', async ({ page }) => {
  test.skip(test.info().project.name !== 'padrao', 'roda só com a configuração de produção');
  await open(page, 390, '/');

  await expect(page.getByTestId('nomes-do-casal')).toHaveText('Lara e Greg');
  const whatsapp = page.getByRole('contentinfo').getByRole('link');
  await expect(whatsapp).toHaveText('Fale com os noivos no WhatsApp');
  await expect(whatsapp).toHaveAttribute('href', 'https://wa.me/5567999985019');
});
