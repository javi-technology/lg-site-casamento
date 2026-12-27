import type { DocumentType } from './document';

/** Coleções do Firestore. Todas fechadas ao cliente; só o Admin SDK lê e escreve. */
export const COLLECTIONS = {
  /** Resposta: nome e se vai comparecer. ID = SHA-256 do nome normalizado. */
  responses: 'rsvpResponses',
  /** Documento (RG ou CPF) de quem confirmou. Mesmo ID da resposta. Área restrita. */
  documents: 'rsvpDocuments',
  /** Sessão de edição: ID = SHA-256 do token de edição, aponta para a resposta. */
  sessions: 'rsvpEditSessions',
  /** Janela do limite de envios. ID = HMAC-SHA-256 do IP com chave secreta (o IP não é gravado). */
  rateLimits: 'rsvpRateLimits',
} as const;

export interface StoredResponse {
  name: string;
  attending: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredDocument {
  type: DocumentType;
  value: string;
  createdAt: Date;
}

export interface StoredSession {
  responseKey: string;
  createdAt: Date;
  /** Depois disso o token não altera nem lê a resposta, e o descarte diário apaga a sessão. */
  expireAt: Date;
}

/** Operações de uma transação. Leituras antes de escritas, como no Firestore. */
export interface RsvpTransaction {
  getSession(tokenHash: string): Promise<StoredSession | null>;
  getResponse(key: string): Promise<StoredResponse | null>;
  setResponse(key: string, data: StoredResponse): void;
  deleteResponse(key: string): void;
  setDocument(key: string, data: StoredDocument): void;
  deleteDocument(key: string): void;
  setSession(tokenHash: string, data: StoredSession): void;
}

export interface RsvpRepository {
  runTransaction<T>(fn: (tx: RsvpTransaction) => Promise<T>): Promise<T>;
  /** Leitura fora de transação, para a sessão de edição. */
  getSessionWithResponse(
    tokenHash: string,
  ): Promise<{ session: StoredSession; response: StoredResponse | null } | null>;
}

export interface RateLimiter {
  /** Conta um envio do IP e diz se ainda está dentro do limite. */
  hit(ip: string, now: Date): Promise<boolean>;
}
