import { InjectionToken } from '@angular/core';

/** Relógio injetável, para os testes simularem datas (prazo, descarte). */
export const NOW = new InjectionToken<() => Date>('NOW', {
  providedIn: 'root',
  factory: () => () => new Date(),
});
