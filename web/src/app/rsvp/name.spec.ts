import { firstName, hasFirstAndLastName } from './name';

describe('nome na tela', () => {
  it('exige nome e sobrenome', () => {
    expect(hasFirstAndLastName('Ana')).toBe(false);
    expect(hasFirstAndLastName('  Ana   Souza ')).toBe(true);
  });

  it('pega o primeiro nome', () => {
    expect(firstName('  Ana Maria Souza')).toBe('Ana');
  });
});
