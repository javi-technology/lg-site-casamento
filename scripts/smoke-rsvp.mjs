// Smoke da confirmação de presença nos emuladores: Hosting (rewrite /api/rsvp) -> Function -> Firestore.
// Rode com `npm run emulators:smoke` (firebase emulators:exec define FIREBASE_EMULATOR_HUB).
// Não imprime dados pessoais: só status e verificações.
/* global fetch */
import assert from 'node:assert/strict';
import console from 'node:console';
import process from 'node:process';

const hub = process.env.FIREBASE_EMULATOR_HUB;
assert.ok(hub, 'rode por firebase emulators:exec');
const emulators = await (await fetch(`http://${hub}/emulators`)).json();
const hosting = emulators.hosting;
assert.ok(hosting, 'emulador de Hosting não está rodando');
const base = `http://${hosting.host}:${hosting.port}`;

const deadlinePassed = Date.now() > new Date('2027-01-13T23:59:59.999-03:00').getTime();

async function post(path, body) {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, text: await res.text() };
}

const page = await fetch(`${base}/confirmar-presenca`);
assert.equal(page.status, 200, 'a SPA responde em /confirmar-presenca');

const suffix = String(Date.now());
const confirm = await post('/api/rsvp', {
  name: `Teste Smoke${suffix}`,
  attending: true,
  document: '529.982.247-25',
  website: '',
});

if (deadlinePassed) {
  assert.equal(confirm.status, 410, 'depois do prazo o servidor recusa');
  console.log('smoke ok (prazo encerrado: 410)');
  process.exit(0);
}

assert.equal(confirm.status, 200, `confirmação: status ${String(confirm.status)}`);
assert.ok(!confirm.text.includes('52998224725'), 'a resposta não traz o documento');
const { editToken } = JSON.parse(confirm.text);
assert.equal(typeof editToken, 'string');

const session = await post('/api/rsvp/session', { editToken });
assert.equal(session.status, 200, 'a sessão de edição lê a própria resposta');
assert.ok(!session.text.includes('52998224725'), 'a sessão não traz o documento');

const duplicate = await post('/api/rsvp', {
  name: `teste smoke${suffix}`,
  attending: false,
  website: '',
});
assert.equal(duplicate.status, 409, 'mesmo nome fora da sessão é recusado');

const changed = await post('/api/rsvp', {
  name: `Teste Smoke${suffix}`,
  attending: false,
  editToken,
  website: '',
});
assert.equal(changed.status, 200, 'alteração na mesma sessão');
assert.equal(JSON.parse(changed.text).updated, true);

const invalid = await post('/api/rsvp', {
  name: `Outra Pessoa${suffix}`,
  attending: true,
  document: '111.111.111-11',
  website: '',
});
assert.equal(invalid.status, 400, 'CPF inválido é recusado no servidor');
assert.ok(!invalid.text.includes('11111111111'), 'o erro não ecoa o documento');

console.log('smoke ok');
