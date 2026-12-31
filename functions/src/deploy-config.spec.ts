import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import * as functions from './index';

// Configuração de publicação (issue #12): projeto real só no deploy manual; emuladores, testes e
// smoke sempre presos ao projeto demo, com --project explícito.

const ROOT = resolve(import.meta.dirname, '../..');
const REAL_PROJECT = 'lg-site-casamento';
const DEMO_PROJECT = 'demo-lg-site-casamento';

function read(path: string): string {
  return readFileSync(resolve(ROOT, path), 'utf8');
}

function json(path: string): unknown {
  return JSON.parse(read(path));
}

function npmScripts(path: string): Record<string, string> {
  return (json(path) as { scripts?: Record<string, string> }).scripts ?? {};
}

/** Comandos `firebase ...` de um texto de shell (scripts do npm ou `run` de workflow). */
function firebaseCommands(text: string): string[] {
  return text
    .split(/&&|\|\||;|\n/)
    .map((part) => part.trim())
    .filter((part) => /(^|\s|npx\s+)firebase\s/.test(part));
}

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
}

interface Job {
  environment?: string | { name: string };
  permissions?: Record<string, string>;
  steps: Step[];
}

interface Workflow {
  on: Record<string, unknown>;
  permissions?: Record<string, string>;
  concurrency?: { group: string; 'cancel-in-progress'?: boolean };
  jobs: Record<string, Job>;
}

function workflow(file: string): Workflow {
  return parse(read(`.github/workflows/${file}`)) as Workflow;
}

describe('.firebaserc', () => {
  it('usa o projeto real lg-site-casamento como padrão', () => {
    const rc = json('.firebaserc') as { projects: Record<string, string> };
    expect(rc.projects['default']).toBe(REAL_PROJECT);
  });
});

describe('scripts locais e de CI ficam presos ao projeto demo', () => {
  const packages = ['package.json', 'functions/package.json', 'web/package.json'];

  it.each(packages)('todo comando firebase em %s passa --project demo', (file) => {
    const scripts = npmScripts(file);
    for (const [name, script] of Object.entries(scripts)) {
      for (const command of firebaseCommands(script)) {
        expect(command, `script ${name}`).toContain(`--project ${DEMO_PROJECT}`);
      }
    }
  });

  it('os scripts de emulador existem e chamam o firebase (o teste acima não é vazio)', () => {
    const scripts = npmScripts('package.json');
    for (const name of ['emulators', 'test:emulator', 'emulators:smoke']) {
      expect(firebaseCommands(scripts[name] ?? ''), name).not.toEqual([]);
    }
  });

  it('nenhum script do npm publica', () => {
    for (const file of packages) {
      const scripts = npmScripts(file);
      for (const script of Object.values(scripts)) {
        expect(script).not.toMatch(/firebase\s+(deploy|hosting:channel|functions:secrets:set)/);
      }
    }
  });

  it('os testes no emulador usam o projeto demo', () => {
    expect(read('functions/src/rsvp/emulator-helpers.ts')).toContain(
      `PROJECT_ID = '${DEMO_PROJECT}'`,
    );
  });

  const ciWorkflows = readdirSync(resolve(ROOT, '.github/workflows')).filter(
    (file) => file !== 'deploy.yml',
  );

  it.each(ciWorkflows)(
    '%s não cita o projeto real e não chama firebase sem --project demo',
    (file) => {
      const text = read(`.github/workflows/${file}`);
      expect(text).not.toMatch(new RegExp(`(?<!demo-)${REAL_PROJECT}`));
      for (const job of Object.values(workflow(file).jobs)) {
        for (const step of job.steps) {
          for (const command of firebaseCommands(step.run ?? '')) {
            expect(command).toContain(`--project ${DEMO_PROJECT}`);
          }
        }
      }
    },
  );
});

describe('workflow de deploy', () => {
  const deploy = workflow('deploy.yml');
  const jobs = Object.values(deploy.jobs);
  const job = jobs[0] as Job;
  const steps = job.steps;
  const index = (predicate: (step: Step) => boolean): number => steps.findIndex(predicate);
  const runs = (pattern: RegExp) => (step: Step) => pattern.test(step.run ?? '');
  const deployIndex = index(runs(/firebase\s+deploy/));
  const deployStep = steps[deployIndex] as Step;

  it('só dispara manualmente: push na main, PR ou agenda nunca publicam', () => {
    expect(Object.keys(deploy.on)).toEqual(['workflow_dispatch']);
  });

  it('oferece --only por input, com tudo como padrão', () => {
    const dispatch = deploy.on['workflow_dispatch'] as {
      inputs: Record<string, { type: string; default: string; options: string[] }>;
    };
    const only = dispatch.inputs['only'];
    expect(only?.type).toBe('choice');
    expect(only?.default).toBe('tudo');
    expect(only?.options).toEqual(
      expect.arrayContaining([
        'tudo',
        'hosting',
        'firestore:rules',
        'firestore:indexes',
        'functions',
      ]),
    );
  });

  it('tem um único job, no Environment production (aprovação exigível)', () => {
    expect(jobs).toHaveLength(1);
    const environment = job.environment;
    expect(typeof environment === 'string' ? environment : environment?.name).toBe('production');
  });

  it('nunca roda dois deploys ao mesmo tempo nem cancela um em andamento', () => {
    expect(deploy.concurrency?.group).toBeTruthy();
    expect(deploy.concurrency?.group).not.toContain('${{');
    expect(deploy.concurrency?.['cancel-in-progress']).toBe(false);
  });

  it('usa permissões mínimas: nada no workflow, só leitura e OIDC no job', () => {
    expect(deploy.permissions).toEqual({});
    expect(job.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
  });

  it('fixa toda action num commit (SHA de 40 caracteres)', () => {
    const uses = steps.flatMap((step) => (step.uses ? [step.uses] : []));
    expect(uses.length).toBeGreaterThan(0);
    for (const action of uses) {
      expect(action).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
    }
  });

  it('autentica no Google por Workload Identity Federation, sem chave em segredo', () => {
    const auth = steps.find((step) => step.uses?.startsWith('google-github-actions/auth@'));
    expect(auth?.with).toEqual(
      expect.objectContaining({
        workload_identity_provider: '${{ vars.GCP_WORKLOAD_IDENTITY_PROVIDER }}',
        service_account: '${{ vars.GCP_SERVICE_ACCOUNT }}',
      }),
    );
    expect(auth?.with).not.toHaveProperty('credentials_json');
  });

  it('roda a trava de placeholders, formatação, lint, tipos, testes e build antes de autenticar e publicar', () => {
    const auth = index((step) => step.uses?.startsWith('google-github-actions/auth@') ?? false);
    const checks = [
      runs(/node scripts\/check-launch-ready\.mjs/),
      runs(/npm run format:check/),
      runs(/npm run lint/),
      runs(/npm run typecheck/),
      runs(/npm test/),
      runs(/npm run build/),
    ].map(index);
    for (const position of checks) {
      expect(position).toBeGreaterThanOrEqual(0);
      expect(position).toBeLessThan(auth);
    }
    expect(auth).toBeLessThan(deployIndex);
  });

  it('depois de autenticar e antes de publicar, confere que todo segredo das Functions existe', () => {
    const declared = [...read('functions/src/index.ts').matchAll(/defineSecret\('(\w+)'\)/g)].map(
      (m) => m[1] ?? '',
    );
    // Os segredos ligados de fato às funções publicadas (hoje, todos na api, #18).
    const bound = Object.values(functions).flatMap((fn) => {
      const vars = fn.__endpoint.secretEnvironmentVariables;
      return Array.isArray(vars) ? vars.map((s) => s.key) : [];
    });
    const secrets = [...new Set([...declared, ...bound])].sort();
    expect(secrets).toEqual([
      'MERCADO_PAGO_ACCESS_TOKEN',
      'MERCADO_PAGO_PUBLIC_KEY',
      'MERCADO_PAGO_WEBHOOK_SECRET',
      'RSVP_IP_HMAC_KEY',
    ]);
    const auth = index((step) => step.uses?.startsWith('google-github-actions/auth@') ?? false);
    const check = index(runs(/gcloud secrets versions describe latest/));
    expect(check).toBeGreaterThan(auth);
    expect(check).toBeLessThan(deployIndex);
    const step = steps[check] as Step;
    for (const secret of secrets) {
      expect(String(step.env?.['SECRETS']).split(/\s+/)).toContain(secret);
    }
    expect(step.run).toContain('--project lg-site-casamento');
  });

  it('depois de autenticar e antes de publicar, confere o catálogo real de presentes (só leitura)', () => {
    const auth = index((step) => step.uses?.startsWith('google-github-actions/auth@') ?? false);
    const check = index(runs(/node functions\/scripts\/check-gift-catalog\.ts lg-site-casamento/));
    expect(check).toBeGreaterThan(auth);
    expect(check).toBeLessThan(deployIndex);
  });

  it('roda a trava de placeholders depois do npm ci (ela usa o pacote typescript)', () => {
    const install = index(runs(/^npm ci$/m));
    const launchCheck = index(runs(/node scripts\/check-launch-ready\.mjs/));
    expect(install).toBeGreaterThanOrEqual(0);
    expect(launchCheck).toBeGreaterThan(install);
  });

  it('publica com --project lg-site-casamento explícito e sem interação', () => {
    const run = deployStep.run ?? '';
    for (const command of firebaseCommands(run)) {
      expect(command).toContain(`--project ${REAL_PROJECT}`);
      expect(command).toContain('--non-interactive');
    }
    expect(firebaseCommands(run).length).toBeGreaterThan(0);
  });

  it('aceita só os valores conhecidos de only e sai com erro em qualquer outro', () => {
    const run = deployStep.run ?? '';
    expect(run).toMatch(/case "\$ONLY" in/);
    expect(run).toContain('tudo|hosting|firestore:rules|firestore:indexes|functions)');
    expect(run).toMatch(/\*\)[\s\S]*exit 1[\s\S]*esac/);
    const caseIndex = run.indexOf('case "$ONLY" in');
    const firstDeploy = run.search(/firebase\s+deploy/);
    expect(caseIndex).toBeLessThan(firstDeploy);
  });

  it('o README configura o WIF aceitando só o Environment production na main, com o sub imutável do repositório', () => {
    // O repositório foi criado depois de 15/07/2026: o sub do OIDC traz os ids do dono e do
    // repositório (GET /repos/{owner}/{repo}/actions/oidc/customization/sub).
    const sub =
      'repo:javi-technology@222522703/lg-site-casamento@1514202747:environment:production';
    const readme = read('README.md');
    expect(readme).toContain(
      `--attribute-condition="assertion.sub == '${sub}' && assertion.ref == 'refs/heads/main'"`,
    );
    expect(readme).toContain(`workloadIdentityPools/github/subject/${sub}"`);
    expect(readme).not.toContain('repo:javi-technology/lg-site-casamento:environment');
  });

  it('passa o input por variável de ambiente, nunca interpolado no shell', () => {
    for (const step of steps) {
      expect(step.run ?? '').not.toContain('${{');
    }
    expect(deployStep.env?.['ONLY']).toBe('${{ inputs.only }}');
    expect(deployStep.run).toContain('--only "$ONLY"');
  });
});

describe('consolidação das rotas HTTP na função api (#18)', () => {
  const WEBHOOK_URL = 'https://lara-e-greg.web.app/api/webhooks/mercado-pago';

  it('o workflow de deploy lista só as funções que existem', () => {
    const text = read('.github/workflows/deploy.yml');
    expect(text).toContain('Functions api e purgeRsvp');
    expect(text).not.toContain('expireGiftReservations');
    expect(text).not.toContain('mercadoPagoWebhook');
    expect(text).not.toMatch(/Functions rsvp|, health,/);
  });

  it('o input only e a validação do ONLY não citam funções removidas', () => {
    const dispatch = workflow('deploy.yml').on['workflow_dispatch'] as {
      inputs: Record<string, { options: string[] }>;
    };
    const run =
      workflow('deploy.yml').jobs['deploy']?.steps.find((s) =>
        /firebase\s+deploy/.test(s.run ?? ''),
      )?.run ?? '';
    const removed = /functions:(health|rsvp|mercadoPagoWebhook)\b/;
    for (const option of dispatch.inputs['only']?.options ?? []) {
      expect(option).not.toMatch(removed);
    }
    expect(run).toContain('case "$ONLY" in');
    expect(run).not.toMatch(removed);
  });

  it('o README registra a nova URL do webhook para o painel do Mercado Pago', () => {
    const readme = read('README.md');
    expect(readme).toContain(WEBHOOK_URL);
    expect(readme).not.toContain('cloudfunctions.net/mercadoPagoWebhook');
    expect(readme).not.toContain('função `mercadoPagoWebhook`');
    expect(readme).not.toContain('função `health`');
    expect(readme).not.toContain('função `rsvp`');
    expect(readme).toContain('us-central1/api/health');
    expect(readme).not.toMatch(/us-central1\/health\b/);
  });
});

describe('lista de presentes sem cota (#24)', () => {
  it('não mantém os índices da expiração de reservas (holdUntil)', () => {
    const indexes = JSON.parse(read('firestore.indexes.json')) as { indexes: unknown[] };
    expect(JSON.stringify(indexes)).not.toContain('holdUntil');
  });
});
