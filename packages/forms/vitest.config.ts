import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  test: {
    // Each run in a temporary folder of its own, removed at the end (finding 130).
    globalSetup: ['../../scripts/vitest-temp.mjs'],
    // `node`, and it is a contract rather than a default: a form model that
    // needs a DOM to be tested is a form model that cannot run on the server
    // (SDD-33 §5).
    //
    // SDD-34 adds `./dom`, which is browser code by definition, and its tests
    // ask for happy-dom with a per-FILE `@vitest-environment` docblock. Keeping
    // the default at `node` is what makes that an exception a reader can see:
    // flipping the whole package would let a DOM dependency creep into a model
    // test and no one would notice until the server ran it.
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
      include: ['src/**/*.ts', 'impl/**/*.ts'].map((glob) => fileURLToPath(new URL(glob, import.meta.url)).replace(/\\/gu, '/')),
      exclude: ['**/*.d.ts'],
      thresholds: {
        // New package, so it is born at 100 in the four metrics and not at the
        // 80/80/75 floor of SDD-00. Four, not three: leaving `branches` behind
        // leaves exactly the error paths unmeasured.
        lines: 100,
        functions: 100,
        branches: 100,
        statements: 100,
      },
    },
  },
  resolve: {
    // Dev-time source resolution of the sibling package: no build coupling.
    alias: [
      { find: '@fudic/core', replacement: fileURLToPath(new URL('../core/src/index.ts', import.meta.url)) },
      { find: '@fudic/dom', replacement: fileURLToPath(new URL('../dom/src/index.ts', import.meta.url)) },
      // What `impl/` imports, as an app's plugin would serve it: the module generated from
      // `fudapi/rules.fudapi` (kept in step by a test of @fudic/api), over this package's source.
      { find: /^fudic:@fudic\/forms\/rules$/u, replacement: fileURLToPath(new URL('./test/generated/rules.browser.ts', import.meta.url)) },
      { find: /^@fudic\/forms\/contract$/u, replacement: fileURLToPath(new URL('./src/contract/index.ts', import.meta.url)) },
    ],
  },
});
