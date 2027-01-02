import { defineConfig } from 'vitest/config';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  // The real name of the folder, drive letter in upper case: VS Code opens it as `c:\`, and a
  // module id in one case and its mock in the other are two modules (plugin.test.ts).
  root: realpathSync.native(fileURLToPath(new URL('.', import.meta.url))),
  test: {
    // Each run in a temporary folder of its own, removed at the end (finding 130).
    globalSetup: ['../../scripts/vitest-temp.mjs'],
    include: ['test/**/*.test.ts'],
    // The first request to a dev server compiles the page cold: 1-4s alone, and over the 5s
    // default once `pnpm -r test` or coverage has the CPUs.
    testTimeout: 30_000,
    // What a build writes under `.fudic` (the edge, the prerender's copy of it) is imported by
    // Node, as the CLI imports it: through the runner it would be transformed again, and a stack
    // would go through that transform's map instead of the one beside each chunk.
    server: { deps: { external: [/[\\/]\.fudic[\\/]/u] } },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 75,
        // New code is born at 100 (SDD-00): `swbuild.ts` arrived with BUG-03, so the
        // floor it was written under is the one it keeps.
        'src/swbuild.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // SDD-84: the app's headers in the build, born at 100.
        'src/headers.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // Finding 1 of the website: the preview compresses what it serves, born at 100.
        'src/compress.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // The project's style guide, read by the host (SDD-42), and the registry that names
        // every file a `.fud` links (BUG-40). Same rule, same floor, from their first commit.
        'src/styles.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // The style guide of a package, as the build reads it (SDD-79).
        'src/guide.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        'src/linked-assets.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // The libraries of SDD-43: what a `<link>` names before the graph is walked, and the
        // compiler range a library declares. Same rule, same floor, from their first commit.
        'src/link-check.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        'src/peer-check.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // SDD-35: born at 100. How the build tells a diagnostic, how it says a typecheck, and
        // the live check of `vite dev`.
        'src/report.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        'src/typecheck.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        'src/dev-typecheck.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // The per-build memory (graphs, compiled modules) and the compile it serves: born at 100.
        'src/build-memory.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        'src/compile.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        'src/background-check.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // SDD-60: the `.fudapi` of a project and the root that loads their implementations.
        'src/api-modules.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        'src/api-root.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // SDD-82: the workbench's hooks, born at 100.
        'src/bench-hooks.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // SDD-93: a library compiled once and published under /_fudic, born at 100.
        'src/library.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // SDD-95: where a prerender error was thrown, and the modules shared by content.
        'src/error-location.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        'src/snippet-modules.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // The components of /_guide, born at 100.
        'src/catalog.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
        // Finding 172: dev's io, which remembers what it can check against the disk.
        'src/io.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
      },
    },
  },
  resolve: {
    // Dev-time source resolution of the compiler: no build coupling (same pattern
    // as transport → ssr).
    alias: {
      '@fudic/compiler': fileURLToPath(new URL('../compiler/src/index.ts', import.meta.url)),
      '@fudic/conventions': fileURLToPath(new URL('../conventions/src/index.ts', import.meta.url)),
    },
  },
});
