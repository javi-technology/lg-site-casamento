// Garante em functions/.secret.local (ignorado pelo git) os segredos fictícios dos emuladores, para
// as funções não tentarem o Secret Manager real: a chave do HMAC do IP do RSVP (#5) e as
// credenciais falsas do Mercado Pago (#6). Só acrescenta o que falta; nunca troca um valor existente.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import console from 'node:console';
import { URL } from 'node:url';

const DEFAULTS = {
  RSVP_IP_HMAC_KEY: 'emulador-chave-de-desenvolvimento',
  MERCADO_PAGO_ACCESS_TOKEN: 'fake-emulador',
  MERCADO_PAGO_PUBLIC_KEY: 'TEST-chave-publica-emulador',
  MERCADO_PAGO_WEBHOOK_SECRET: 'segredo-emulador',
};

const path = new URL('../functions/.secret.local', import.meta.url);
const current = existsSync(path) ? readFileSync(path, 'utf8') : '';
const present = new Set(
  current
    .split('\n')
    .map((line) => line.split('=')[0]?.trim())
    .filter(Boolean),
);
const missing = Object.entries(DEFAULTS).filter(([key]) => !present.has(key));
if (missing.length > 0) {
  const prefix = current && !current.endsWith('\n') ? '\n' : '';
  writeFileSync(
    path,
    current + prefix + missing.map(([key, value]) => `${key}=${value}\n`).join(''),
  );
  console.log(
    `functions/.secret.local: acrescentados ${missing.map(([key]) => key).join(', ')} (valores de desenvolvimento)`,
  );
}
