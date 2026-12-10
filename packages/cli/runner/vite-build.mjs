// One project's `vite build` through Vite's API (see `src/run.ts`, `runBuilds`).
//
// Plain JavaScript and outside `src`, like `vitest-projects.mjs`: started by path, with the
// project's own vite. Vite's command line prints the whole stack of Rolldown and of Vite after
// an error of the build (CLI-11); the error itself already says what is wrong and where, with
// its code and its link, so this prints that and nothing else.
//
// Arguments: the path of vite's `dist/node/index.js`, then the project's dir.
import { pathToFileURL } from 'node:url';

const [viteNode, root] = process.argv.slice(2);
const { createBuilder } = await import(pathToFileURL(viteNode).href);
try {
  // What `vite build` does: every environment of the app — the browser's and the server's.
  const builder = await createBuilder({ root }, null);
  await builder.buildApp();
} catch (error) {
  // Rolldown gathers the errors of the plugins in `errors`; any other error is one on its own.
  const errors = Array.isArray(error?.errors) && error.errors.length > 0 ? error.errors : [error];
  for (const one of errors) process.stderr.write(`\n${String(one?.message ?? one).trim()}\n`);
  process.exit(1);
}
