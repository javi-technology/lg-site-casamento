import { parseDocument, type DocumentError, type ParsedDocument } from './document';
import { isBeforeDeadline } from './dates';
import { sha256 } from './hash';
import { cleanName, hasFirstAndLastName, MAX_NAME_LENGTH, nameKey } from './name';
import type { RateLimiter, RsvpRepository } from './store';

export interface RsvpDeps {
  repo: RsvpRepository;
  limiter: RateLimiter;
  now: () => Date;
  newToken: () => string;
}

export interface FieldErrors {
  name?: 'missing' | 'first-last' | 'too-long';
  attending?: 'missing';
  document?: DocumentError;
}

export type SubmitBody =
  | { ok: true; editToken: string; name: string; attending: boolean; updated: boolean }
  | { ok: false; error: 'invalid'; fields: FieldErrors }
  | { ok: false; error: 'duplicate-name' | 'deadline' | 'rate-limited' };

export type SessionBody =
  { ok: true; name: string; attending: boolean } | { ok: false; error: 'not-found' };

export interface Result<B> {
  status: number;
  body: B;
}

interface ValidSubmission {
  name: string;
  attending: boolean;
  document: Extract<ParsedDocument, { ok: true }> | null;
  editToken: string | null;
}

function asRecord(input: unknown): Record<string, unknown> {
  return typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
}

function validate(
  body: Record<string, unknown>,
): { ok: true; value: ValidSubmission } | { ok: false; fields: FieldErrors } {
  const errors: FieldErrors = {};
  const name = typeof body['name'] === 'string' ? cleanName(body['name']) : '';
  if (name === '') {
    errors.name = 'missing';
  } else if (name.length > MAX_NAME_LENGTH) {
    errors.name = 'too-long';
  } else if (!hasFirstAndLastName(name)) {
    errors.name = 'first-last';
  }

  const attending = body['attending'];
  if (typeof attending !== 'boolean') {
    errors.attending = 'missing';
  }

  // Documento só para quem confirma. Na recusa, o que vier é ignorado e nunca gravado.
  let document: ValidSubmission['document'] = null;
  if (attending === true) {
    const parsed = parseDocument(body['document']);
    if (parsed.ok) {
      document = parsed;
    } else {
      errors.document = parsed.error;
    }
  }

  if (Object.keys(errors).length > 0 || typeof attending !== 'boolean') {
    return { ok: false, fields: errors };
  }
  const editToken = typeof body['editToken'] === 'string' ? body['editToken'] : null;
  return { ok: true, value: { name, attending, document, editToken } };
}

export async function submitRsvp(
  input: unknown,
  ip: string,
  deps: RsvpDeps,
): Promise<Result<SubmitBody>> {
  const now = deps.now();
  if (!(await deps.limiter.hit(ip, now))) {
    return { status: 429, body: { ok: false, error: 'rate-limited' } };
  }

  const body = asRecord(input);
  const honeypot = body['website'];
  if (typeof honeypot === 'string' && honeypot.trim() !== '') {
    // Robôs recebem um sucesso falso; nada é gravado.
    return {
      status: 200,
      body: {
        ok: true,
        editToken: deps.newToken(),
        name: typeof body['name'] === 'string' ? cleanName(body['name']) : '',
        attending: body['attending'] === true,
        updated: false,
      },
    };
  }

  if (!isBeforeDeadline(now)) {
    return { status: 410, body: { ok: false, error: 'deadline' } };
  }

  const validation = validate(body);
  if (!validation.ok) {
    return { status: 400, body: { ok: false, error: 'invalid', fields: validation.fields } };
  }
  const valid = validation.value;

  const key = nameKey(valid.name);
  return deps.repo.runTransaction<Result<SubmitBody>>(async (tx) => {
    const tokenHash = valid.editToken === null ? null : sha256(valid.editToken);
    const session = tokenHash === null ? null : await tx.getSession(tokenHash);
    const previousKey = session?.responseKey ?? null;
    const previous = previousKey === null ? null : await tx.getResponse(previousKey);
    const existing = previousKey === key ? previous : await tx.getResponse(key);

    if (existing !== null && previousKey !== key) {
      return { status: 409, body: { ok: false, error: 'duplicate-name' } };
    }

    if (previousKey !== null && previousKey !== key) {
      // O nome mudou: a resposta (e o documento) vão para a chave do novo nome.
      tx.deleteResponse(previousKey);
      tx.deleteDocument(previousKey);
    }

    const createdAt = previous?.createdAt ?? now;
    tx.setResponse(key, {
      name: valid.name,
      attending: valid.attending,
      createdAt,
      updatedAt: now,
    });
    if (valid.document) {
      tx.setDocument(key, {
        type: valid.document.type,
        value: valid.document.value,
        createdAt: now,
      });
    } else {
      tx.deleteDocument(key);
    }

    const editToken = session && valid.editToken !== null ? valid.editToken : deps.newToken();
    tx.setSession(tokenHash && session ? tokenHash : sha256(editToken), {
      responseKey: key,
      createdAt: session?.createdAt ?? now,
    });

    return {
      status: 200,
      body: {
        ok: true,
        editToken,
        name: valid.name,
        attending: valid.attending,
        updated: previous !== null,
      },
    };
  });
}

export async function readSession(
  input: unknown,
  deps: Pick<RsvpDeps, 'repo'>,
): Promise<Result<SessionBody>> {
  const token = asRecord(input)['editToken'];
  const response =
    typeof token === 'string' && token !== ''
      ? await deps.repo.getSessionResponse(sha256(token))
      : null;
  if (response === null) {
    return { status: 404, body: { ok: false, error: 'not-found' } };
  }
  return { status: 200, body: { ok: true, name: response.name, attending: response.attending } };
}
