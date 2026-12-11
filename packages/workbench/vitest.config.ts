import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** The test files that run examples/basic whole, with `fudic-workbench run`. */
const WHOLE_EXAMPLE = ['test/browser/run.test.ts', 'test/browser/example-green.test.ts'];

/** One part of a run split across machines: its coverage is partial, checked once the parts merge. */
const PART = process.env['FUDIC_COVERAGE_PART'] !== undefined;

export default defineConfig({
  test: {
    // Each run in a temporary folder of its own, removed at the end (finding 130).
    globalSetup: ['../../scripts/vitest-temp.mjs'],
    // Most files launch a browser whose every call waits at most five seconds: with one worker
    // per core they starve each other, and a screenshot or a wait times out at random.
    maxWorkers: 2,
    // Launching and closing Chrome in `beforeAll`/`afterAll` while every other package holds
    // the CPUs under `pnpm test` takes longer than the 10 s default (BUG-52, as in `terms`).
    hookTimeout: 60_000,
    // The files that run every criterion of examples/basic run each component's criteria in
    // parallel, a browser page apiece: beside the other browser files, a term's five seconds run
    // out (finding 131). So they go after everything else, and one at a time. No `include` up
    // here: a project that extends this config adds its own to it, and would run every file.
    projects: [
      { extends: true, test: { name: 'workbench', include: ['test/**/*.test.ts'], exclude: WHOLE_EXAMPLE, sequence: { groupOrder: 0 } } },
      { extends: true, test: { name: 'whole-example', include: WHOLE_EXAMPLE, fileParallelism: false, sequence: { groupOrder: 1 } } },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      // The denominator is the whole package, not what the tests chose to import:
      // a file no test reaches must show as 0%, never be invisible. Helpers stay out.
      // Anchored to this package: vitest matches the glob anywhere in the absolute path,
      // so a bare `src/**` would also count every file under a parent folder named `src`.
      include: ['src/**/*.ts'].map((glob) => fileURLToPath(new URL(glob, import.meta.url)).replace(/\\/gu, '/')),
      thresholds: PART ? {} : {
        // New code is born at 100 in all four metrics (CLAUDE.md).
        lines: 100,
        functions: 100,
        branches: 100,
        statements: 100,
      },
    },
  },
});
