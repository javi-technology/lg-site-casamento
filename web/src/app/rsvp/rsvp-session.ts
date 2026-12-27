import { inject, Injectable, InjectionToken } from '@angular/core';

/**
 * Armazenamento da sessão de edição: a sessionStorage da aba. Vale enquanto a aba estiver aberta
 * (recarregar mantém) e não passa para outras abas. null quando o navegador bloqueia.
 */
export const RSVP_STORAGE = new InjectionToken<Storage | null>('RSVP_STORAGE', {
  providedIn: 'root',
  factory: () => {
    try {
      return window.sessionStorage;
    } catch {
      return null;
    }
  },
});

export const SESSION_KEY = 'rsvp.editToken';

/** Guarda só o token opaco de edição; nunca nome, resposta ou documento. */
@Injectable({ providedIn: 'root' })
export class RsvpSessionStore {
  private readonly storage = inject(RSVP_STORAGE);

  token(): string | null {
    try {
      return this.storage?.getItem(SESSION_KEY) ?? null;
    } catch {
      return null;
    }
  }

  save(token: string): void {
    try {
      this.storage?.setItem(SESSION_KEY, token);
    } catch {
      // Sem armazenamento, a alteração só vale até recarregar.
    }
  }

  clear(): void {
    try {
      this.storage?.removeItem(SESSION_KEY);
    } catch {
      // Nada a limpar.
    }
  }
}
