import type {
  RateLimiter,
  RsvpRepository,
  RsvpTransaction,
  StoredDocument,
  StoredResponse,
  StoredSession,
} from './store';
import { hmacSha256 } from './hash';

/** Repositório em memória para os testes de unidade; o de produção é o do Firestore. */
export class MemoryRsvpRepository implements RsvpRepository {
  readonly responses = new Map<string, StoredResponse>();
  readonly documents = new Map<string, StoredDocument>();
  readonly sessions = new Map<string, StoredSession>();

  async runTransaction<T>(fn: (tx: RsvpTransaction) => Promise<T>): Promise<T> {
    const writes: (() => void)[] = [];
    const tx: RsvpTransaction = {
      getSession: (hash) => Promise.resolve(this.sessions.get(hash) ?? null),
      getResponse: (key) => Promise.resolve(this.responses.get(key) ?? null),
      setResponse: (key, data) => writes.push(() => this.responses.set(key, data)),
      deleteResponse: (key) => writes.push(() => this.responses.delete(key)),
      setDocument: (key, data) => writes.push(() => this.documents.set(key, data)),
      deleteDocument: (key) => writes.push(() => this.documents.delete(key)),
      setSession: (hash, data) => writes.push(() => this.sessions.set(hash, data)),
    };
    const result = await fn(tx);
    writes.forEach((write) => {
      write();
    });
    return result;
  }

  getSessionWithResponse(
    tokenHash: string,
  ): Promise<{ session: StoredSession; response: StoredResponse | null } | null> {
    const session = this.sessions.get(tokenHash);
    return Promise.resolve(
      session ? { session, response: this.responses.get(session.responseKey) ?? null } : null,
    );
  }
}

export class MemoryRateLimiter implements RateLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(private readonly options: { max: number; windowMs: number; key: string }) {}

  hit(ip: string, now: Date): Promise<boolean> {
    const key = hmacSha256(this.options.key, ip);
    const current = this.windows.get(key);
    const nowMs = now.getTime();
    const window =
      current && nowMs - current.start < this.options.windowMs
        ? { start: current.start, count: current.count + 1 }
        : { start: nowMs, count: 1 };
    this.windows.set(key, window);
    return Promise.resolve(window.count <= this.options.max);
  }
}
