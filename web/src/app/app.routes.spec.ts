import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from './app.routes';
import { RsvpPage } from './rsvp/rsvp-page';

describe('rotas', () => {
  it('/confirmar-presenca mostra a confirmação de presença', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter(routes, withComponentInputBinding())],
    });
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/confirmar-presenca');

    expect(harness.routeDebugElement?.componentInstance).toBeInstanceOf(RsvpPage);
    expect(TestBed.inject(Title).getTitle()).toBe('Confirmar presença · Vamos nos casar');
  });

  it('/lista-de-presentes continua existindo para o link da confirmação', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter(routes, withComponentInputBinding())],
    });
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/lista-de-presentes');

    expect(TestBed.inject(Title).getTitle()).toBe('Lista de presentes · Vamos nos casar');
  });
});
