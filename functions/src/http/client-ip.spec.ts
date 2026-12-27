import { clientIp } from './client-ip';

const req = (headers: Record<string, string | string[]> = {}, ip?: string) => ({ headers, ip });

describe('clientIp', () => {
  it('prefere o fastly-client-ip, que o Firebase Hosting preenche', () => {
    expect(
      clientIp(
        req({ 'fastly-client-ip': '198.51.100.7', 'x-forwarded-for': '1.2.3.4, 198.51.100.9' }),
      ),
    ).toBe('198.51.100.7');
  });

  it('sem fastly-client-ip, usa o último item do x-forwarded-for (o que o proxy acrescentou)', () => {
    expect(clientIp(req({ 'x-forwarded-for': '1.2.3.4, 198.51.100.9' }))).toBe('198.51.100.9');
    expect(clientIp(req({ 'x-forwarded-for': ['1.2.3.4', '198.51.100.9'] }))).toBe('198.51.100.9');
  });

  it('sem cabeçalhos, usa o req.ip', () => {
    expect(clientIp(req({}, '203.0.113.5'))).toBe('203.0.113.5');
  });

  it('sem nada, devolve um valor fixo (todos dividem o mesmo limite)', () => {
    expect(clientIp(req())).toBe('desconhecido');
    expect(clientIp(req({ 'x-forwarded-for': ' , ' }))).toBe('desconhecido');
  });

  it('agrupa IPv6 pelo prefixo /64', () => {
    expect(clientIp(req({ 'fastly-client-ip': '2001:db8:abcd:12:1:2:3:4' }))).toBe(
      '2001:db8:abcd:12::/64',
    );
    expect(clientIp(req({ 'fastly-client-ip': '2001:DB8:abcd:12::99' }))).toBe(
      '2001:db8:abcd:12::/64',
    );
    expect(clientIp(req({ 'fastly-client-ip': '2001:db8::1' }))).toBe('2001:db8:0:0::/64');
    expect(clientIp(req({}, '::1'))).toBe('0:0:0:0::/64');
  });

  it('trata IPv4 mapeado em IPv6 como IPv4', () => {
    expect(clientIp(req({}, '::ffff:203.0.113.5'))).toBe('203.0.113.5');
    expect(clientIp(req({}, '::ffff:cb00:7105'))).toBe('203.0.113.5');
  });
});
