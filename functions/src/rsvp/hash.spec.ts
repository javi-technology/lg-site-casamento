import { hmacSha256, sha256 } from './hash';

describe('hmacSha256', () => {
  it('depende da chave secreta e não é o SHA-256 puro do valor', () => {
    const a = hmacSha256('chave-a', '10.0.0.1');

    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(hmacSha256('chave-a', '10.0.0.1'));
    expect(a).not.toBe(hmacSha256('chave-b', '10.0.0.1'));
    expect(a).not.toBe(sha256('10.0.0.1'));
  });
});
