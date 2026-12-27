import { EMULATOR_IP_KEY, resolveIpHashKey } from './ip-key';

describe('resolveIpHashKey', () => {
  it('usa a chave do Secret Manager quando existe', () => {
    expect(resolveIpHashKey('segredo-real', {})).toBe('segredo-real');
  });

  it('no emulador, sem segredo, usa uma chave fixa de desenvolvimento', () => {
    expect(resolveIpHashKey('', { FUNCTIONS_EMULATOR: 'true' })).toBe(EMULATOR_IP_KEY);
  });

  it('em produção, sem segredo, falha em vez de gravar hash sem chave', () => {
    expect(() => resolveIpHashKey('', {})).toThrow('RSVP_IP_HMAC_KEY');
  });
});
