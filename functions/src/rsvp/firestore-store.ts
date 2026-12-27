import { Timestamp, type DocumentData, type Firestore } from 'firebase-admin/firestore';
import { hmacSha256 } from './hash';
import {
  COLLECTIONS,
  type RateLimiter,
  type RsvpRepository,
  type RsvpTransaction,
  type StoredResponse,
  type StoredSession,
} from './store';

function toResponse(data: DocumentData | undefined): StoredResponse | null {
  if (!data) {
    return null;
  }
  return {
    name: String(data['name']),
    attending: data['attending'] === true,
    createdAt: (data['createdAt'] as Timestamp).toDate(),
    updatedAt: (data['updatedAt'] as Timestamp).toDate(),
  };
}

function toSession(data: DocumentData | undefined): StoredSession | null {
  if (!data) {
    return null;
  }
  return {
    responseKey: String(data['responseKey']),
    createdAt: (data['createdAt'] as Timestamp).toDate(),
    expireAt: (data['expireAt'] as Timestamp).toDate(),
  };
}

/** Repositório de produção, pelo Admin SDK (as regras fecham tudo ao cliente). */
export class FirestoreRsvpRepository implements RsvpRepository {
  constructor(private readonly db: Firestore) {}

  private responses() {
    return this.db.collection(COLLECTIONS.responses);
  }

  private documents() {
    return this.db.collection(COLLECTIONS.documents);
  }

  private sessions() {
    return this.db.collection(COLLECTIONS.sessions);
  }

  runTransaction<T>(fn: (tx: RsvpTransaction) => Promise<T>): Promise<T> {
    return this.db.runTransaction(async (t) => {
      const tx: RsvpTransaction = {
        getSession: async (hash) => toSession((await t.get(this.sessions().doc(hash))).data()),
        getResponse: async (key) => toResponse((await t.get(this.responses().doc(key))).data()),
        setResponse: (key, data) => {
          t.set(this.responses().doc(key), {
            ...data,
            createdAt: Timestamp.fromDate(data.createdAt),
            updatedAt: Timestamp.fromDate(data.updatedAt),
          });
        },
        deleteResponse: (key) => {
          t.delete(this.responses().doc(key));
        },
        setDocument: (key, data) => {
          t.set(this.documents().doc(key), {
            ...data,
            createdAt: Timestamp.fromDate(data.createdAt),
          });
        },
        deleteDocument: (key) => {
          t.delete(this.documents().doc(key));
        },
        setSession: (hash, data) => {
          t.set(this.sessions().doc(hash), {
            ...data,
            createdAt: Timestamp.fromDate(data.createdAt),
            expireAt: Timestamp.fromDate(data.expireAt),
          });
        },
      };
      return fn(tx);
    });
  }

  async getSessionWithResponse(
    tokenHash: string,
  ): Promise<{ session: StoredSession; response: StoredResponse | null } | null> {
    const session = toSession((await this.sessions().doc(tokenHash).get()).data());
    if (session === null) {
      return null;
    }
    const response = toResponse((await this.responses().doc(session.responseKey).get()).data());
    return { session, response };
  }
}

/**
 * Janela fixa por IP. O ID do documento é o HMAC-SHA-256 do IP com a chave secreta; o IP nunca é
 * gravado. expireAt marca o fim da janela, e o descarte diário apaga as janelas vencidas.
 */
export class FirestoreRateLimiter implements RateLimiter {
  constructor(
    private readonly db: Firestore,
    private readonly options: { max: number; windowMs: number; key: string },
  ) {}

  hit(ip: string, now: Date): Promise<boolean> {
    const ref = this.db.collection(COLLECTIONS.rateLimits).doc(hmacSha256(this.options.key, ip));
    return this.db.runTransaction(async (t) => {
      const data = (await t.get(ref)).data();
      const start = data ? (data['windowStart'] as Timestamp) : null;
      const inWindow = start !== null && now.getTime() - start.toMillis() < this.options.windowMs;
      const count = inWindow ? Number(data?.['count']) + 1 : 1;
      const windowStart = inWindow ? start : Timestamp.fromDate(now);
      t.set(ref, {
        windowStart,
        count,
        expireAt: Timestamp.fromMillis(windowStart.toMillis() + this.options.windowMs),
      });
      return count <= this.options.max;
    });
  }
}
