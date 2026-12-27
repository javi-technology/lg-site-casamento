import type { Request } from 'firebase-functions/v2/https';
import type { Response } from 'express';
import { readSession, submitRsvp, type Result, type RsvpDeps } from './service';

/** Logger sem dados pessoais: só eventos e códigos, nunca nome, documento, IP ou token. */
export interface SafeLog {
  info(event: string, fields: Record<string, string | number | boolean>): void;
  error(event: string, fields: Record<string, string | number | boolean>): void;
}

export interface HttpDeps extends RsvpDeps {
  log: SafeLog;
}

function clientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  return first !== undefined && first !== '' ? first : (req.ip ?? 'unknown');
}

/** POST /api/rsvp grava a resposta; POST /api/rsvp/session lê a resposta da própria sessão. */
export async function handleRsvp(req: Request, res: Response, deps: HttpDeps): Promise<void> {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'method-not-allowed' });
    return;
  }
  const isSession = req.path.endsWith('/session');
  try {
    const result: Result<unknown> = isSession
      ? await readSession(req.body, deps)
      : await submitRsvp(req.body, clientIp(req), deps);
    deps.log.info(isSession ? 'rsvp.session' : 'rsvp.submit', { status: result.status });
    res.status(result.status).json(result.body);
  } catch (error) {
    // A mensagem do erro pode carregar dados da requisição; registra só o tipo.
    deps.log.error(isSession ? 'rsvp.session.failed' : 'rsvp.submit.failed', {
      type: error instanceof Error ? error.name : typeof error,
    });
    res.status(503).json({ ok: false, error: 'unavailable' });
  }
}
