import { cleanName, hasFirstAndLastName, nameKey, normalizeName } from './name';

describe('cleanName', () => {
  it('apara as pontas e junta espaços repetidos', () => {
    expect(cleanName('  Ana   Maria  Souza ')).toBe('Ana Maria Souza');
  });
});

describe('normalizeName', () => {
  it('compara sem acento, sem caixa e sem espaços extras', () => {
    expect(normalizeName('  JOÃO  da Conceição ')).toBe('joao da conceicao');
    expect(normalizeName('joao da conceicao')).toBe(normalizeName('João Da Conceição'));
  });
});

describe('hasFirstAndLastName', () => {
  it('exige nome e sobrenome', () => {
    expect(hasFirstAndLastName('Ana')).toBe(false);
    expect(hasFirstAndLastName('Ana Souza')).toBe(true);
    expect(hasFirstAndLastName('  Ana   ')).toBe(false);
  });
});

describe('nameKey', () => {
  it('gera a mesma chave opaca para nomes iguais depois de normalizados', () => {
    expect(nameKey('Ana Souza')).toBe(nameKey(' ANA  SOUZA '));
    expect(nameKey('Ana Souza')).toMatch(/^[0-9a-f]{64}$/);
    expect(nameKey('Ana Souza')).not.toBe(nameKey('Ana Souza Lima'));
  });
});
