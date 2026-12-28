import { ApplicationInitStatus } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { appConfig } from './app.config';
import { FETCH } from './gifts/gift-api';
import { SiteFlags } from './site-flags';

// A flag dos presentes (#20) é resolvida antes da primeira renderização: o bootstrap espera a
// leitura de /api/site, então nenhum botão de presentes entra depois de a tela aparecer.
describe('appConfig', () => {
  it('lê a flag da lista de presentes antes de renderizar', async () => {
    const urls: string[] = [];
    TestBed.configureTestingModule({
      providers: [
        ...appConfig.providers,
        {
          provide: FETCH,
          useValue: (input: string) => {
            urls.push(input);
            return Promise.resolve(new Response('{"giftsEnabled":true}', { status: 200 }));
          },
        },
      ],
    });

    await TestBed.inject(ApplicationInitStatus).donePromise;

    expect(urls).toEqual(['/api/site']);
    expect(TestBed.inject(SiteFlags).giftsEnabled()).toBe(true);
  });
});
