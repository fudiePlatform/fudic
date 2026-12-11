import { defineConfig } from 'vitest/config';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** One part of a run split across machines: its coverage is partial, checked once the parts merge. */
const PART = process.env['FUDIC_COVERAGE_PART'] !== undefined;

export default defineConfig({
  // The real name of the folder, drive letter in upper case: VS Code opens it as `c:\`, and a
  // module id in one case and its mock in the other are two modules (bin.test.ts).
  root: realpathSync.native(fileURLToPath(new URL('.', import.meta.url))),
  test: {
    // Each run in a temporary folder of its own, removed at the end (finding 130).
    globalSetup: ['../../scripts/vitest-temp.mjs'],
    include: ['test/**/*.test.ts'],
    // The `new demo` end-to-end test runs a real `vite build` over the generated tree.
    testTimeout: 60_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      thresholds: PART ? {} : {
        lines: 80,
        functions: 80,
        branches: 75,
        // New code is born at 100 (CLAUDE.md): how `--in` links across packages (SDD-35).
        'src/workspace/link.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // New code is born at 100 (CLAUDE.md): the .fudspec generators (SDD-53).
        'src/plans/spec.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        'src/plans/term.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // New code is born at 100 (CLAUDE.md): the page and flow generators (SDD-82).
        'src/plans/page-spec.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        'src/plans/flow.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // New code is born at 100 (CLAUDE.md): `fudic translate` (SDD-58).
        'src/plans/translate.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // New code is born at 100 (CLAUDE.md): the help and the usage errors (BUG-50).
        'src/help/*.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        'src/version.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // New code is born at 100 (CLAUDE.md): approve, accept and history (SDD-65).
        'src/plans/history.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // The style guide (SDD-79): the command, and the files it writes.
        'src/plans/guide.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        'src/plans/guide-files.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // New code is born at 100 (CLAUDE.md): the runs of fudic test and fudic spec in the history (30).
        'src/runs.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // New code is born at 100 (CLAUDE.md): the development certificate and HTTPS (SDD-90).
        'src/cert/**/*.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
      },
    },
  },
  resolve: {
    // Dev-time source resolution of the workspace packages (same pattern as vite → compiler).
    alias: {
      '@fudic/api': fileURLToPath(new URL('../api/src/index.ts', import.meta.url)),
      '@fudic/compiler': fileURLToPath(new URL('../compiler/src/index.ts', import.meta.url)),
      '@fudic/conventions': fileURLToPath(new URL('../conventions/src/index.ts', import.meta.url)),
      '@fudic/formatter': fileURLToPath(new URL('../formatter/src/index.ts', import.meta.url)),
      '@fudic/language-core': fileURLToPath(new URL('../language-core/src/index.ts', import.meta.url)),
    },
  },
});
