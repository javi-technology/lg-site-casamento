/**
 * Valor de um segredo do Secret Manager, sem espaços nem quebras de linha nas pontas (comuns ao
 * colar o valor). Vazio é erro de configuração: a mensagem cita só o nome, nunca o valor.
 */
export function requiredSecret(name: string, raw: string): string {
  const value = raw.trim();
  if (!value) {
    throw new MissingSecretError(name);
  }
  return value;
}

export class MissingSecretError extends Error {
  constructor(name: string) {
    super(`Segredo ${name} vazio: grave com \`firebase functions:secrets:set ${name}\`.`);
    this.name = 'MissingSecretError';
  }
}
