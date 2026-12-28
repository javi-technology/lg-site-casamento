import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { coupleNamesFrom, ogImageHtml } from '../scripts/og-image-html.mjs';
import { siteConfig } from './app/site-config';

// Imagem de compartilhamento (public/og-image.png), gerada por scripts/generate-og-image.mjs a
// partir de ogImageHtml. A posição do texto no miolo é conferida no navegador, em e2e/og-image.e2e.ts.

const FONTS = { display: 'data:font/woff2;base64,AA==', sans: 'data:font/woff2;base64,AA==' };

function texts(html: string): string[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return Array.from(doc.querySelectorAll('[data-og]')).map((el) =>
    el.textContent.replace(/\s+/g, ' ').trim(),
  );
}

describe('ogImageHtml', () => {
  it('mostra o título, os nomes do casal acima da data e a data', () => {
    expect(texts(ogImageHtml({ coupleNames: 'Lara e Greg', fonts: FONTS }))).toEqual([
      'Vamos nos casar',
      'Lara e Greg',
      '13 de fevereiro de 2027',
      '17h30 · Andar43',
    ]);
  });

  it('sem nomes, não deixa linha vazia', () => {
    expect(texts(ogImageHtml({ coupleNames: '  ', fonts: FONTS }))).toEqual([
      'Vamos nos casar',
      '13 de fevereiro de 2027',
      '17h30 · Andar43',
    ]);
  });

  it('escapa HTML nos nomes', () => {
    const html = ogImageHtml({ coupleNames: '<b>A</b> & B', fonts: FONTS });
    expect(texts(html)[1]).toBe('<b>A</b> & B');
    expect(html).not.toContain('<b>A</b>');
  });

  it('desenha em 1200×630', () => {
    const html = ogImageHtml({ coupleNames: 'Lara e Greg', fonts: FONTS });
    expect(html).toMatch(/width:\s*1200px;\s*height:\s*630px/);
  });
});

describe('coupleNamesFrom', () => {
  it('lê os nomes do site-config.ts real, os mesmos que o site mostra', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/app/site-config.ts'), 'utf8');
    expect(coupleNamesFrom(source)).toBe(siteConfig.coupleNames);
    expect(coupleNamesFrom(source)).toBe('Lara e Greg');
  });

  it('ignora comentários e outros objetos e falha fechado se não for texto literal', () => {
    expect(
      coupleNamesFrom(`// coupleNames: 'X'
const other = { coupleNames: 'Y' };
export const siteConfig = { coupleNames: 'Lara e Greg', whatsappNumber: '' };`),
    ).toBe('Lara e Greg');
    expect(() => coupleNamesFrom(`export const siteConfig = { coupleNames: NAMES };`)).toThrow();
    expect(() => coupleNamesFrom(`export const other = {};`)).toThrow();
  });
});

describe('public/og-image.png', () => {
  const path = resolve(process.cwd(), 'public/og-image.png');

  it('é um PNG de 1200×630', () => {
    const png = readFileSync(path);
    expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  });

  it('tem menos de 300 KB', () => {
    expect(statSync(path).size).toBeLessThan(300 * 1024);
  });
});
