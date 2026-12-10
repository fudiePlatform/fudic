import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  test: {
    // Each run in a temporary folder of its own, removed at the end (finding 130).
    globalSetup: ['../../scripts/vitest-temp.mjs'],
    // Node provides the real platform primitives this shell runs on:
    // MessageChannel/MessagePort, BroadcastChannel, ReadableStream,
    // structuredClone, fetch/Request/Response. SW/WW globals are doubles.
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      thresholds: {
        // SDD-00 floor for the double-driven modules (router, main)...
        lines: 80,
        functions: 80,
        branches: 75,
        // ...and near-100% for the pure ones (SDD-20 §6.1–§6.12).
        'src/manifest.ts': { lines: 100, functions: 100, branches: 100 },
        'src/linker.ts': { lines: 100, functions: 100, branches: 100 },
        'src/control.ts': { lines: 100, functions: 100, branches: 100 },
        // `store.ts` joins them (BUG-04 close-out). 170 lines, no dependencies, and with
        // the `VaryingCache` double every branch is provokable — which is exactly why the
        // defect of BUG-04 could hide here: against a `Map` keyed by URL, it cannot.
        'src/store.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        'src/csp.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // SDD-84: the app's headers as the manifest carries them.
        'src/headers.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // Finding 107: a prerendered page proved by hashes.
        'src/static-page.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
      },
    },
  },
  resolve: {
    // Dev-time source resolution of the sibling packages: no build coupling.
    alias: {
      '@fudic/ssr': fileURLToPath(new URL('../ssr/src/index.ts', import.meta.url)),
      '@fudic/dom': fileURLToPath(new URL('../dom/src/index.ts', import.meta.url)),
    },
  },
});
