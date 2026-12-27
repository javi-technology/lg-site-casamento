// Smoke da lista de presentes nos emuladores: Hosting (rewrite /api/**) -> função api -> Firestore.
// Roda depois do smoke do RSVP em `npm run emulators:smoke`, para provar que /api/rsvp e /api/**
// convivem. Não chama o Mercado Pago e não imprime dados pessoais.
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

console.log('smoke da lista de presentes ok');
