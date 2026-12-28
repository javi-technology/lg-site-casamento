// Trava anti-placeholder do deploy (issue #12): o site não vai ao ar com placeholders.
// Falha (código 1) se site-config ainda tiver nomes do casal ou WhatsApp vazios ou de exemplo, se o
// og:image não for uma URL https absoluta de domínio real, ou se as telas de confirmação de presença
// (#5) ou lista de presentes (#6) ainda forem a página "Em breve" (ComingSoonPage).
// site-config.ts e app.routes.ts são lidos pelo AST do TypeScript: comentários e outros objetos do
// arquivo ficam de fora, e valor que não for literal falha fechado.
// Uso: node scripts/check-launch-ready.mjs [raiz do repositório]. Nunca imprime os valores lidos.
// Precisa das dependências instaladas (npm ci), por causa do pacote typescript.
import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { resolve } from 'node:path';
import console from 'node:console';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import ts from 'typescript';

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)));
const read = (path) => readFileSync(resolve(root, path), 'utf8');

const parse = (path) =>
  ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

/** Tira `(...)`, `as T` e `satisfies T` de volta da expressão. */
function unwrap(node) {
  let current = node;
  while (
    current &&
    (ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isSatisfiesExpression(current))
  ) {
    current = current.expression;
  }
  return current;
}

/** Initializer de `export const <name> = ...` no nível do arquivo; null se não existir. */
function exportedConst(sourceFile, name) {
  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    const exported = statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    const isConst = (statement.declarationList.flags & ts.NodeFlags.Const) !== 0;
    if (!exported || !isConst) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.name.text === name) {
        return unwrap(declaration.initializer) ?? null;
      }
    }
  }
  return null;
}

/**
 * Propriedades `nome: valor` de um objeto literal. Lista de permissão estrita: só PropertyAssignment
 * com nome identificador ou string literal. Spread, propriedade computada, shorthand, método,
 * getter ou setter devolvem null (falha fechado), porque podem trocar o valor lido.
 */
function properties(object) {
  const map = new Map();
  for (const property of object.properties) {
    if (!ts.isPropertyAssignment(property)) return null;
    const { name } = property;
    if (!ts.isIdentifier(name) && !ts.isStringLiteral(name)) return null;
    map.set(name.text, property.initializer);
  }
  return map;
}

/** Texto de um literal de string (sem `${}`); null para qualquer outra expressão. */
function literalText(node) {
  const value = unwrap(node);
  if (value && (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value))) {
    return value.text;
  }
  return null;
}

/** Objeto literal de `export const siteConfig`; null se não existir, não for literal ou tiver algo fora da lista de permissão. */
function siteConfigObject(path) {
  const value = exportedConst(parse(path), 'siteConfig');
  return value && ts.isObjectLiteralExpression(value) ? properties(value) : null;
}

/** Caminho de `import('<literal>')`; null para qualquer outra expressão. */
function importPath(node) {
  const call = unwrap(node);
  if (
    !call ||
    !ts.isCallExpression(call) ||
    call.expression.kind !== ts.SyntaxKind.ImportKeyword ||
    call.arguments.length !== 1
  ) {
    return null;
  }
  return literalText(call.arguments[0]);
}

/** Nome lido em `(m) => m.<Nome>` ou `(m) => { return m.<Nome>; }`; null para outras formas. */
function moduleMember(node) {
  const fn = unwrap(node);
  if (!fn || !ts.isArrowFunction(fn) || fn.parameters.length !== 1) return null;
  const param = fn.parameters[0].name;
  if (!ts.isIdentifier(param)) return null;
  let body = fn.body;
  if (ts.isBlock(body)) {
    const [only, ...rest] = body.statements;
    if (rest.length > 0 || !only || !ts.isReturnStatement(only) || !only.expression) return null;
    body = only.expression;
  }
  body = unwrap(body);
  if (
    !ts.isPropertyAccessExpression(body) ||
    !ts.isIdentifier(body.expression) ||
    body.expression.text !== param.text ||
    !ts.isIdentifier(body.name)
  ) {
    return null;
  }
  return body.name.text;
}

/**
 * Tela de um loadComponent. Só duas formas passam: `() => import('<literal>')` e
 * `() => import('<literal>').then((m) => m.<Nome>)`. Devolve { path, name } ou null.
 */
function lazyScreen(node) {
  const fn = unwrap(node);
  if (!fn || !ts.isArrowFunction(fn) || fn.parameters.length !== 0 || ts.isBlock(fn.body)) {
    return null;
  }
  const body = unwrap(fn.body);
  const direct = importPath(body);
  if (direct !== null) return { path: direct, name: null };
  if (
    !ts.isCallExpression(body) ||
    !ts.isPropertyAccessExpression(body.expression) ||
    body.expression.name.text !== 'then' ||
    body.arguments.length !== 1
  ) {
    return null;
  }
  const path = importPath(body.expression.expression);
  const name = moduleMember(body.arguments[0]);
  return path !== null && name !== null ? { path, name } : null;
}

/** Texto para comparar com o exemplo: sem diferença de caixa nem de espaços. */
const normalize = (value) => value.toLowerCase().replace(/\s+/g, '');
const digits = (value) => value.replace(/\D/g, '');

/** Atributo de uma tag HTML, com aspas simples ou duplas; null se ausente. */
function attribute(tag, name) {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return match ? (match[1] ?? match[2]) : null;
}

/** content de cada `<meta property="og:image">` fora de comentários HTML. */
function ogImages(html) {
  const visible = html.replace(/<!--[\s\S]*?(-->|$)/g, '');
  return [...visible.matchAll(/<meta\b[^>]*>/gi)]
    .map(([tag]) => tag)
    .filter((tag) => attribute(tag, 'property') === 'og:image')
    .map((tag) => attribute(tag, 'content') ?? '');
}

const EXAMPLE_HOSTS =
  /(^|\.)(example\.(com|org|net)|[^.]+\.example|localhost|placeholder\.[^.]+)$/i;
const DEMO_LABEL = /(^|\.)demo-/i;

const problems = [];

// site-config.ts
const config = siteConfigObject('web/src/app/site-config.ts');
const example = siteConfigObject('web/src/app/site-config.example.ts');
if (!config) {
  problems.push(
    'siteConfig: site-config.ts precisa de `export const siteConfig = { ... }` só com propriedades `nome: valor` (sem spread, shorthand, computada, método, getter ou setter).',
  );
} else if (!example) {
  problems.push(
    'siteConfig: site-config.example.ts precisa de `export const siteConfig = { ... }` só com propriedades `nome: valor`, para comparar com o exemplo.',
  );
} else {
  const names = literalText(config.get('coupleNames'));
  if (names === null) {
    problems.push('coupleNames: não é um texto literal em site-config.ts; não dá para conferir.');
  } else if (!names.trim()) {
    problems.push('coupleNames: nomes do casal vazios em site-config.ts.');
  } else if (normalize(names) === normalize(literalText(example.get('coupleNames')) ?? '')) {
    problems.push('coupleNames: nomes do casal iguais aos do exemplo fictício.');
  }

  const whatsapp = literalText(config.get('whatsappNumber'));
  if (whatsapp === null) {
    problems.push(
      'whatsappNumber: não é um texto literal em site-config.ts; não dá para conferir.',
    );
  } else if (!digits(whatsapp)) {
    problems.push('whatsappNumber: WhatsApp dos noivos vazio em site-config.ts.');
  } else if (digits(whatsapp) === digits(literalText(example.get('whatsappNumber')) ?? '')) {
    problems.push('whatsappNumber: WhatsApp igual ao do exemplo fictício.');
  } else if (!/^55\d{10,11}$/.test(digits(whatsapp))) {
    problems.push('whatsappNumber: use DDI 55, DDD e número (ex.: +55 11 91234-5678).');
  }
}

// index.html
const ogs = ogImages(read('web/src/index.html'));
let ogUrl = null;
if (ogs.length > 1) {
  problems.push('og:image: há mais de uma meta og:image em web/src/index.html; deixe só uma.');
} else {
  try {
    ogUrl = new URL(ogs[0] ?? '');
  } catch {
    // relativo, vazio ou ausente: tratado abaixo
  }
  const host = ogUrl?.hostname ?? '';
  if (!ogUrl || ogUrl.protocol !== 'https:') {
    problems.push('og:image: use a URL https absoluta do domínio final em web/src/index.html.');
  } else if (isIP(host.replace(/^\[|\]$/g, '')) !== 0) {
    problems.push('og:image: use o domínio final, não um endereço IP, em web/src/index.html.');
  } else if (!host.includes('.') || EXAMPLE_HOSTS.test(host) || DEMO_LABEL.test(host)) {
    problems.push('og:image: domínio de exemplo, demo ou local em web/src/index.html.');
  }
}

// app.routes.ts: só objetos literais no array, cada um só com propriedades `nome: valor`.
const routesValue = exportedConst(parse('web/src/app/app.routes.ts'), 'routes');
let routeObjects = [];
if (!routesValue || !ts.isArrayLiteralExpression(routesValue)) {
  problems.push('routes: `export const routes = [ ... ]` não encontrado em app.routes.ts.');
} else {
  const parsed = routesValue.elements.map((element) => {
    const value = unwrap(element);
    return value && ts.isObjectLiteralExpression(value) ? properties(value) : null;
  });
  if (parsed.some((route) => route === null)) {
    problems.push(
      'routes: cada item de `export const routes` precisa ser um objeto `{ ... }` só com propriedades `nome: valor` (sem spread, shorthand, computada ou método).',
    );
  }
  routeObjects = parsed.filter((route) => route !== null);
}

const isPlaceholder = (text) => /ComingSoonPage|coming-soon/.test(text ?? '');

/** Situação da tela de uma rota: 'ok', 'placeholder' ou 'sem-componente'. */
function routeScreen(route) {
  if (route.has('component')) {
    const component = unwrap(route.get('component'));
    if (!component || !ts.isIdentifier(component)) return 'sem-componente';
    return isPlaceholder(component.text) ? 'placeholder' : 'ok';
  }
  if (route.has('loadComponent')) {
    const screen = lazyScreen(route.get('loadComponent'));
    if (!screen) return 'sem-componente';
    return isPlaceholder(screen.path) || isPlaceholder(screen.name) ? 'placeholder' : 'ok';
  }
  return 'sem-componente';
}

for (const [path, issue] of [
  ['confirmar-presenca', '#5'],
  ['lista-de-presentes', '#6'],
]) {
  const route = routeObjects.find((r) => literalText(r.get('path')) === path);
  const screen = route ? routeScreen(route) : null;
  if (!route) {
    problems.push(`${path}: rota da tela ${issue} não encontrada em \`export const routes\`.`);
  } else if (screen === 'placeholder') {
    problems.push(`${path}: a tela ${issue} ainda é o placeholder "Em breve" (ComingSoonPage).`);
  } else if (screen === 'sem-componente') {
    problems.push(
      `${path}: a rota da tela ${issue} precisa de \`component: <Tela>\` ou \`loadComponent: () => import('<caminho>')\` (com \`.then((m) => m.<Tela>)\` opcional).`,
    );
  }
}

if (problems.length > 0) {
  console.error('O site não pode ir ao ar com placeholders (issue #12):');
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}
console.log('Sem placeholders: pronto para publicar.');
