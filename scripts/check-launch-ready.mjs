// Trava anti-placeholder do deploy (issue #12): o site não vai ao ar com placeholders.
// Falha (código 1) se site-config ainda tiver nomes do casal ou WhatsApp vazios ou de exemplo, se o
// og:image não for uma URL https absoluta de domínio real, ou se as telas de confirmação de presença
// (#5) ou lista de presentes (#6) ainda forem a página "Em breve" (ComingSoonPage).
// Uso: node scripts/check-launch-ready.mjs [raiz do repositório]. Nunca imprime os valores lidos.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import console from 'node:console';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)));
const read = (path) => readFileSync(resolve(root, path), 'utf8');

// Remove comentários de linha e de bloco do código, sem tocar no que está dentro de textos.
function stripComments(source) {
  let out = '';
  let quote = null;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quote) {
      out += char;
      if (char === '\\') out += source[++i] ?? '';
      else if (char === quote) quote = null;
    } else if (char === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i++;
      out += '\n';
    } else if (char === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 1;
      out += ' ';
    } else {
      if (char === "'" || char === '"' || char === '`') quote = char;
      out += char;
    }
  }
  return out;
}

/** Texto para comparar com o exemplo: sem diferença de caixa nem de espaços. */
const normalize = (value) => value.toLowerCase().replace(/\s+/g, '');

/** Atributo de uma tag HTML, com aspas simples ou duplas; null se ausente. */
function attribute(tag, name) {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return match ? (match[1] ?? match[2]) : null;
}

/** content do `<meta property="og:image">`, com os atributos em qualquer ordem. */
function ogImage(html) {
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (attribute(tag, 'property') === 'og:image') return attribute(tag, 'content') ?? '';
  }
  return '';
}

/** Valor de um campo string literal (`campo: '...'`); null se não for um literal simples. */
function stringField(source, field) {
  const match = new RegExp(`\\b${field}\\s*:\\s*(['"\`])((?:(?!\\1)[^\\\\]|\\\\.)*)\\1`).exec(
    source,
  );
  if (!match || (match[1] === '`' && match[2].includes('${'))) return null;
  return match[2];
}

const digits = (value) => value.replace(/\D/g, '');

const EXAMPLE_HOSTS =
  /(^|\.)(example\.(com|org|net)|[^.]+\.example|localhost|placeholder\.[^.]+)$/i;
const DEMO_LABEL = /(^|\.)demo-/i;
const LOCAL_ADDRESS = /^(127\.|0\.0\.0\.0$|\[::1\]$)/;

const problems = [];

const config = stripComments(read('web/src/app/site-config.ts'));
const example = stripComments(read('web/src/app/site-config.example.ts'));

const names = stringField(config, 'coupleNames');
if (names === null) {
  problems.push('coupleNames: não é um texto literal em site-config.ts; não dá para conferir.');
} else if (!names.trim()) {
  problems.push('coupleNames: nomes do casal vazios em site-config.ts.');
} else if (normalize(names) === normalize(stringField(example, 'coupleNames') ?? '')) {
  problems.push('coupleNames: nomes do casal iguais aos do exemplo fictício.');
}

const whatsapp = stringField(config, 'whatsappNumber');
if (whatsapp === null) {
  problems.push('whatsappNumber: não é um texto literal em site-config.ts; não dá para conferir.');
} else if (!digits(whatsapp)) {
  problems.push('whatsappNumber: WhatsApp dos noivos vazio em site-config.ts.');
} else if (digits(whatsapp) === digits(stringField(example, 'whatsappNumber') ?? '')) {
  problems.push('whatsappNumber: WhatsApp igual ao do exemplo fictício.');
} else if (!/^55\d{10,11}$/.test(digits(whatsapp))) {
  problems.push('whatsappNumber: use DDI 55, DDD e número (ex.: +55 11 91234-5678).');
}

const html = read('web/src/index.html');
const og = ogImage(html);
let ogUrl = null;
try {
  ogUrl = new URL(og);
} catch {
  // relativo ou vazio: tratado abaixo
}
if (!ogUrl || ogUrl.protocol !== 'https:') {
  problems.push('og:image: use a URL https absoluta do domínio final em web/src/index.html.');
} else if (
  !ogUrl.hostname.includes('.') ||
  EXAMPLE_HOSTS.test(ogUrl.hostname) ||
  LOCAL_ADDRESS.test(ogUrl.hostname) ||
  DEMO_LABEL.test(ogUrl.hostname)
) {
  problems.push('og:image: domínio de exemplo, demo ou local em web/src/index.html.');
}

const routes = read('web/src/app/app.routes.ts');
for (const [path, issue] of [
  ['confirmar-presenca', '#5'],
  ['lista-de-presentes', '#6'],
]) {
  const route = new RegExp(`path:\\s*['"]${path}['"][^}]*?component:\\s*(\\w+)`).exec(routes);
  if (!route) {
    problems.push(`${path}: rota da tela ${issue} não encontrada em app.routes.ts.`);
  } else if (route[1] === 'ComingSoonPage') {
    problems.push(`${path}: a tela ${issue} ainda é o placeholder "Em breve" (ComingSoonPage).`);
  }
}

if (problems.length > 0) {
  console.error('O site não pode ir ao ar com placeholders (issue #12):');
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}
console.log('Sem placeholders: pronto para publicar.');
