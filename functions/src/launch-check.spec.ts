import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

// Trava anti-placeholder do deploy (issue #12): o site não vai ao ar com nomes do casal,
// WhatsApp ou og:image provisórios, nem com as telas #5 e #6 em "Em breve".

const SCRIPT = resolve(import.meta.dirname, '../../scripts/check-launch-ready.mjs');

const EXAMPLE = `export const siteConfig: SiteConfig = {
  coupleNames: 'Ana & Bruno',
  whatsappNumber: '+55 11 90000-0000',
  whatsappMessage: 'Olá!',
  mapUrl: buildMapUrl('x'),
};
`;

interface Fixture {
  coupleNames: string;
  whatsappNumber: string;
  ogImage: string;
  rsvpComponent: string;
  giftsComponent: string;
}

const READY: Fixture = {
  coupleNames: 'Maria & João',
  whatsappNumber: '+55 21 98765-4321',
  ogImage: 'https://casamento.exemplo-real.com.br/og-image.png',
  rsvpComponent: 'RsvpPage',
  giftsComponent: 'GiftListPage',
};

function siteConfig(f: Fixture): string {
  return `export const siteConfig: SiteConfig = {
  coupleNames: '${f.coupleNames}',
  whatsappNumber: '${f.whatsappNumber}',
  whatsappMessage: '',
  mapUrl: buildMapUrl(\`\${INVITATION.venue}, \${INVITATION.address}\`),
};
`;
}

function routes(f: Fixture): string {
  return `export const routes: Routes = [
  { path: '', component: HomePage, title: 'x' },
  {
    path: 'confirmar-presenca',
    component: ${f.rsvpComponent},
    title: \`Confirmar presença · \${SITE_TITLE}\`,
  },
  {
    path: 'lista-de-presentes',
    component: ${f.giftsComponent},
    data: { heading: 'Lista de presentes' },
    title: 'x',
  },
  { path: '**', redirectTo: '' },
];
`;
}

function indexHtml(f: Fixture): string {
  return `<head>
    <meta property="og:title" content="Vamos nos casar" />
    <meta property="og:image" content="${f.ogImage}" />
    <meta property="og:image:type" content="image/png" />
</head>`;
}

let dirs: string[] = [];

function check(overrides: Partial<Fixture> = {}, files: Record<string, string> = {}) {
  const f = { ...READY, ...overrides };
  const root = mkdtempSync(join(tmpdir(), 'launch-check-'));
  dirs.push(root);
  const all: Record<string, string> = {
    'web/src/app/site-config.ts': siteConfig(f),
    'web/src/app/site-config.example.ts': EXAMPLE,
    'web/src/app/app.routes.ts': routes(f),
    'web/src/index.html': indexHtml(f),
    ...files,
  };
  for (const [path, content] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  const result = spawnSync(process.execPath, [SCRIPT, root], { encoding: 'utf8' });
  return { status: result.status, output: result.stdout + result.stderr };
}

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

describe('check-launch-ready', () => {
  it('passa quando tudo está definitivo', () => {
    const result = check();
    expect(result.output).toContain('pronto para publicar');
    expect(result.status).toBe(0);
  });

  it.each([
    ['vazios', { coupleNames: '' }, 'coupleNames'],
    ['iguais ao exemplo', { coupleNames: 'Ana & Bruno' }, 'coupleNames'],
    [
      'iguais ao exemplo com outra caixa e espaços',
      { coupleNames: '  ana  &BRUNO ' },
      'coupleNames',
    ],
  ])('falha com nomes do casal %s', (_label, overrides, field) => {
    const result = check(overrides);
    expect(result.status).toBe(1);
    expect(result.output).toContain(field);
  });

  it.each([
    ['vazio', ''],
    ['igual ao exemplo', '+55 11 90000-0000'],
    ['sem DDI 55', '(11) 98765-4321'],
    ['curto demais', '+55 11 1234'],
  ])('falha com WhatsApp %s', (_label, whatsappNumber) => {
    const result = check({ whatsappNumber });
    expect(result.status).toBe(1);
    expect(result.output).toContain('whatsappNumber');
  });

  it.each([
    ['relativo', '/og-image.png'],
    ['em http', 'http://casamento.com.br/og-image.png'],
    ['de exemplo', 'https://example.com/og-image.png'],
    ['em subdomínio de exemplo', 'https://www.example.org/og.png'],
    ['local', 'https://localhost:4200/og-image.png'],
    ['vazio', ''],
    ['sem ponto no host', 'https://casamento/og-image.png'],
    ['no projeto demo', 'https://demo-lg-site-casamento.web.app/og-image.png'],
    ['em subdomínio demo', 'https://www.demo-casamento.com.br/og-image.png'],
  ])('falha com og:image %s', (_label, ogImage) => {
    const result = check({ ogImage });
    expect(result.status).toBe(1);
    expect(result.output).toContain('og:image');
  });

  it.each([
    [
      'comentário de linha',
      `  // coupleNames: 'Maria & João',\n  // whatsappNumber: '+55 21 98765-4321',\n`,
    ],
    [
      'comentário de bloco',
      `  /* coupleNames: 'Maria & João', whatsappNumber: '+55 21 98765-4321', */\n`,
    ],
  ])('ignora valores definitivos em %s quando os campos reais estão vazios', (_label, comment) => {
    const source = `export const siteConfig: SiteConfig = {
${comment}  coupleNames: '',
  whatsappNumber: '',
  whatsappMessage: '',
  mapUrl: buildMapUrl('x'),
};
`;
    const result = check({}, { 'web/src/app/site-config.ts': source });
    expect(result.status).toBe(1);
    expect(result.output).toContain('coupleNames');
    expect(result.output).toContain('whatsappNumber');
  });

  it('não confunde // dentro de um texto com comentário', () => {
    const source = `export const siteConfig: SiteConfig = {
  whatsappMessage: 'Veja https://lara-e-greg.web.app', coupleNames: 'Maria & João', // nomes
  whatsappNumber: '+55 21 98765-4321', /* número */
  mapUrl: buildMapUrl('x'),
};
`;
    const result = check({}, { 'web/src/app/site-config.ts': source });
    expect(result.output).toContain('pronto para publicar');
    expect(result.status).toBe(0);
  });

  it.each([
    [
      'content antes de property',
      `<meta content="https://casamento.com.br/og.png" property="og:image" />`,
    ],
    ['aspas simples', `<meta property='og:image' content='https://casamento.com.br/og.png' />`],
    [
      'quebras de linha e outros atributos',
      `<meta\n  data-x="1"\n  content='https://casamento.com.br/og.png'\n  property="og:image"\n/>`,
    ],
  ])('lê o og:image com %s', (_label, meta) => {
    const html = `<head>\n<meta property="og:title" content="x" />\n${meta}\n<meta property="og:image:alt" content="/relativo.png" />\n</head>`;
    const result = check({}, { 'web/src/index.html': html });
    expect(result.output).toContain('pronto para publicar');
    expect(result.status).toBe(0);
  });

  it('não aceita og:image relativo só porque os atributos estão em outra ordem', () => {
    const html = `<head><meta content='/og-image.png' property='og:image' /></head>`;
    const result = check({}, { 'web/src/index.html': html });
    expect(result.status).toBe(1);
    expect(result.output).toContain('og:image');
  });

  it('não aceita valores de outro objeto do arquivo quando siteConfig está vazio', () => {
    const source = `const rascunho = {
  coupleNames: 'Maria & João',
  whatsappNumber: '+55 21 98765-4321',
};
export const siteConfig: SiteConfig = {
  coupleNames: '',
  whatsappNumber: '',
  whatsappMessage: '',
  mapUrl: buildMapUrl('x'),
};
`;
    const result = check({}, { 'web/src/app/site-config.ts': source });
    expect(result.status).toBe(1);
    expect(result.output).toContain('coupleNames');
    expect(result.output).toContain('whatsappNumber');
  });

  it('falha fechado se não houver export const siteConfig', () => {
    const source = `const siteConfig = { coupleNames: 'Maria & João', whatsappNumber: '+55 21 98765-4321' };`;
    const result = check({}, { 'web/src/app/site-config.ts': source });
    expect(result.status).toBe(1);
    expect(result.output).toContain('siteConfig');
  });

  it('ignora og:image válida dentro de comentário HTML antes da meta real relativa', () => {
    const html = `<head>
<!-- <meta property="og:image" content="https://casamento.com.br/og.png" /> -->
<meta property="og:image" content="/og-image.png" />
</head>`;
    const result = check({}, { 'web/src/index.html': html });
    expect(result.status).toBe(1);
    expect(result.output).toContain('og:image');
  });

  it('exige exatamente uma meta og:image', () => {
    const html = `<head>
<meta property="og:image" content="https://casamento.com.br/og.png" />
<meta property="og:image" content="https://casamento.com.br/outra.png" />
</head>`;
    const result = check({}, { 'web/src/index.html': html });
    expect(result.status).toBe(1);
    expect(result.output).toContain('og:image');
  });

  it.each([
    ['IPv4 público', 'https://8.8.8.8/og.png'],
    ['IPv4 privado', 'https://192.168.0.10/og.png'],
    ['IPv4 link-local', 'https://169.254.1.1/og.png'],
    ['IPv6 privado', 'https://[fd00::1]/og.png'],
    ['IPv6 link-local', 'https://[fe80::1]/og.png'],
  ])('falha com og:image em literal IP (%s)', (_label, ogImage) => {
    const result = check({ ogImage });
    expect(result.status).toBe(1);
    expect(result.output).toContain('og:image');
  });

  it.each([
    ['de linha', `  // { path: 'lista-de-presentes', component: GiftListPage },\n`],
    ['de bloco', `  /* { path: 'lista-de-presentes', component: GiftListPage }, */\n`],
  ])('ignora rota válida em comentário %s antes da rota placeholder', (_label, comment) => {
    const source = `export const routes: Routes = [
  { path: 'confirmar-presenca', component: RsvpPage },
${comment}  { path: 'lista-de-presentes', component: ComingSoonPage },
];
`;
    const result = check({}, { 'web/src/app/app.routes.ts': source });
    expect(result.status).toBe(1);
    expect(result.output).toContain('lista-de-presentes');
  });

  it('aceita rota com loadComponent real e recusa loadComponent do placeholder', () => {
    const ok = `export const routes: Routes = [
  { path: 'confirmar-presenca', component: RsvpPage },
  {
    path: 'lista-de-presentes',
    loadComponent: () => import('./pages/gift-list/gift-list').then((m) => m.GiftListPage),
  },
];
`;
    expect(check({}, { 'web/src/app/app.routes.ts': ok }).status).toBe(0);
    const placeholder = ok.replace(
      "import('./pages/gift-list/gift-list').then((m) => m.GiftListPage)",
      "import('./pages/coming-soon/coming-soon').then((m) => m.ComingSoonPage)",
    );
    const result = check({}, { 'web/src/app/app.routes.ts': placeholder });
    expect(result.status).toBe(1);
    expect(result.output).toContain('lista-de-presentes');
  });

  it('não aceita rota de outro array que não seja o routes exportado', () => {
    const source = `const rascunho = [
  { path: 'lista-de-presentes', component: GiftListPage },
];
export const routes: Routes = [
  { path: 'confirmar-presenca', component: RsvpPage },
  { path: 'lista-de-presentes', component: ComingSoonPage },
];
`;
    const result = check({}, { 'web/src/app/app.routes.ts': source });
    expect(result.status).toBe(1);
    expect(result.output).toContain('lista-de-presentes');
  });

  describe('lista de permissão estrita (AST)', () => {
    const config = (body: string) => ({
      'web/src/app/site-config.ts': `export const siteConfig: SiteConfig = {\n${body}\n};\n`,
    });
    const VALID_FIELDS = `  coupleNames: 'Maria & João',\n  whatsappNumber: '+55 21 98765-4321',`;

    it.each([
      ['spread', `${VALID_FIELDS}\n  ...override,`],
      [
        'propriedade computada',
        `  ['coupleNames']: 'Maria & João',\n  whatsappNumber: '+55 21 98765-4321',`,
      ],
      ['shorthand', `  coupleNames,\n  whatsappNumber: '+55 21 98765-4321',`],
      ['método', `${VALID_FIELDS}\n  mapUrl() { return 'x'; },`],
      [
        'getter',
        `  get coupleNames() { return 'Maria & João'; },\n  whatsappNumber: '+55 21 98765-4321',`,
      ],
      ['setter', `${VALID_FIELDS}\n  set mapUrl(value: string) {},`],
    ])('falha fechado com %s em siteConfig', (_label, body) => {
      const result = check({}, config(body));
      expect(result.status).toBe(1);
      expect(result.output).toContain('siteConfig');
    });

    const routesFile = (body: string) => ({
      'web/src/app/app.routes.ts': `export const routes: Routes = [\n  { path: 'confirmar-presenca', component: RsvpPage },\n${body}\n];\n`,
    });

    it.each([
      [
        'spread numa rota',
        `  { path: 'lista-de-presentes', component: GiftListPage, ...override },`,
      ],
      ['shorthand numa rota', `  { path: 'lista-de-presentes', component },`],
      [
        'propriedade computada numa rota',
        `  { path: 'lista-de-presentes', ['component']: GiftListPage },`,
      ],
      [
        'método numa rota',
        `  { path: 'lista-de-presentes', component: GiftListPage, canMatch() { return true; } },`,
      ],
      [
        'spread no array',
        `  ...extras,\n  { path: 'lista-de-presentes', component: GiftListPage },`,
      ],
      [
        'elemento que não é objeto',
        `  rotaDePresentes,\n  { path: 'lista-de-presentes', component: GiftListPage },`,
      ],
    ])('falha fechado com %s', (_label, body) => {
      const result = check({}, routesFile(body));
      expect(result.status).toBe(1);
      expect(result.output).toContain('routes');
    });

    it.each([
      [
        'import sem usar o retorno',
        `() => { void import('./pages/gift-list/gift-list'); return Promise.resolve(OutraTela); }`,
      ],
      ['import com caminho variável', `() => import(caminho).then((m) => m.GiftListPage)`],
      [
        'then que não lê do módulo',
        `() => import('./pages/gift-list/gift-list').then((m) => outro.GiftListPage)`,
      ],
      [
        'then encadeado',
        `() => import('./pages/gift-list/gift-list').then((m) => m.GiftListPage).then(() => OutraTela)`,
      ],
      [
        'then com bloco de dois comandos',
        `() => import('./pages/gift-list/gift-list').then((m) => { log(); return m.GiftListPage; })`,
      ],
      ['função com parâmetro', `(x) => import('./pages/gift-list/gift-list')`],
      ['função comum', `function () { return import('./pages/gift-list/gift-list'); }`],
      ['import direto do placeholder', `() => import('./pages/coming-soon/coming-soon')`],
      [
        'nome do placeholder no then',
        `() => import('./pages/gift-list/gift-list').then((m) => m.ComingSoonPage)`,
      ],
      ['identificador', `carregarPresentes`],
    ])('recusa loadComponent com %s', (_label, loader) => {
      const result = check(
        {},
        routesFile(`  { path: 'lista-de-presentes', loadComponent: ${loader} },`),
      );
      expect(result.status).toBe(1);
      expect(result.output).toContain('lista-de-presentes');
    });

    it.each([
      [
        'then com corpo de expressão',
        `() => import('./pages/gift-list/gift-list').then((m) => m.GiftListPage)`,
      ],
      [
        'then com um único return',
        `() => import('./pages/gift-list/gift-list').then((m) => { return m.GiftListPage; })`,
      ],
      ['import direto', `() => import('./pages/gift-list/gift-list')`],
    ])('aceita loadComponent com %s', (_label, loader) => {
      const result = check(
        {},
        routesFile(`  { path: 'lista-de-presentes', loadComponent: ${loader} },`),
      );
      expect(result.output).toContain('pronto para publicar');
      expect(result.status).toBe(0);
    });

    it('recusa component que não é identificador', () => {
      const result = check(
        {},
        routesFile(`  { path: 'lista-de-presentes', component: telas.GiftListPage },`),
      );
      expect(result.status).toBe(1);
      expect(result.output).toContain('lista-de-presentes');
    });

    it('aceita o app.routes.ts e o site-config.example.ts reais do repositório', () => {
      const real = (path: string) =>
        readFileSync(resolve(import.meta.dirname, '../..', path), 'utf8');
      const result = check(
        {},
        {
          'web/src/app/app.routes.ts': real('web/src/app/app.routes.ts'),
          'web/src/app/site-config.example.ts': real('web/src/app/site-config.example.ts'),
        },
      );
      expect(result.output).toContain('pronto para publicar');
      expect(result.status).toBe(0);
    });
  });

  it('aceita os nomes do casal e o WhatsApp do site-config.ts real do repositório (#15)', () => {
    const real = (path: string) =>
      readFileSync(resolve(import.meta.dirname, '../..', path), 'utf8');
    const result = check(
      {},
      {
        'web/src/app/site-config.ts': real('web/src/app/site-config.ts'),
        'web/src/app/site-config.example.ts': real('web/src/app/site-config.example.ts'),
      },
    );
    expect(result.output).toContain('pronto para publicar');
    expect(result.status).toBe(0);
  });

  it('passa no repositório real, sem placeholder nenhum (#14 e #15)', () => {
    const root = resolve(import.meta.dirname, '../..');
    const result = spawnSync(process.execPath, [SCRIPT, root], { encoding: 'utf8' });
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('pronto para publicar');
    expect(result.status).toBe(0);
  });

  describe('com a lista de presentes atrás da flag (#20)', () => {
    const guarded = (f: Fixture) =>
      routes(f).replace(
        `component: ${f.giftsComponent},`,
        `component: ${f.giftsComponent},\n    canActivate: [giftsEnabledGuard],`,
      );

    it('aceita a rota da lista protegida pelo guard da flag', () => {
      const result = check({}, { 'web/src/app/app.routes.ts': guarded(READY) });
      expect(result.output).toContain('pronto para publicar');
      expect(result.status).toBe(0);
    });

    it.each([
      ['nomes do casal de exemplo', { coupleNames: 'Ana & Bruno' }, 'coupleNames'],
      ['WhatsApp de exemplo', { whatsappNumber: '+55 11 90000-0000' }, 'whatsappNumber'],
      ['og:image relativo', { ogImage: '/og-image.png' }, 'og:image'],
      ['lista "Em breve"', { giftsComponent: 'ComingSoonPage' }, 'lista-de-presentes'],
    ])('continua exigindo o definitivo: falha com %s', (_label, overrides, field) => {
      const f = { ...READY, ...overrides };
      const result = check(overrides, { 'web/src/app/app.routes.ts': guarded(f) });
      expect(result.status).toBe(1);
      expect(result.output).toContain(field);
    });
  });

  it('falha se a confirmação de presença (#5) ainda for "Em breve"', () => {
    const result = check({ rsvpComponent: 'ComingSoonPage' });
    expect(result.status).toBe(1);
    expect(result.output).toContain('confirmar-presenca');
  });

  it('falha se a lista de presentes (#6) ainda for "Em breve"', () => {
    const result = check({ giftsComponent: 'ComingSoonPage' });
    expect(result.status).toBe(1);
    expect(result.output).toContain('lista-de-presentes');
  });

  it('falha se uma das rotas não existir', () => {
    const result = check(
      {},
      { 'web/src/app/app.routes.ts': `export const routes = [{ path: '', component: HomePage }];` },
    );
    expect(result.status).toBe(1);
    expect(result.output).toContain('confirmar-presenca');
    expect(result.output).toContain('lista-de-presentes');
  });

  it('falha fechado se não conseguir ler um campo da configuração', () => {
    const result = check(
      {},
      {
        'web/src/app/site-config.ts': `export const siteConfig = { coupleNames: NAMES, whatsappNumber: '+55 21 98765-4321' };`,
      },
    );
    expect(result.status).toBe(1);
    expect(result.output).toContain('coupleNames');
  });

  it('lista todos os problemas de uma vez', () => {
    const result = check({
      coupleNames: '',
      whatsappNumber: '',
      ogImage: '/og-image.png',
      giftsComponent: 'ComingSoonPage',
    });
    expect(result.status).toBe(1);
    for (const field of ['coupleNames', 'whatsappNumber', 'og:image', 'lista-de-presentes']) {
      expect(result.output).toContain(field);
    }
  });

  it('nunca imprime os valores configurados (nomes e telefone são dados pessoais)', () => {
    const result = check({ coupleNames: 'Ana & Bruno', whatsappNumber: '+55 11 90000-0000' });
    expect(result.output).not.toContain('Ana');
    expect(result.output).not.toContain('90000');
    const ok = check();
    expect(ok.output).not.toContain('Maria');
    expect(ok.output).not.toContain('98765');
  });

  it('aceita o og:image do repositório (domínio final lara-e-greg.web.app, issue #14)', () => {
    const repo = resolve(import.meta.dirname, '../..');
    const result = spawnSync(process.execPath, [SCRIPT, repo], { encoding: 'utf8' });
    expect(result.stdout + result.stderr).not.toContain('og:image');
  });
});
