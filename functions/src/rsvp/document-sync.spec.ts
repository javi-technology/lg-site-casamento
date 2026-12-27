import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Corpo do arquivo sem o comentário de abertura e sem o que só a tela usa (formatCpf). */
function body(path: string): string {
  const source = readFileSync(resolve(import.meta.dirname, path), 'utf8');
  return source
    .replace(/^\/\*\*[\s\S]*?\*\/\s*/, '')
    .replace(/\n\/\*\* 000\.000\.000-00[\s\S]*$/, '\n')
    .trim();
}

describe('validação do documento', () => {
  it('é a mesma na tela e no servidor', () => {
    expect(body('../../../web/src/app/rsvp/document.ts')).toBe(body('./document.ts'));
  });
});
