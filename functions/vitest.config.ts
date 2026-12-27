import { defineConfig } from 'vitest/config';

// Testes de unidade. Os que dependem do emulador do Firestore (*.emulator.spec.ts) rodam com
// vitest.emulator.config.ts, via `npm run test:emulator` na raiz.
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    exclude: ['src/**/*.emulator.spec.ts', 'node_modules/**'],
  },
});
