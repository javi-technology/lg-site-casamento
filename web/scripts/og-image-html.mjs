// HTML da imagem de compartilhamento (public/og-image.png, 1200×630), usado por
// generate-og-image.mjs e pelos testes. Todo o texto fica no quadrado central de 630×630, que
// sobrevive ao corte quadrado do WhatsApp. Os nomes do casal vêm de src/app/site-config.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const escape = (value) => value.replace(/[&<>"']/g, (c) => `&#${String(c.charCodeAt(0))};`);

/**
 * Fontes do próprio site, como data URLs (woff2), lidas da pasta node_modules/@fontsource
 * informada. Sem import.meta, para o Playwright (que carrega os testes como CommonJS) importar.
 */
export function siteFonts(fontsourceDir) {
  const font = (pkg, file) =>
    `data:font/woff2;base64,${readFileSync(join(fontsourceDir, pkg, 'files', file)).toString('base64')}`;
  return {
    display: font('cormorant-garamond', 'cormorant-garamond-latin-600-normal.woff2'),
    sans: font('source-sans-3', 'source-sans-3-latin-400-normal.woff2'),
  };
}

/** Página 1200×630: título, nomes do casal (se houver), filete e data em duas linhas. */
export function ogImageHtml({ coupleNames, fonts }) {
  const names = coupleNames.trim();
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><style>
  @font-face { font-family: Display; font-weight: 600; src: url(${fonts.display}); }
  @font-face { font-family: Sans; font-weight: 400; src: url(${fonts.sans}); }
  html, body { margin: 0; width: 1200px; height: 630px; }
  body { display: flex; align-items: center; justify-content: center; background: #FAF7F2; }
  .card { width: 880px; padding: 56px 0; background: #FFFFFF; border: 1px solid #EFE9DF;
    text-align: center; color: #1F2430; }
  .title { margin: 0; font: 600 64px/1.1 Display, serif; }
  .names { margin: 12px 0 0; font: 600 84px/1.1 Display, serif; }
  hr { width: 120px; margin: 32px auto; border: 0; border-top: 2px solid #9A7B3C; }
  .date { margin: 0; font: 400 36px/1.35 Sans, sans-serif; color: #4B5160; }
</style></head><body><div class="card">
  <h1 class="title" data-og>Vamos nos casar</h1>${
    names ? `\n  <p class="names" data-og>${escape(names)}</p>` : ''
  }
  <hr>
  <p class="date" data-og>13 de fevereiro de 2027</p>
  <p class="date" data-og>17h30 · Andar43</p>
</div></body></html>`;
}

/**
 * coupleNames de `export const siteConfig = { ... }` (lido pelo AST do TypeScript: comentários e
 * outros objetos ficam de fora). Lança erro se não houver siteConfig ou se o valor não for literal.
 */
export function coupleNamesFrom(source) {
  const file = ts.createSourceFile('site-config.ts', source, ts.ScriptTarget.Latest, true);
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    if (!statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== 'siteConfig') continue;
      const object = declaration.initializer;
      if (!object || !ts.isObjectLiteralExpression(object)) break;
      for (const property of object.properties) {
        if (
          ts.isPropertyAssignment(property) &&
          ts.isIdentifier(property.name) &&
          property.name.text === 'coupleNames' &&
          (ts.isStringLiteral(property.initializer) ||
            ts.isNoSubstitutionTemplateLiteral(property.initializer))
        ) {
          return property.initializer.text;
        }
      }
    }
  }
  throw new Error('coupleNames não é um texto literal em export const siteConfig.');
}
