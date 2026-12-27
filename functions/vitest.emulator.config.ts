import { defineConfig } from 'vitest/config';

// Testes contra o emulador do Firestore. Rode pela raiz: `npm run test:emulator`
// (firebase emulators:exec sobe o emulador e define FIRESTORE_EMULATOR_HOST).
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.emulator.spec.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
