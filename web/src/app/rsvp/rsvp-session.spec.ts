import { TestBed } from '@angular/core/testing';
import { RSVP_STORAGE, RsvpSessionStore, SESSION_KEY } from './rsvp-session';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => {
      data.clear();
    },
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => {
      data.delete(k);
    },
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
}

describe('RsvpSessionStore', () => {
  it('guarda só o token opaco na sessionStorage da aba', () => {
    const storage = memoryStorage();
    TestBed.configureTestingModule({ providers: [{ provide: RSVP_STORAGE, useValue: storage }] });
    const store = TestBed.inject(RsvpSessionStore);

    store.save('abc');

    expect(store.token()).toBe('abc');
    expect(storage.length).toBe(1);
    expect(storage.getItem(SESSION_KEY)).toBe('abc');
    store.clear();
    expect(store.token()).toBeNull();
  });

  it('usa a sessionStorage do navegador por padrão (nunca a localStorage)', () => {
    expect(TestBed.inject(RSVP_STORAGE)).toBe(window.sessionStorage);
  });

  it('sem armazenamento, guarda o token na memória da tela', () => {
    TestBed.configureTestingModule({ providers: [{ provide: RSVP_STORAGE, useValue: null }] });
    const store = TestBed.inject(RsvpSessionStore);

    store.save('abc');
    expect(store.token()).toBe('abc');

    store.clear();
    expect(store.token()).toBeNull();
  });

  it('se o storage lançar ao gravar, ainda guarda na memória', () => {
    const storage = memoryStorage();
    storage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    TestBed.configureTestingModule({ providers: [{ provide: RSVP_STORAGE, useValue: storage }] });
    const store = TestBed.inject(RsvpSessionStore);

    store.save('abc');

    expect(store.token()).toBe('abc');
  });

  it('clear limpa a memória e o storage', () => {
    const storage = memoryStorage();
    TestBed.configureTestingModule({ providers: [{ provide: RSVP_STORAGE, useValue: storage }] });
    const store = TestBed.inject(RsvpSessionStore);
    store.save('abc');

    store.clear();

    expect(storage.getItem(SESSION_KEY)).toBeNull();
    expect(store.token()).toBeNull();
  });
});
