import { isValidCpf, parseDocument, stripDocument } from './document';

describe('stripDocument', () => {
  it('retira pontos, traços e espaços e passa letras para maiúsculas', () => {
    expect(stripDocument(' 529.982.247-25 ')).toBe('52998224725');
    expect(stripDocument('mg-12.345.678')).toBe('MG12345678');
  });
});

describe('isValidCpf', () => {
  it.each(['52998224725', '11144477735', '39053344705'])('aceita o CPF válido %s', (cpf) => {
    expect(isValidCpf(cpf)).toBe(true);
  });

  it.each(['52998224724', '11144477736', '12345678900'])(
    'recusa o CPF com dígito verificador errado %s',
    (cpf) => {
      expect(isValidCpf(cpf)).toBe(false);
    },
  );

  it.each(['00000000000', '11111111111', '99999999999'])(
    'recusa a sequência repetida %s',
    (cpf) => {
      expect(isValidCpf(cpf)).toBe(false);
    },
  );

  it('recusa o que não tem 11 dígitos', () => {
    expect(isValidCpf('5299822472')).toBe(false);
    expect(isValidCpf('5299822472A')).toBe(false);
  });
});

describe('parseDocument', () => {
  it('trata 11 dígitos como CPF e devolve só os números', () => {
    expect(parseDocument('529.982.247-25')).toEqual({
      ok: true,
      type: 'cpf',
      value: '52998224725',
    });
  });

  it('recusa um CPF inválido', () => {
    expect(parseDocument('529.982.247-24')).toEqual({ ok: false, error: 'invalid-cpf' });
  });

  it('trata qualquer outro valor como RG', () => {
    expect(parseDocument('MG-12.345.678')).toEqual({ ok: true, type: 'rg', value: 'MG12345678' });
    expect(parseDocument('12345')).toEqual({ ok: true, type: 'rg', value: '12345' });
  });

  it('aceita barra no RG', () => {
    expect(parseDocument('1234567/SSP')).toEqual({ ok: true, type: 'rg', value: '1234567/SSP' });
  });

  it('recusa RG com menos de 5 ou mais de 14 caracteres', () => {
    expect(parseDocument('1234')).toEqual({ ok: false, error: 'invalid-rg' });
    expect(parseDocument('123456789012345')).toEqual({ ok: false, error: 'invalid-rg' });
  });

  it('recusa RG com acento ou símbolo fora da lista', () => {
    expect(parseDocument('12345Á')).toEqual({ ok: false, error: 'invalid-rg' });
    expect(parseDocument('12345#')).toEqual({ ok: false, error: 'invalid-rg' });
  });

  it('recusa valor vazio como ausente', () => {
    expect(parseDocument('   ')).toEqual({ ok: false, error: 'missing' });
    expect(parseDocument(undefined)).toEqual({ ok: false, error: 'missing' });
  });

  it('recusa valor que não é texto', () => {
    expect(parseDocument(12345678)).toEqual({ ok: false, error: 'missing' });
  });
});
