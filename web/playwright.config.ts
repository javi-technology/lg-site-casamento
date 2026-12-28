import { defineConfig, devices } from '@playwright/test';

// Teste de layout em navegador real (Chromium). Sobe o build de produção duas vezes: com a
// configuração padrão (nomes e WhatsApp definitivos, #15) e com a configuração de exemplo preenchida.
// Portas próprias, trocáveis por E2E_PORT para não colidir com outros projetos.
const port = Number(process.env['E2E_PORT'] ?? 4321);
const examplePort = port + 1;
const ci = Boolean(process.env['CI']);

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? [['list'], ['github']] : 'list',
  use: { ...devices['Desktop Chrome'], trace: 'retain-on-failure' },
  projects: [
    {
      name: 'padrao',
      testIgnore: '**/exemplo.e2e.ts',
      use: { baseURL: `http://127.0.0.1:${String(port)}` },
    },
    { name: 'exemplo', use: { baseURL: `http://127.0.0.1:${String(examplePort)}` } },
  ],
  webServer: [
    {
      command: `ng serve --configuration production --host 127.0.0.1 --port ${String(port)}`,
      url: `http://127.0.0.1:${String(port)}`,
      reuseExistingServer: !ci,
      timeout: 120_000,
    },
    {
      command: `ng serve --configuration exemplo --host 127.0.0.1 --port ${String(examplePort)}`,
      url: `http://127.0.0.1:${String(examplePort)}`,
      reuseExistingServer: !ci,
      timeout: 120_000,
    },
  ],
});
