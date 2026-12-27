import { Injectable } from '@angular/core';

const STORAGE_KEY = 'lg-presentes-reservas';

/**
 * Chave secreta de cada reserva, gerada no navegador (UUID v4) e guardada no localStorage para
 * a reserva sobreviver a um recarregamento. É só a chave: o estado vem sempre do servidor, e nada
 * de nome, e-mail ou pagamento fica no navegador.
 */
@Injectable({ providedIn: 'root' })
export class ReservationKeys {
  get(giftId: string): string | null {
    return this.read()[giftId] ?? null;
  }

  create(giftId: string): string {
    const key = crypto.randomUUID();
    this.write({ ...this.read(), [giftId]: key });
    return key;
  }

  clear(giftId: string): void {
    const all = this.read();
    if (!(giftId in all)) return;
    this.write(Object.fromEntries(Object.entries(all).filter(([id]) => id !== giftId)));
  }

  private read(): Record<string, string> {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
    } catch {
      return {};
    }
  }

  private write(value: Record<string, string>): void {
    try {
      if (Object.keys(value).length === 0) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    } catch {
      // Sem localStorage (modo privado restrito): a reserva só não sobrevive a recarregar.
    }
  }
}
