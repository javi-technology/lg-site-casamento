import { siteTitle } from './site-title';

describe('siteTitle', () => {
  it('põe os nomes do casal antes de "Vamos nos casar"', () => {
    expect(siteTitle('Lara e Greg')).toBe('Lara e Greg · Vamos nos casar');
  });

  it('sem nomes, fica só "Vamos nos casar"', () => {
    expect(siteTitle('')).toBe('Vamos nos casar');
    expect(siteTitle('   ')).toBe('Vamos nos casar');
  });

  it('ignora espaços nas pontas dos nomes', () => {
    expect(siteTitle('  Lara e Greg ')).toBe('Lara e Greg · Vamos nos casar');
  });
});
