import { normalizeIp } from './client-ip';

describe('normalizeIp', () => {
  it('mantém IPv4', () => {
    expect(normalizeIp('203.0.113.7')).toBe('203.0.113.7');
  });

  it('converte IPv4 mapeado em IPv6 para IPv4', () => {
    expect(normalizeIp('::ffff:203.0.113.7')).toBe('203.0.113.7');
  });

  it('agrupa IPv6 pelo prefixo /64, com ou sem abreviação', () => {
    expect(normalizeIp('2001:db8:abcd:12::1')).toBe('2001:db8:abcd:12::/64');
    expect(normalizeIp('2001:0DB8:ABCD:0012:1:2:3:4')).toBe('2001:db8:abcd:12::/64');
    expect(normalizeIp('2001:db8::1')).toBe('2001:db8:0:0::/64');
  });

  it('ignora a zona do IPv6 e espaços', () => {
    expect(normalizeIp(' fe80::1%eth0 ')).toBe('fe80:0:0:0::/64');
  });
});
