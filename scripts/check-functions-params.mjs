// Trava dos parâmetros das Functions no deploy (issue #22). O `firebase deploy --non-interactive`
// falha se um param (defineString, defineBoolean, defineInt, defineFloat, defineList) não tiver
// valor em functions/.env.lg-site-casamento, mesmo com `default` no código. Esta trava lê os params
// declarados em functions/src (fora dos testes) e falha se algum faltar no arquivo, se o arquivo
// tiver chave não declarada, nome de segredo ou valor com cara de token. Nunca imprime valores.
//
// Uso: node scripts/check-functions-params.mjs [raiz do repositório]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import console from 'node:console';
import { isIP } from 'node:net';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)));
const ENV_FILE = 'functions/.env.lg-site-casamento';

/** Arquivos .ts de functions/src, sem testes. */
function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [path] : [];
  });
}

const srcDir = join(root, 'functions/src');
const code = existsSync(srcDir)
  ? sources(srcDir)
      .map((path) => readFileSync(path, 'utf8'))
      .join('\n')
  : '';

/** Params não secretos: nome → tipo (String, Boolean, Int, Float, List). */
const params = new Map(
  [...code.matchAll(/define(String|Boolean|Int|Float|List)\(\s*['"](\w+)['"]/g)].map((m) => [
    m[2],
    m[1],
  ]),
);
const secrets = new Set(
  [...code.matchAll(/define(?:Json)?Secret\(\s*['"](\w+)['"]/g)].map((m) => m[1]),
);

const SECRET_NAME = /SECRET|TOKEN|PASSWORD|PRIVATE|CREDENTIAL|HMAC|(^|_)KEY(_|$)/;

/** Valor com cara de credencial: prefixos conhecidos, chave PEM, URL com usuário ou query, ou trecho longo aleatório. */
function looksLikeToken(value) {
  if (/^(APP_USR|TEST)-/.test(value)) return true;
  if (/^(sk|pk|rk)_(live|test)_/.test(value)) return true;
  if (/-----BEGIN/.test(value)) return true;
  if (/^[a-z]+:\/\/[^/]*@/i.test(value)) return true;
  if (/[?#]/.test(value)) return true;
  return (value.match(/[A-Za-z0-9+_=-]{24,}/g) ?? []).some(
    (run) => /[0-9]/.test(run) && /[A-Za-z]/.test(run),
  );
}

/** URL https absoluta, sem espaço, credenciais, query ou hash, com host de domínio (não IP) e caminho só com caracteres seguros. */
function validHttpsUrl(value) {
  if (/\s/.test(value)) return false;
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password || url.search || url.hash) return false;
  if (value.includes('@') || value.includes('?') || value.includes('#')) return false;
  const host = url.hostname;
  if (isIP(host.replace(/^\[|\]$/g, '')) !== 0) return false;
  if (!host.includes('.') || host.includes('..') || host.startsWith('.') || host.endsWith('.')) {
    return false;
  }
  if (!/^[a-z0-9.-]+$/.test(host)) return false;
  // Sem lixo no caminho: só caracteres seguros, e o original igual ao normalizado pelo URL.
  if (!/^\/[A-Za-z0-9._~/-]*$/.test(url.pathname)) return false;
  return url.href === value || url.href === `${value}/`;
}

function validFor(type, value) {
  switch (type) {
    case 'Boolean':
      return value === 'true' || value === 'false';
    case 'Int':
      return /^-?\d+$/.test(value);
    case 'Float':
      return /^-?\d+(\.\d+)?$/.test(value);
    default:
      return value !== '';
  }
}

const problems = [];

if (params.size === 0) {
  problems.push('nenhum param (defineString, defineBoolean...) encontrado em functions/src.');
}

const envPath = join(root, ENV_FILE);
const env = new Map();
if (!existsSync(envPath)) {
  problems.push(`${ENV_FILE} não existe.`);
} else {
  for (const raw of readFileSync(envPath, 'utf8').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) {
      problems.push(`${ENV_FILE}: linha sem NOME=valor.`);
      continue;
    }
    const key = line.slice(0, eq).trim();
    // O Firebase CLI usa a primeira ocorrência: uma segunda esconderia um valor inválido.
    if (env.has(key)) {
      problems.push(`${ENV_FILE}: ${key} duplicado.`);
      continue;
    }
    env.set(key, line.slice(eq + 1).trim());
  }
}

for (const [name, value] of env) {
  if (secrets.has(name) || SECRET_NAME.test(name)) {
    problems.push(`${ENV_FILE}: ${name} é segredo; use o Secret Manager (defineSecret).`);
  } else if (!params.has(name)) {
    problems.push(`${ENV_FILE}: ${name} não é param declarado nas Functions.`);
  } else if (looksLikeToken(value)) {
    problems.push(`${ENV_FILE}: ${name} tem valor com cara de token ou credencial.`);
  }
}

if (existsSync(envPath)) {
  for (const [name, type] of params) {
    const value = env.get(name);
    if (value === undefined || value === '') {
      problems.push(`${ENV_FILE}: ${name} sem valor (o deploy sem interação falharia).`);
    } else if (!validFor(type, value)) {
      problems.push(`${ENV_FILE}: ${name} inválido para define${type}.`);
    } else if (/URL$/.test(name) && !validHttpsUrl(value)) {
      problems.push(`${ENV_FILE}: ${name} precisa ser URL https absoluta.`);
    }
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`::error::${problem}`);
  process.exit(1);
}
