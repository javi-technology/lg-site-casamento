import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Placeholder das telas que chegam em issues próprias (#5 presença, #6 lista de presentes). */
@Component({
  selector: 'app-coming-soon',
  imports: [RouterLink],
  template: `
    <div class="page">
      <main class="card text-center">
        <h1 class="font-display text-h1 leading-[1.1] font-semibold text-balance">
          {{ heading() }}
        </h1>
        <div aria-hidden="true" class="mx-auto my-8 h-px w-24 bg-gold"></div>
        <p>Em breve, esta página estará disponível.</p>
        <p class="mt-6"><a class="text-link" routerLink="/">Voltar ao convite</a></p>
      </main>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ComingSoonPage {
  /** Vem de `data.heading` da rota (`withComponentInputBinding`). */
  readonly heading = input.required<string>();
}
