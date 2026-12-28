import type { Request } from 'firebase-functions/v2/https';
import type { Response } from 'express';
import { clientIp } from './client-ip';
import { readSession, submitRsvp, type Result, type RsvpDeps } from './service';

/** Logger sem dados pessoais: só eventos e códigos, nunca nome, documento, IP ou token. */
export interface SafeLog {
  info(event: string, fields: Record<string, string | number | boolean>): void;
  error(event: string, fields: Record<string, string | number | boolean>): void;
}

export interface HttpDeps extends RsvpDeps {
  log: SafeLog;
}

/** POST /api/rsvp grava a resposta; POST /api/rsvp/session lê a resposta da própria sessão. */
export async function handleRsvp(req: Request, res: Response, deps: HttpDeps): Promise<void> {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'method-not-allowed' });
    return;
  }
  const isSession = /\/session\/*$/.test(req.path);
  try {
    const ip = clientIp(req);
    let result: Result<unknown>;
    if (!isSession) {
      result = await submitRsvp(req.body, ip, deps);
    } else if (await deps.limiter.hit(`session|${ip}`, deps.now())) {
      // Leituras de sessão têm uma janela própria, para recarregar a página não gastar envios.
      result = await readSession(req.body, deps);
    } else {
      result = { status: 429, body: { ok: false, error: 'rate-limited' } };
    }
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
