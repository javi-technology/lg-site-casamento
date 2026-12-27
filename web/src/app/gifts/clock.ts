import { Injectable } from '@angular/core';

/** Relógio e intervalos, trocáveis nos testes. */
@Injectable({ providedIn: 'root' })
export class Clock {
  now(): number {
    return Date.now();
  }

  /** Chama `fn` a cada `ms`; devolve a função que para. */
  every(ms: number, fn: () => void): () => void {
    const id = setInterval(fn, ms);
    return () => {
      clearInterval(id);
    };
  }
}
