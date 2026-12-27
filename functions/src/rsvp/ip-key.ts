/** Chave fixa só para os emuladores (projeto demo), quando o segredo não está definido. */
export const EMULATOR_IP_KEY = 'emulador-chave-de-desenvolvimento';

/**
 * Chave do HMAC do IP: vem do Secret Manager (RSVP_IP_HMAC_KEY). Em produção, sem chave, falha
 * em vez de gravar um hash que poderia ser revertido.
 */
export function resolveIpHashKey(secret: string, env: Record<string, string | undefined>): string {
  const key = secret.trim();
  if (key !== '') {
    return key;
  }
  if (env['FUNCTIONS_EMULATOR'] === 'true') {
    return EMULATOR_IP_KEY;
  }
  throw new Error('Segredo RSVP_IP_HMAC_KEY ausente');
}
