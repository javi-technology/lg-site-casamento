import { TestBed } from '@angular/core/testing';
import { Clock } from './clock';
import { KEY_TTL_MS, ReservationKeys } from './reservation-keys';

const STORAGE = 'lg-presentes-reservas';
const DAY = 24 * 60 * 60 * 1000;

describe('ReservationKeys', () => {
  let now: number;

  beforeEach(() => {
    localStorage.clear();
    now = Date.parse('2026-12-27T20:00:00Z');
    TestBed.configureTestingModule({
      providers: [{ provide: Clock, useValue: { now: () => now, every: () => () => undefined } }],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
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

  it('lista as chaves guardadas neste aparelho, por presente', () => {
    const a = keys().create('tacas');
    const b = keys().create('xicaras');

    expect(keys().all()).toEqual([
      { giftId: 'tacas', key: a },
      { giftId: 'xicaras', key: b },
    ]);
  });

  it('guarda só a chave opaca e a data em que foi criada: nada de nome, e-mail ou pagamento', () => {
    const key = keys().create('tacas');

    expect(Object.keys(localStorage)).toEqual([STORAGE]);
    expect(JSON.parse(localStorage.getItem(STORAGE) ?? '')).toEqual({
      tacas: { key, savedAt: now },
    });
  });

  it('a chave expira depois do prazo e é apagada do aparelho', () => {
    keys().create('tacas');
    const xicaras = keys().create('xicaras');

    now += KEY_TTL_MS - 1;
    expect(keys().get('tacas')).not.toBeNull();
    now += 1;
    expect(keys().get('tacas')).toBeNull();
    expect(keys().all()).toEqual([]);
    expect(localStorage.getItem(STORAGE)).toBeNull();
    expect(xicaras).toBeTruthy();
  });

  it('dura o bastante para uma análise de cartão (pelo menos 7 dias)', () => {
    expect(KEY_TTL_MS).toBeGreaterThanOrEqual(7 * DAY);
  });

  it('ignora conteúdo corrompido ou em formato antigo', () => {
    localStorage.setItem(STORAGE, '{nao é json');
    expect(keys().get('tacas')).toBeNull();
    expect(keys().create('tacas')).toBeTruthy();

    localStorage.setItem(STORAGE, JSON.stringify({ tacas: 'chave-antiga', xicaras: { key: 1 } }));
    expect(keys().get('tacas')).toBeNull();
    expect(keys().all()).toEqual([]);
  });

  it('sem localStorage, nada quebra: só não há recuperação', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('bloqueado', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('bloqueado', 'SecurityError');
    });

    expect(keys().create('tacas')).toBeTruthy();
    expect(keys().get('tacas')).toBeNull();
    expect(keys().all()).toEqual([]);
    expect(() => {
      keys().clear('tacas');
    }).not.toThrow();
  });
});
