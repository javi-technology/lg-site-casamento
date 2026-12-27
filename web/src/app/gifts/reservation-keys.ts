import { Injectable, inject } from '@angular/core';
import { Clock } from './clock';

const STORAGE_KEY = 'lg-presentes-reservas';
/**
 * Por quanto tempo o aparelho lembra a chave. Cobre uma análise de cartão demorada; a reserva no
 * servidor tem o próprio prazo, e a chave sai antes disso quando o resultado aparece na tela.
 */
export const KEY_TTL_MS = 30 * 24 * 60 * 60 * 1000;

interface Entry {
  key: string;
  savedAt: number;
}

/**
 * Chave secreta de cada reserva, gerada no navegador (UUID v4) e guardada no localStorage para
 * a reserva sobreviver a recarregar ou a sair da página. É só o identificador opaco e a data em
 * que foi criado: o estado vem sempre do servidor, e nada de nome, e-mail ou pagamento fica no
 * aparelho. Sem localStorage, tudo funciona, só sem essa recuperação.
 */
@Injectable({ providedIn: 'root' })
export class ReservationKeys {
  private readonly clock = inject(Clock);

  get(giftId: string): string | null {
    return this.read()[giftId]?.key ?? null;
  }

  /** As chaves ainda válidas deste aparelho, por presente. */
  all(): { giftId: string; key: string }[] {
    return Object.entries(this.read()).map(([giftId, entry]) => ({ giftId, key: entry.key }));
  }

  create(giftId: string): string {
    const key = crypto.randomUUID();
    this.write({ ...this.read(), [giftId]: { key, savedAt: this.clock.now() } });
    return key;
  }

  clear(giftId: string): void {
    const all = this.read();
    if (!(giftId in all)) return;
    this.write(Object.fromEntries(Object.entries(all).filter(([id]) => id !== giftId)));
  }

  /** Lê as entradas válidas e apaga do aparelho as vencidas ou fora do formato. */
  private read(): Record<string, Entry> {
    let parsed: unknown;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      parsed = raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
    if (!parsed || typeof parsed !== 'object') return {};
    const now = this.clock.now();
    const stored = Object.entries(parsed as Record<string, unknown>);
    const valid = stored.filter(
      (item): item is [string, Entry] => isEntry(item[1]) && now - item[1].savedAt < KEY_TTL_MS,
    );
    if (valid.length !== stored.length) this.write(Object.fromEntries(valid));
    return Object.fromEntries(valid);
  }

  private write(value: Record<string, Entry>): void {
    try {
      if (Object.keys(value).length === 0) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    } catch {
      // Sem localStorage (modo privado restrito): a reserva só não sobrevive a sair da página.
    }
  }
}

function isEntry(value: unknown): value is Entry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<Entry>;
  return typeof entry.key === 'string' && typeof entry.savedAt === 'number';
}
