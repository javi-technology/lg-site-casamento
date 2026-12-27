// Cria functions/.secret.local (ignorado pelo git) com uma chave fictícia para os emuladores,
// para a função rsvp não tentar o Secret Manager real. Não sobrescreve um arquivo existente.
import { existsSync, writeFileSync } from 'node:fs';
import console from 'node:console';
import { URL } from 'node:url';

const path = new URL('../functions/.secret.local', import.meta.url);
if (!existsSync(path)) {
  writeFileSync(path, 'RSVP_IP_HMAC_KEY=emulador-chave-de-desenvolvimento\n');
  console.log('functions/.secret.local criado com a chave de desenvolvimento dos emuladores');
}
