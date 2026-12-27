import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { PROJECT_ID } from './emulator-helpers';
import { COLLECTIONS } from './store';

let env: RulesTestEnvironment;

beforeAll(async () => {
  const [host, port] = (process.env['FIRESTORE_EMULATOR_HOST'] ?? '').split(':');
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host: host ?? '127.0.0.1',
      port: Number(port),
      rules: readFileSync(resolve(import.meta.dirname, '../../../firestore.rules'), 'utf8'),
    },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.collection(COLLECTIONS.responses).doc('k').set({ name: 'Ana Souza', attending: true });
    await db.collection(COLLECTIONS.documents).doc('k').set({ type: 'cpf', value: '52998224725' });
    await db.collection(COLLECTIONS.sessions).doc('h').set({ responseKey: 'k' });
    await db.collection(COLLECTIONS.rateLimits).doc('i').set({ count: 1 });
  });
});

afterAll(async () => {
  await env.cleanup();
});

const clients = {
  'visitante anônimo': () => env.unauthenticatedContext().firestore(),
  'usuário autenticado': () => env.authenticatedContext('convidado').firestore(),
};

describe.each(Object.entries(clients))('regras do Firestore: %s', (_label, client) => {
  it.each(Object.values(COLLECTIONS))('não lê nem lista %s', async (name) => {
    const db = client();
    const id = name === COLLECTIONS.sessions ? 'h' : name === COLLECTIONS.rateLimits ? 'i' : 'k';
    await assertFails(db.collection(name).doc(id).get());
    await assertFails(db.collection(name).get());
  });

  it.each(Object.values(COLLECTIONS))('não cria, altera nem apaga em %s', async (name) => {
    const db = client();
    await assertFails(db.collection(name).doc('novo').set({ x: 1 }));
    await assertFails(db.collection(name).doc('k').set({ x: 1 }));
    await assertFails(db.collection(name).doc('k').delete());
  });
});
