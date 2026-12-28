import { Injectable, InjectionToken, inject, signal } from '@angular/core';
import { FETCH } from './gifts/gift-api';

/** Espera máxima pela flag no carregamento do site; passou disso, conta como desligada. */
export const FLAGS_TIMEOUT_MS = new InjectionToken<number>('FLAGS_TIMEOUT_MS', {
  providedIn: 'root',
  factory: () => 3000,
});

/**
 * Flag da lista de presentes (issue #20), guardada em `config/site.giftsEnabled` no Firestore e
 * servida pela api em `GET /api/site`. É lida uma vez, antes da primeira renderização (ver
 * app.config.ts), para os botões de presentes nunca entrarem depois de a tela aparecer. Qualquer
 * falha, resposta estranha ou espera longa conta como desligada, nunca como ligada.
 */
@Injectable({ providedIn: 'root' })
export class SiteFlags {
  private readonly fetchFn = inject(FETCH);
  private readonly timeoutMs = inject(FLAGS_TIMEOUT_MS);
  private readonly enabled = signal(false);
  private loading: Promise<boolean> | null = null;

  /** Lista de presentes visível. Desligada até `load()` confirmar o contrário. */
  readonly giftsEnabled = this.enabled.asReadonly();

  /** Lê a flag (uma vez só) e devolve o valor. Nunca rejeita. */
  load(): Promise<boolean> {
    this.loading ??= this.read().then((value) => {
      this.enabled.set(value);
      return value;
    });
    return this.loading;
  }

  private async read(): Promise<boolean> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve(false);
      }, this.timeoutMs);
    });
    const request = (async () => {
      try {
        const response = await this.fetchFn('/api/site', { signal: controller.signal });
        if (!response.ok) return false;
        const data = (await response.json()) as { giftsEnabled?: unknown } | null;
        return data?.giftsEnabled === true;
      } catch {
        return false;
      }
    })();
    try {
      return await Promise.race([request, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}
