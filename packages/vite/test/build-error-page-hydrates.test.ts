/**
 * Finding 53: the components of `_error.fud` hydrate in the build as they do in dev. The error
 * page has no URL and no place in the route table, and still it gets its coordinator and the
 * client chunks of its components; its head names the coordinator, never an empty `src`.
 */

import { describe, it, expect } from 'vitest';
import { build } from 'vite';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fudic } from '../src/index.js';
import { runtimeAlias, writeTypecheckConfig } from './helpers/alias.js';

const LAYOUT = `<!DOCTYPE html>
<html>
<head>
  <script type="module" src="fudic:runtime"></script>
  @RenderHead()
</head>
<body>@RenderBody()</body>
</html>
`;

/** A route with nothing to hydrate: alone, the build would emit no coordinator at all. */
const INDEX = '<link rel="layout" href="../layouts/_layout.fud">\n<head><title>Home</title></head>\n<p>home</p>\n';

const ERROR = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="component" href="../components/app-toggle.fud">
<head><title>@data.status</title></head>
<h1>@data.status</h1>
<app-toggle></app-toggle>
`;

/** A component that hydrates: a signal and a click. */
const TOGGLE = `@code {
  import { signal } from '@fudic/core';
  const on = signal(false);
  function flip() { on.set(!on()); }
}

<app-toggle>
  <template shadowrootmode="open">
    <button @click="@flip">@on()</button>
  </template>
</app-toggle>
`;

/** Every file under `dir`, relative, with forward slashes. */
function filesOf(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesOf(join(dir, entry.name), `${prefix}${entry.name}/`) : [`${prefix}${entry.name}`],
  );
}

describe('vite build — the components of the error page (finding 53)', () => {
  it('get their client chunks and a coordinator, which the error page names in its head', async () => {
    const root = mkdtempSync(join(tmpdir(), 'fudic-error-hydrates-'));
    for (const dir of ['src/routes', 'src/layouts', 'src/components']) mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, 'src/layouts/_layout.fud'), LAYOUT);
    writeFileSync(join(root, 'src/routes/index.fud'), INDEX);
    writeFileSync(join(root, 'src/routes/_error.fud'), ERROR);
    writeFileSync(join(root, 'src/components/app-toggle.fud'), TOGGLE);
    writeFileSync(join(root, 'fudic.json'), JSON.stringify({ id: 'test' }));
    writeTypecheckConfig(root);
    await build({
      root,
      logLevel: 'silent',
      resolve: { alias: { ...runtimeAlias } },
      plugins: [fudic()],
      build: { outDir: join(root, 'dist'), minify: false },
    });
    const dist = filesOf(join(root, 'dist'));
    expect(dist.some((f) => /^assets\/h\/app-toggle-[\w-]+\.js$/u.test(f))).toBe(true);
    const main = dist.find((f) => /^fudic-main-[\w-]+\.js$/u.test(f));
    expect(main).toBeDefined();
    // The edge renders the error page: its head names that coordinator.
    const edge = join(root, '.fudic', 'edge');
    const named = filesOf(edge)
      .filter((f) => f.endsWith('.js'))
      .some((f) => readFileSync(join(edge, f), 'utf8').includes(`/${main!}`));
    expect(named).toBe(true);
  }, 120_000);
});
