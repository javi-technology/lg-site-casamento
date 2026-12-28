import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { siteConfig } from './app/site-config';
import { siteTitle } from './app/site-title';

describe('index.html', () => {
  const html = readFileSync(resolve(process.cwd(), 'src/index.html'), 'utf8');
  const doc = new DOMParser().parseFromString(html, 'text/html');

  function meta(selector: string): string | null | undefined {
    return doc.head.querySelector(`meta[${selector}]`)?.getAttribute('content');
  }

  it('declara o idioma pt-BR e o título do convite', () => {
    expect(doc.documentElement.lang).toBe('pt-BR');
    expect(doc.title).toBe('Lara e Greg · Vamos nos casar');
  });

  it('usa no <title> e no og:title o mesmo título que o Angular monta do site-config (#15)', () => {
    expect(doc.title).toBe(siteTitle(siteConfig.coupleNames));
    expect(meta('property="og:title"')).toBe(siteTitle(siteConfig.coupleNames));
  });

  it('pede aos buscadores para não indexar o convite', () => {
    expect(meta('name="robots"')).toBe('noindex, nofollow');
  });

  it('traz os metadados de compartilhamento', () => {
    expect(meta('property="og:title"')).toBe('Lara e Greg · Vamos nos casar');
    expect(meta('property="og:description"')).toBe('13 de fevereiro de 2027, 17h30, Andar43');
    expect(meta('property="og:type"')).toBe('website');
    expect(meta('property="og:locale"')).toBe('pt_BR');
    expect(meta('name="twitter:card"')).toBe('summary_large_image');
  });

  it('aponta a imagem de compartilhamento para um arquivo estático do repositório', () => {
    const image = meta('property="og:image"');
    expect(image).toBe('/og-image.png');
    expect(meta('property="og:image:width"')).toBe('1200');
    expect(meta('property="og:image:height"')).toBe('630');
    expect(meta('property="og:image:alt"')).toBeTruthy();
    expect(existsSync(resolve(process.cwd(), 'public/og-image.png'))).toBe(true);
  });

  it('não carrega fontes do Google Fonts', () => {
    expect(html).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
  });
});
