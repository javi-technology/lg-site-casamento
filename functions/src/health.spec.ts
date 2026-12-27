import type { Request } from 'firebase-functions/v2/https';
import type { Response } from 'express';
import { handleHealth } from './health';

function fakeResponse() {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
  };
  return res;
}

describe('health', () => {
  it('responde 200 com { ok: true }', () => {
    const res = fakeResponse();

    handleHealth({ method: 'GET' } as unknown as Request, res as unknown as Response);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });
});
