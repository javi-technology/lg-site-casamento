import { formatCpf, isValidCpf, parseDocument, stripDocument } from './document';

describe('documento na tela', () => {
  it('retira pontos, traços e espaços', () => {
    expect(stripDocument(' 529.982.247-25 ')).toBe('52998224725');
    expect(stripDocument('mg 12.345.678')).toBe('MG12345678');
  });

  it.each(['52998224725', '11144477735'])('aceita o CPF válido %s', (cpf) => {
    expect(isValidCpf(cpf)).toBe(true);
  });

  it.each(['52998224724', '12345678900'])('recusa o CPF inválido %s', (cpf) => {
    expect(isValidCpf(cpf)).toBe(false);
  });

  it.each(['00000000000', '22222222222'])('recusa a sequência repetida %s', (cpf) => {
    expect(isValidCpf(cpf)).toBe(false);
  });

  it('formata CPF como 000.000.000-00', () => {
    expect(formatCpf('52998224725')).toBe('529.982.247-25');
  });

  it('classifica 11 dígitos como CPF e o resto como RG', () => {
    expect(parseDocument('529 982 247 25')).toEqual({
      ok: true,
      type: 'cpf',
      value: '52998224725',
    });
    expect(parseDocument('MG-12.345.678')).toEqual({ ok: true, type: 'rg', value: 'MG12345678' });
    expect(parseDocument('1234567/SSP')).toEqual({ ok: true, type: 'rg', value: '1234567/SSP' });
  });

  it('aponta CPF inválido, RG inválido e ausência', () => {
    expect(parseDocument('111.111.111-11')).toEqual({ ok: false, error: 'invalid-cpf' });
    expect(parseDocument('1234')).toEqual({ ok: false, error: 'invalid-rg' });
    expect(parseDocument('123456789012345')).toEqual({ ok: false, error: 'invalid-rg' });
    expect(parseDocument('12345ç')).toEqual({ ok: false, error: 'invalid-rg' });
    expect(parseDocument(' ')).toEqual({ ok: false, error: 'missing' });
  });
});
