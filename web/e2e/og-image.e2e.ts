import { dirname } from 'node:path';
import { expect, test } from '@playwright/test';
import { ogImageHtml, siteFonts } from '../scripts/og-image-html.mjs';

// A imagem de compartilhamento (1200×630) é cortada em quadrado no WhatsApp: todo o texto precisa
// caber no quadrado central de 630×630 (x de 285 a 915), com folga.
const SQUARE = { left: 285, right: 915 };
const MARGIN = 24;
const FONTSOURCE = dirname(dirname(require.resolve('@fontsource/source-sans-3/package.json')));

test('o texto da og-image cabe no quadrado central, com os nomes acima da data', async ({
  page,
}) => {
  test.skip(test.info().project.name !== 'padrao', 'independe da configuração do site');
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(ogImageHtml({ coupleNames: 'Lara e Greg', fonts: siteFonts(FONTSOURCE) }));
  await page.evaluate(() => document.fonts.ready);

  const lines = page.locator('[data-og]');
  await expect(lines).toHaveText([
    'Vamos nos casar',
    'Lara e Greg',
    '13 de fevereiro de 2027',
    '17h30 · Andar43',
  ]);
  const boxes = await lines.evaluateAll((els) =>
    els.map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const r = range.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    }),
  );
  for (const box of boxes) {
    expect(box.left).toBeGreaterThanOrEqual(SQUARE.left + MARGIN);
    expect(box.right).toBeLessThanOrEqual(SQUARE.right - MARGIN);
    expect(box.top).toBeGreaterThanOrEqual(MARGIN);
    expect(box.bottom).toBeLessThanOrEqual(630 - MARGIN);
  }
  const [title, names, date] = boxes;
  expect(names?.top).toBeGreaterThan(title?.bottom ?? Infinity);
  expect(date?.top).toBeGreaterThan(names?.bottom ?? Infinity);
});
