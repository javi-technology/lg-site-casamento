import type { Request } from 'firebase-functions/v2/https';
import type { Response } from 'express';

/** Verificação de saúde: prova que a estrutura das Functions responde. */
export function handleHealth(_req: Request, res: Response): void {
  res.status(200).json({ ok: true });
}
