// Smoke da lista de presentes nos emuladores: Hosting (rewrite /api/**) -> função api -> Firestore.
// Roda depois do smoke do RSVP em `npm run emulators:smoke`, para provar que /api/rsvp e /api/**
// convivem na mesma função. Não chama o Mercado Pago e não imprime dados pessoais.
/* global fetch */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import console from 'node:console';
import process from 'node:process';

const hub = process.env.FIREBASE_EMULATOR_HUB;
assert.ok(hub, 'rode por firebase emulators:exec');
const emulators = await (await fetch(`http://${hub}/emulators`)).json();
assert.ok(emulators.hosting, 'emulador de Hosting não está rodando');
const base = `http://${emulators.hosting.host}:${String(emulators.hosting.port)}`;

const page = await fetch(`${base}/lista-de-presentes`);
assert.equal(page.status, 200, 'a SPA responde em /lista-de-presentes');

// Flag da lista de presentes (#20): desligada por padrão, as rotas de presentes somem.
const flagOff = await fetch(`${base}/api/site`);
assert.equal(flagOff.status, 200, `/api/site: status ${String(flagOff.status)}`);
assert.deepEqual(await flagOff.json(), { giftsEnabled: false }, 'flag desligada por padrão');
for (const path of ['/api/presentes', '/api/config']) {
  const blocked = await fetch(`${base}${path}`);
  assert.equal(
    blocked.status,
    404,
    `${path} com a flag desligada: status ${String(blocked.status)}`,
  );
}

// Liga a flag e cadastra um presente direto no emulador do Firestore (owner ignora as regras).
assert.ok(emulators.firestore, 'emulador do Firestore não está rodando');
const project = process.env.GCLOUD_PROJECT ?? 'demo-lg-site-casamento';
const documents = `http://${emulators.firestore.host}:${String(emulators.firestore.port)}/v1/projects/${project}/databases/(default)/documents`;
async function writeDoc(path, fields) {
  const response = await fetch(`${documents}/${path}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  assert.ok(response.ok, `falha ao gravar ${path} no emulador: ${String(response.status)}`);
}
await writeDoc('gifts/smoke', {
  name: { stringValue: 'Presente do smoke (exemplo)' },
  imageUrl: { stringValue: '/presentes-exemplo/tacas.svg' },
  priceCents: { integerValue: '12000' },
  quantityTotal: { integerValue: '1' },
  quantityRemaining: { integerValue: '1' },
  quantityReserved: { integerValue: '0' },
  order: { integerValue: '1' },
  example: { booleanValue: true },
});
await writeDoc('config/site', { giftsEnabled: { booleanValue: true } });
const flagOn = await fetch(`${base}/api/site`);
assert.deepEqual(await flagOn.json(), { giftsEnabled: true }, 'flag ligada com catálogo');

const config = await fetch(`${base}/api/config`);
assert.equal(config.status, 200, `/api/config: status ${String(config.status)}`);
const body = await config.json();
assert.equal(typeof body.publicKey, 'string', '/api/config traz a public key');
assert.equal(typeof body.durations?.reservationMinutes, 'number', '/api/config traz as durações');

const gifts = await fetch(`${base}/api/presentes`);
assert.equal(gifts.status, 200, `/api/presentes: status ${String(gifts.status)}`);
assert.ok(Array.isArray((await gifts.json()).gifts), '/api/presentes traz a lista');

const status = await fetch(`${base}/api/reservas/status`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ clientKey: randomUUID() }),
});
assert.equal(status.status, 404, 'chave desconhecida não vê reserva nenhuma');

// Health e webhook do Mercado Pago também respondem pela função api (#18).
const health = await fetch(`${base}/api/health`);
assert.equal(health.status, 200, `/api/health: status ${String(health.status)}`);
assert.deepEqual(await health.json(), { ok: true }, '/api/health traz { ok: true }');

const webhook = await fetch(`${base}/api/webhooks/mercado-pago?data.id=1&type=payment`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ type: 'payment', data: { id: '1' } }),
});
assert.equal(webhook.status, 401, 'o webhook recusa notificação sem assinatura');

console.log('smoke da lista de presentes, health e webhook ok');
