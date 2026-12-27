/* global console, document, URL -- script Node; document roda no navegador do Playwright */
// Gera public/og-image.png (1200×630), a imagem neutra de compartilhamento: só tipografia e cor,
// com as fontes do próprio site. Rode de novo só se o texto ou a paleta mudarem:
//   npm run og-image -w web
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const fonts = new URL('../../node_modules/@fontsource/', import.meta.url);
const font = (pkg, file) =>
  `data:font/woff2;base64,${readFileSync(new URL(`${pkg}/files/${file}`, fonts)).toString('base64')}`;
const output = fileURLToPath(new URL('../public/og-image.png', import.meta.url));

const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><style>
  @font-face { font-family: Display; font-weight: 600;
    src: url(${font('cormorant-garamond', 'cormorant-garamond-latin-600-normal.woff2')}); }
  @font-face { font-family: Sans; font-weight: 400;
    src: url(${font('source-sans-3', 'source-sans-3-latin-400-normal.woff2')}); }
  html, body { margin: 0; width: 1200px; height: 630px; }
  body { display: flex; align-items: center; justify-content: center; background: #FAF7F2; }
  .card { width: 880px; padding: 72px 0; background: #FFFFFF; border: 1px solid #EFE9DF;
    text-align: center; color: #1F2430; }
  h1 { margin: 0; font: 600 104px/1.1 Display, serif; }
  hr { width: 120px; margin: 40px auto; border: 0; border-top: 2px solid #9A7B3C; }
  p { margin: 0; font: 400 40px/1.4 Sans, sans-serif; color: #4B5160; }
</style></head><body><div class="card">
  <h1>Vamos nos casar</h1><hr><p>13 de fevereiro de 2027 · 17h30 · Andar43</p>
</div></body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: output });
await browser.close();
console.log(`Imagem gerada em ${output}`);
