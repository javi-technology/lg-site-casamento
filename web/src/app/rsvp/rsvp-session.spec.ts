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

  it('funciona sem armazenamento (navegador bloqueando)', () => {
    TestBed.configureTestingModule({ providers: [{ provide: RSVP_STORAGE, useValue: null }] });
    const store = TestBed.inject(RsvpSessionStore);

    store.save('abc');

    expect(store.token()).toBeNull();
  });
});
