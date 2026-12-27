import type { Request } from 'firebase-functions/v2/https';
import type { Response } from 'express';

export interface FakeRequestInit {
  method?: string;
  path?: string;
  body?: unknown;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  ip?: string;
}

export function fakeRequest(init: FakeRequestInit = {}): Request {
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(init.headers ?? {})) headers[k.toLowerCase()] = v;
  return {
    method: init.method ?? 'GET',
    path: init.path ?? '/',
    body: init.body,
    query: init.query ?? {},
    headers,
    ip: init.ip ?? '203.0.113.10',
    get: (name: string) => headers[name.toLowerCase()],
    header: (name: string) => headers[name.toLowerCase()],
  } as unknown as Request;
}

export interface FakeResponse {
  statusCode: number;
  body: unknown;
  headers: Record<string, string>;
}

export function fakeResponse(): { res: Response; out: FakeResponse } {
  const out: FakeResponse = { statusCode: 200, body: undefined, headers: {} };
  const res = {
    status(code: number) {
      out.statusCode = code;
      return res;
    },
    json(body: unknown) {
      out.body = body;
      return res;
    },
    send(body: unknown) {
      out.body = body;
      return res;
    },
    end() {
      return res;
    },
    set(name: string, value: string) {
      out.headers[name.toLowerCase()] = value;
      return res;
    },
  };
  return { res: res as unknown as Response, out };
}
