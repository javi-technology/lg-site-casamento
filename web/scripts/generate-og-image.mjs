/* global console, document -- script Node; document roda no navegador do Playwright */
// Gera public/og-image.png (1200×630), a imagem de compartilhamento: só tipografia e cor, com as
// fontes do próprio site e os nomes do casal de src/app/site-config.ts. O HTML fica em
// og-image-html.mjs. Rode de novo se o texto, os nomes ou a paleta mudarem:
//   npm run og-image -w web
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { coupleNamesFrom, ogImageHtml, siteFonts } from './og-image-html.mjs';

const output = fileURLToPath(new URL('../public/og-image.png', import.meta.url));
const fontsourceDir = fileURLToPath(new URL('../../node_modules/@fontsource/', import.meta.url));
const coupleNames = coupleNamesFrom(
  readFileSync(new URL('../src/app/site-config.ts', import.meta.url), 'utf8'),
);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(ogImageHtml({ coupleNames, fonts: siteFonts(fontsourceDir) }), {
  waitUntil: 'load',
});
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: output });
await browser.close();
console.log(`Imagem gerada em ${output}`);
