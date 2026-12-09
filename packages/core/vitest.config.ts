import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  test: {
    // Each run in a temporary folder of its own, removed at the end (finding 130).
    globalSetup: ['../../scripts/vitest-temp.mjs'],
    // Kept on happy-dom: `signal` is pure, but the emit-side runtime that lands
    // next (FudicElement, SDD-15 §3.7) is custom elements and shadow roots.
    environment: 'happy-dom',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      // The denominator is the whole package, not what the tests chose to look
      // at: without this, a file no test imports simply does not count, and
      // coverage goes UP by deleting tests.
      // Anchored to this package: vitest matches the glob anywhere in the absolute path,
      // so a bare `src/**` would also count every file under a parent folder named `src`.
      include: ['src/**/*.ts'].map((glob) => fileURLToPath(new URL(glob, import.meta.url)).replace(/\\/gu, '/')),
      thresholds: {
        // Everything left in the package is pure runtime, so the SDD-00 floor
        // (80/80/75) does not apply here: 100% is reachable and expected.
        // Four metrics, not three: leaving `statements` out leaves exactly the
        // error paths unmeasured.
        lines: 100,
        functions: 100,
        branches: 100,
        statements: 100,
      },
    },
  },
  resolve: {
    // Dev-time source resolution of the sibling package: no build coupling.
    alias: {
      '@fudic/dom': fileURLToPath(new URL('../dom/src/index.ts', import.meta.url)),
    },
  },
});
