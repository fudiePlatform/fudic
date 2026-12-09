import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Each run in a temporary folder of its own, removed at the end (finding 130).
    globalSetup: ['../../scripts/vitest-temp.mjs'],
    // `node`, and it is a contract rather than a default: nothing in this package
    // may resolve a container by walking the DOM (SDD-38 §4.2), so a suite that
    // needed a DOM to run would be a suite hiding the very thing it must forbid.
    // No happy-dom here, on purpose.
    environment: 'node',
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
        // New package, so it is born at 100 in the four metrics. Four, not three:
        // leaving `branches` behind leaves exactly the error paths unmeasured,
        // and in an injector the error paths are half the product.
        lines: 100,
        functions: 100,
        branches: 100,
        statements: 100,
      },
    },
  },
});
