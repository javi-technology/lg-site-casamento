import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('index.html', () => {
  const html = readFileSync(resolve(process.cwd(), 'src/index.html'), 'utf8');

  it('declara o idioma pt-BR e um título em português', () => {
    const doc = new DOMParser().parseFromString(html, 'text/html');

    expect(doc.documentElement.lang).toBe('pt-BR');
    expect(doc.title).toBe('Nosso casamento');
  });
});
