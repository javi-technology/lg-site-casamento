import { inject, Injectable, InjectionToken } from '@angular/core';
import type { DocumentError } from './document';

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

/** fetch injetável, para os testes simularem o servidor. */
export const FETCH = new InjectionToken<FetchFn>('FETCH', {
  providedIn: 'root',
  factory: () => (url, init) => fetch(url, init),
});

export interface SubmitPayload {
  name: string;
  attending: boolean;
  /** Só quando confirma presença. */
  document?: string;
  /** Token da sessão de edição, só ao alterar. */
  editToken?: string;
  /** Honeypot: pessoas não veem nem preenchem. */
  website: string;
}

export interface FieldErrors {
  name?: 'missing' | 'first-last' | 'too-long';
  attending?: 'missing';
  document?: DocumentError;
}

export type SubmitOutcome =
  | { kind: 'ok'; editToken: string; name: string; attending: boolean; updated: boolean }
  | { kind: 'invalid'; fields: FieldErrors }
  | { kind: 'duplicate-name' }
  | { kind: 'session-expired' }
  | { kind: 'deadline' }
  | { kind: 'network' };

export type SessionOutcome =
  { kind: 'ok'; name: string; attending: boolean } | { kind: 'not-found' } | { kind: 'network' };

type Json = Record<string, unknown>;

/** Aceita só os códigos de erro conhecidos que o servidor devolve. */
function toFieldErrors(value: unknown): FieldErrors {
  const fields = (typeof value === 'object' && value !== null ? value : {}) as Json;
  const errors: FieldErrors = {};
  const { name, attending, document } = fields;
  if (name === 'missing' || name === 'first-last' || name === 'too-long') {
    errors.name = name;
  }
  if (attending === 'missing') {
    errors.attending = attending;
  }
  if (document === 'missing' || document === 'invalid-cpf' || document === 'invalid-rg') {
    errors.document = document;
  }
  return errors;
}

@Injectable({ providedIn: 'root' })
export class RsvpApi {
  private readonly fetch = inject(FETCH);

  async submit(payload: SubmitPayload): Promise<SubmitOutcome> {
    const reply = await this.post('/api/rsvp', payload);
    if (!reply) {
      return { kind: 'network' };
    }
    const { status, body } = reply;
    if (status === 200 && body['ok'] === true && typeof body['editToken'] === 'string') {
      return {
        kind: 'ok',
        editToken: body['editToken'],
        name: String(body['name']),
        attending: body['attending'] === true,
        updated: body['updated'] === true,
      };
    }
    if (status === 400 && body['error'] === 'invalid') {
      return { kind: 'invalid', fields: toFieldErrors(body['fields']) };
    }
    if (status === 409) {
      return body['error'] === 'session-expired'
        ? { kind: 'session-expired' }
        : { kind: 'duplicate-name' };
    }
    if (status === 410) {
      return { kind: 'deadline' };
    }
    return { kind: 'network' };
  }

  async session(editToken: string): Promise<SessionOutcome> {
    const reply = await this.post('/api/rsvp/session', { editToken });
    if (reply?.status === 200 && reply.body['ok'] === true) {
      return {
        kind: 'ok',
        name: String(reply.body['name']),
        attending: reply.body['attending'] === true,
      };
    }
    return reply?.status === 404 ? { kind: 'not-found' } : { kind: 'network' };
  }

  /** POST em JSON. Falha de rede ou corpo que não é JSON viram null. */
  private async post(
    url: string,
    payload: unknown,
  ): Promise<{ status: number; body: Json } | null> {
    try {
      const response = await this.fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = (await response.json()) as unknown;
      return typeof body === 'object' && body !== null
        ? { status: response.status, body: body as Json }
        : null;
    } catch {
      return null;
    }
  }
}
