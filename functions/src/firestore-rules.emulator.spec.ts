import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';

// O rules-unit-testing devolve o Firestore com o tipo da API compat; as funções modulares aceitam
// a mesma instância.
type Ctx = ReturnType<RulesTestEnvironment['unauthenticatedContext']>;
const firestoreOf = (ctx: Ctx) => ctx.firestore() as unknown as Firestore;

let env: RulesTestEnvironment;

beforeAll(async () => {
  const [host, port] = (process.env['FIRESTORE_EMULATOR_HOST'] ?? '').split(':');
  env = await initializeTestEnvironment({
    projectId: 'demo-rules-spec',
    firestore: {
      rules: readFileSync(resolve(import.meta.dirname, '../../firestore.rules'), 'utf8'),
      ...(host && port ? { host, port: Number(port) } : {}),
    },
  });
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = firestoreOf(ctx);
    await setDoc(doc(db, 'gifts/tacas'), { name: 'Par de taças', priceCents: 12000 });
    await setDoc(doc(db, 'reservations/r1'), { giftId: 'tacas', status: 'active' });
    await setDoc(doc(db, 'donors/r1'), { name: 'Ana', email: 'ana@example.com' });
    await setDoc(doc(db, 'refunds/1'), { reservationId: 'r1' });
  });
});

afterAll(async () => {
  await env.cleanup();
});

describe('regras do Firestore', () => {
  const visitors = [
    ['visitante anônimo', () => firestoreOf(env.unauthenticatedContext())],
    ['usuário autenticado', () => firestoreOf(env.authenticatedContext('alguem'))],
  ] as const;

  describe.each(visitors)('%s', (_nome, firestore) => {
    // O catálogo só sai pela api (Admin SDK), que respeita a flag da lista (#20). Direto pelo
    // Firestore, nem com a flag ligada: presentes em cadastro nunca vazam.
    describe.each([
      ['com a flag desligada', null],
      ['com a flag ligada', true],
    ] as const)('catálogo de presentes %s', (_estado, flag) => {
      beforeEach(async () => {
        if (flag === null) return;
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(doc(firestoreOf(ctx), 'config/site'), { giftsEnabled: flag });
        });
      });

      it('não lê o catálogo', async () => {
        const db = firestore();
        await assertFails(getDoc(doc(db, 'gifts/tacas')));
        await assertFails(getDocs(collection(db, 'gifts')));
      });

      it('não escreve no catálogo', async () => {
        const db = firestore();
        await assertFails(setDoc(doc(db, 'gifts/novo'), { name: 'x' }));
        await assertFails(updateDoc(doc(db, 'gifts/tacas'), { quantityRemaining: 99 }));
        await assertFails(deleteDoc(doc(db, 'gifts/tacas')));
      });
    });

    it.each(['reservations/r1', 'donors/r1', 'refunds/1'])(
      'não lê nem escreve %s',
      async (path) => {
        const db = firestore();
        const name = path.split('/')[0] as string;
        await assertFails(getDoc(doc(db, path)));
        await assertFails(getDocs(collection(db, name)));
        await assertFails(setDoc(doc(db, path), { x: 1 }));
        await assertFails(setDoc(doc(db, `${name}/novo`), { x: 1 }));
      },
    );

    it.each([true, false])(
      'não lê config/site com giftsEnabled = %s: o site lê a flag só por /api/site (#20)',
      async (giftsEnabled) => {
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(doc(firestoreOf(ctx), 'config/site'), { giftsEnabled });
        });
        await assertFails(getDoc(doc(firestore(), 'config/site')));
      },
    );

    it('não lista config nem lê outros documentos de config', async () => {
      const db = firestore();
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(firestoreOf(ctx), 'config/site'), { giftsEnabled: true });
        await setDoc(doc(firestoreOf(ctx), 'config/outro'), { giftsEnabled: true });
      });
      await assertFails(getDocs(collection(db, 'config')));
      await assertFails(getDoc(doc(db, 'config/outro')));
    });

    it('não liga nem apaga a flag', async () => {
      const db = firestore();
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(firestoreOf(ctx), 'config/site'), { giftsEnabled: false });
      });
      await assertFails(setDoc(doc(db, 'config/site'), { giftsEnabled: true }));
      await assertFails(updateDoc(doc(db, 'config/site'), { giftsEnabled: true }));
      await assertFails(deleteDoc(doc(db, 'config/site')));
      await assertFails(setDoc(doc(db, 'config/novo'), { giftsEnabled: true }));
    });

    it('não lê nem escreve coleções desconhecidas', async () => {
      const db = firestore();
      await assertFails(getDoc(doc(db, 'outra/coisa')));
      await assertFails(setDoc(doc(db, 'outra/coisa'), { x: 1 }));
    });
  });
});
