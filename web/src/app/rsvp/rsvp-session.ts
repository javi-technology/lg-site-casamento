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
  /** Cópia em memória: sem storage (bloqueado ou cheio), a alteração vale até recarregar. */
  private memoryToken: string | null = null;

  token(): string | null {
    try {
      return this.storage?.getItem(SESSION_KEY) ?? this.memoryToken;
    } catch {
      return this.memoryToken;
    }
  }

  save(token: string): void {
    this.memoryToken = token;
    try {
      this.storage?.setItem(SESSION_KEY, token);
    } catch {
      // Fica só na memória.
    }
  }

  clear(): void {
    this.memoryToken = null;
    try {
      this.storage?.removeItem(SESSION_KEY);
    } catch {
      // Nada a limpar no storage.
    }
  }
}
