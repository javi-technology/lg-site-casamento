import { TestBed } from '@angular/core/testing';
import { ReservationKeys } from './reservation-keys';

describe('ReservationKeys', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  const keys = () => TestBed.inject(ReservationKeys);

  it('cria uma chave UUID v4 por presente e a reencontra depois de recarregar', () => {
    const key = keys().create('tacas');

    expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    TestBed.resetTestingModule();
    expect(keys().get('tacas')).toBe(key);
    expect(keys().get('xicaras')).toBeNull();
  });

  it('esquece a chave de um presente sem mexer nas outras', () => {
    const a = keys().create('tacas');
    keys().create('xicaras');

    keys().clear('xicaras');

    expect(keys().get('tacas')).toBe(a);
    expect(keys().get('xicaras')).toBeNull();
  });

  it('guarda só as chaves: nada de nome, e-mail ou dados de pagamento', () => {
    keys().create('tacas');

    const stored = Object.values(localStorage).join(' ');
    expect(Object.keys(localStorage)).toEqual(['lg-presentes-reservas']);
    expect(Object.keys(JSON.parse(stored) as object)).toEqual(['tacas']);
  });

  it('ignora conteúdo corrompido', () => {
    localStorage.setItem('lg-presentes-reservas', '{nao é json');

    expect(keys().get('tacas')).toBeNull();
    expect(keys().create('tacas')).toBeTruthy();
  });
});
