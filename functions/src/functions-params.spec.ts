import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';

// Parâmetros das Functions no deploy (issue #22): o `firebase deploy --non-interactive` falha se um
// param (defineString, defineBoolean...) não tiver valor em functions/.env.lg-site-casamento, mesmo
// com `default` no código. A trava confere o arquivo antes de publicar e garante que ele não tem
// segredo.

const ROOT = resolve(import.meta.dirname, '../..');
const SCRIPT = resolve(ROOT, 'scripts/check-functions-params.mjs');
const ENV_FILE = 'functions/.env.lg-site-casamento';
const WEBHOOK_URL = 'https://lara-e-greg.web.app/api/webhooks/mercado-pago';

const INDEX = `import { defineBoolean, defineSecret, defineString } from 'firebase-functions/params';
const IP_HMAC_KEY = defineSecret('RSVP_IP_HMAC_KEY');
const accessToken = defineSecret('MERCADO_PAGO_ACCESS_TOKEN');
const publicKey = defineSecret('MERCADO_PAGO_PUBLIC_KEY');
const webhookSecret = defineSecret('MERCADO_PAGO_WEBHOOK_SECRET');
const webhookUrl = defineString('MERCADO_PAGO_WEBHOOK_URL', { default: '' });
const donorNameEnabled = defineBoolean('DONOR_NAME_ENABLED', { default: true });
const donorMessageEnabled = defineBoolean('DONOR_MESSAGE_ENABLED', {
  default: true,
});
`;

const VALID_ENV = `MERCADO_PAGO_WEBHOOK_URL=${WEBHOOK_URL}
DONOR_NAME_ENABLED=false
DONOR_MESSAGE_ENABLED=false
`;

let dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

function fixture(files: Record<string, string | null>): string {
  const root = mkdtempSync(join(tmpdir(), 'functions-params-'));
  dirs.push(root);
  const all: Record<string, string | null> = {
    'functions/src/index.ts': INDEX,
    [ENV_FILE]: VALID_ENV,
    ...files,
  };
  for (const [path, content] of Object.entries(all)) {
    if (content === null) continue;
    const full = join(root, path);
    mkdirSync(resolve(full, '..'), { recursive: true });
    writeFileSync(full, content);
  }
  return root;
}

function check(root: string) {
  const result = spawnSync(process.execPath, [SCRIPT, root], { encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

describe('trava dos parâmetros das Functions (scripts/check-functions-params.mjs)', () => {
  it('passa no repositório real', () => {
    const result = check(ROOT);
    expect(result.output).toBe('');
    expect(result.status).toBe(0);
  });

  it('passa com os três params definidos', () => {
    expect(check(fixture({})).status).toBe(0);
  });

  it('falha sem o arquivo .env do projeto real', () => {
    const result = check(fixture({ [ENV_FILE]: null }));
    expect(result.status).toBe(1);
    expect(result.output).toContain(ENV_FILE);
  });

  it.each(['MERCADO_PAGO_WEBHOOK_URL', 'DONOR_NAME_ENABLED', 'DONOR_MESSAGE_ENABLED'])(
    'falha se %s faltar',
    (name) => {
      const env = VALID_ENV.split('\n')
        .filter((line) => !line.startsWith(`${name}=`))
        .join('\n');
      const result = check(fixture({ [ENV_FILE]: env }));
      expect(result.status).toBe(1);
      expect(result.output).toContain(name);
    },
  );

  it('falha se um param tiver valor vazio', () => {
    const env = VALID_ENV.replace(`=${WEBHOOK_URL}`, '=');
    const result = check(fixture({ [ENV_FILE]: env }));
    expect(result.status).toBe(1);
    expect(result.output).toContain('MERCADO_PAGO_WEBHOOK_URL');
  });

  it('ignora linha comentada (o param continua faltando)', () => {
    const env = VALID_ENV.replace('DONOR_NAME_ENABLED=false', '# DONOR_NAME_ENABLED=false');
    const result = check(fixture({ [ENV_FILE]: env }));
    expect(result.status).toBe(1);
    expect(result.output).toContain('DONOR_NAME_ENABLED');
  });

  it('pega um param novo declarado em qualquer arquivo das Functions', () => {
    const root = fixture({
      'functions/src/novo/config.ts': `const x = defineInt('LIMITE_NOVO', { default: 3 });\n`,
    });
    const result = check(root);
    expect(result.status).toBe(1);
    expect(result.output).toContain('LIMITE_NOVO');
  });

  it('não lê params de arquivos de teste', () => {
    const root = fixture({
      'functions/src/x.spec.ts': `defineString('SO_NO_TESTE');\n`,
    });
    expect(check(root).status).toBe(0);
  });

  it('falha se não achar nenhum param declarado (a leitura quebrou)', () => {
    const result = check(fixture({ 'functions/src/index.ts': 'export {};\n' }));
    expect(result.status).toBe(1);
  });

  it.each(['sim', 'True', '1', ''])('falha se um param booleano valer %j', (value) => {
    const env = VALID_ENV.replace('DONOR_MESSAGE_ENABLED=false', `DONOR_MESSAGE_ENABLED=${value}`);
    const result = check(fixture({ [ENV_FILE]: env }));
    expect(result.status).toBe(1);
    expect(result.output).toContain('DONOR_MESSAGE_ENABLED');
  });

  it('falha se a URL do webhook não for https absoluta', () => {
    const env = VALID_ENV.replace(WEBHOOK_URL, 'http://lara-e-greg.web.app/api/webhooks/x');
    expect(check(fixture({ [ENV_FILE]: env })).status).toBe(1);
  });

  it('falha com chave não declarada no código', () => {
    const result = check(fixture({ [ENV_FILE]: `${VALID_ENV}OUTRA_COISA=1\n` }));
    expect(result.status).toBe(1);
    expect(result.output).toContain('OUTRA_COISA');
  });

  it.each([
    'RSVP_IP_HMAC_KEY',
    'MERCADO_PAGO_ACCESS_TOKEN',
    'MERCADO_PAGO_PUBLIC_KEY',
    'MERCADO_PAGO_WEBHOOK_SECRET',
  ])('falha com o segredo %s no arquivo, sem imprimir o valor', (name) => {
    const value = 'valor-que-nao-pode-aparecer';
    const result = check(fixture({ [ENV_FILE]: `${VALID_ENV}${name}=${value}\n` }));
    expect(result.status).toBe(1);
    expect(result.output).toContain(name);
    expect(result.output).not.toContain(value);
  });

  it.each(['API_KEY', 'ALGUM_TOKEN', 'SENHA_PASSWORD', 'CLIENT_SECRET', 'PRIVATE_X'])(
    'falha com nome de segredo %s, mesmo declarado com defineString',
    (name) => {
      const root = fixture({
        'functions/src/index.ts': `${INDEX}const x = defineString('${name}');\n`,
        [ENV_FILE]: `${VALID_ENV}${name}=abc\n`,
      });
      const result = check(root);
      expect(result.status).toBe(1);
      expect(result.output).toContain(name);
    },
  );

  it.each([
    'APP_USR-1234567890123456-010101-abcdef',
    'TEST-1234abcd-12ab-34cd-56ef-1234567890ab',
    'aB3dE6gH9jK2mN5pQ8sT1vW4yZ7bC0eF',
    '0123456789abcdef0123456789abcdef',
    'https://user:senha@lara-e-greg.web.app/api',
    'https://lara-e-greg.web.app/api?token=abc',
    '-----BEGIN PRIVATE KEY-----',
  ])('falha com valor com cara de token (%s), sem imprimir o valor', (value) => {
    const env = VALID_ENV.replace(WEBHOOK_URL, value);
    const result = check(fixture({ [ENV_FILE]: env }));
    expect(result.status).toBe(1);
    expect(result.output).toContain('MERCADO_PAGO_WEBHOOK_URL');
    expect(result.output).not.toContain(value);
  });
});

describe('trava dos params: revisão do Prumo, rodada 1', () => {
  it('falha com URL duplicada, a primeira com cara de token, sem imprimir valores', () => {
    const token = 'APP_USR-1234567890123456-010101-abcdef';
    const env = `MERCADO_PAGO_WEBHOOK_URL=${token}\n${VALID_ENV}`;
    const result = check(fixture({ [ENV_FILE]: env }));
    expect(result.status).toBe(1);
    expect(result.output).toContain('MERCADO_PAGO_WEBHOOK_URL duplicad');
    expect(result.output).not.toContain(token);
    expect(result.output).not.toContain(WEBHOOK_URL);
  });

  it('falha com DONOR_NAME_ENABLED duplicado (true e depois false), sem imprimir valores', () => {
    const env = `DONOR_NAME_ENABLED=true\n${VALID_ENV}`;
    const result = check(fixture({ [ENV_FILE]: env }));
    expect(result.status).toBe(1);
    expect(result.output).toContain('DONOR_NAME_ENABLED duplicad');
    expect(result.output).not.toMatch(/=(true|false)/);
  });

  it.each([
    ['lixo no caminho', 'https://lara-e-greg.web.app/api/<script>'],
    ['lixo no caminho com aspas', 'https://lara-e-greg.web.app/api/"x"'],
    ['espaço no caminho', 'https://lara-e-greg.web.app/api/web hooks/mercado-pago'],
    ['espaço no host', 'https://lara-e-greg .web.app/api'],
    ['ponto duplo no host', 'https://a..b.com/api'],
    ['ponto no início do host', 'https://.lara-e-greg.web.app/api'],
    ['ponto no fim do host', 'https://lara-e-greg.web.app./api'],
    ['host sem ponto', 'https://localhost/api'],
    ['IPv4', 'https://192.168.0.1/api'],
    ['IPv6', 'https://[::1]/api'],
    ['http', 'http://lara-e-greg.web.app/api/webhooks/mercado-pago'],
    ['credenciais', 'https://user:senha@lara-e-greg.web.app/api'],
    ['só usuário', 'https://user@lara-e-greg.web.app/api'],
    ['query', 'https://lara-e-greg.web.app/api?x=1'],
    ['hash', 'https://lara-e-greg.web.app/api#x'],
    ['não é URL', 'lara-e-greg.web.app/api'],
  ])('falha com URL inválida (%s), sem imprimir o valor', (_, value) => {
    const env = VALID_ENV.replace(WEBHOOK_URL, value);
    const result = check(fixture({ [ENV_FILE]: env }));
    expect(result.status).toBe(1);
    expect(result.output).toContain('MERCADO_PAGO_WEBHOOK_URL');
    expect(result.output).not.toContain(value);
  });

  it('aceita a URL real do webhook', () => {
    const result = check(fixture({}));
    expect(result.output).toBe('');
    expect(result.status).toBe(0);
  });

  it('trata defineJsonSecret como segredo', () => {
    const root = fixture({
      'functions/src/index.ts': `${INDEX}const cfg = defineJsonSecret('MP_CONFIG');\n`,
      [ENV_FILE]: `${VALID_ENV}MP_CONFIG={"a":1}\n`,
    });
    const result = check(root);
    expect(result.status).toBe(1);
    expect(result.output).toContain('MP_CONFIG é segredo');
    expect(result.output).not.toContain('{"a":1}');
  });
});

describe('functions/.env.lg-site-casamento', () => {
  it('versiona exatamente os três valores definidos na issue #22', () => {
    const lines = readFileSync(resolve(ROOT, ENV_FILE), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));
    expect(lines).toEqual([
      `MERCADO_PAGO_WEBHOOK_URL=${WEBHOOK_URL}`,
      'DONOR_NAME_ENABLED=false',
      'DONOR_MESSAGE_ENABLED=false',
    ]);
  });

  function ignored(path: string): boolean {
    const result = spawnSync('git', ['check-ignore', '--no-index', '-q', path], { cwd: ROOT });
    expect([0, 1]).toContain(result.status);
    return result.status === 0;
  }

  it('não é ignorado pelo .gitignore', () => {
    expect(ignored(ENV_FILE)).toBe(false);
  });

  it.each([
    '.env',
    '.env.local',
    'functions/.env',
    'functions/.env.local',
    'functions/.env.demo-lg-site-casamento',
    'functions/.env.outro-projeto',
    'functions/.secret.local',
    'web/.env.production',
  ])('o .gitignore continua ignorando %s', (path) => {
    expect(ignored(path)).toBe(true);
  });

  it('é o único .env versionado além dos exemplos', () => {
    const files = spawnSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
      .stdout.split('\n')
      .filter((file) => /(^|\/)\.(env|secret)(\.|$)/.test(file));
    expect(files.filter((file) => !file.endsWith('.env.example'))).toEqual([ENV_FILE]);
  });
});

describe('emuladores (projeto demo) não pedem valor de param', () => {
  it('todo param não secreto declarado tem default no código', () => {
    const source = readFileSync(resolve(ROOT, 'functions/src/index.ts'), 'utf8');
    const declarations = [
      ...source.matchAll(/define(?:String|Boolean|Int|Float|List)\(\s*'(\w+)'([^)]*)\)/g),
    ];
    expect(declarations.length).toBeGreaterThan(0);
    for (const [, name, options] of declarations) {
      expect(options, name).toMatch(/default:/);
    }
  });
});

describe('workflow de deploy roda a trava dos params', () => {
  interface Step {
    uses?: string;
    run?: string;
  }
  const deploy = parse(readFileSync(resolve(ROOT, '.github/workflows/deploy.yml'), 'utf8')) as {
    jobs: Record<string, { steps: Step[] }>;
  };
  const steps = Object.values(deploy.jobs)[0]?.steps ?? [];
  const index = (pattern: RegExp) => steps.findIndex((step) => pattern.test(step.run ?? ''));

  it('antes de autenticar e de publicar, logo depois do npm ci', () => {
    const install = index(/^npm ci$/m);
    const check = index(/^node scripts\/check-functions-params\.mjs$/m);
    const auth = steps.findIndex((step) => step.uses?.startsWith('google-github-actions/auth@'));
    const publish = index(/firebase\s+deploy/);
    expect(check).toBeGreaterThan(install);
    expect(check).toBeLessThan(auth);
    expect(check).toBeLessThan(publish);
  });
});

describe('README', () => {
  const readme = readFileSync(resolve(ROOT, 'README.md'), 'utf8');

  it('documenta o arquivo, a trava e o que fazer ao adicionar um param', () => {
    expect(readme).toContain('`functions/.env.lg-site-casamento`');
    expect(readme).toContain('scripts/check-functions-params.mjs');
    expect(readme).toMatch(/### Ao adicionar um parâmetro das Functions/);
    expect(readme).not.toContain('usam o\n   padrão no deploy sem interação');
  });
});
