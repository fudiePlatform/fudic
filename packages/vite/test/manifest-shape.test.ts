/**
 * SDD-27 §5.4 and criteria 7 and 11: what the published manifest is allowed to contain.
 *
 * The unit tests of `manifest.ts` check the assembly; this checks the ARTIFACT — a real
 * `vite build`, its `fudic-routes.json` parsed, and the two properties that are easy to
 * lose without any test going red: not one URL anywhere in it, and a size budget.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { build } from 'vite';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileManifest, type ManifestFile } from '@fudic/transport';
import { fudic } from '../src/index.js';
import { runtimeAlias } from './helpers/alias.js';
import { manifestFile, emitted } from './helpers/manifest.js';

const NAV = `<site-nav>
  <template shadowrootmode="open">
    <nav><slot></slot></nav>
  </template>
</site-nav>
`;

/** Every page links a layout (SDD-88): the smallest one, which adds nothing to the body. */
const LAYOUT = `<!DOCTYPE html>
<html>
<head>@RenderHead()</head>
<body>@RenderBody()</body>
</html>
`;

/** `up` is the climb from the route's own directory to the project root. */
const page = (title: string, up: string): string => `<link rel="layout" href="${up}layouts/_layout.fud">
<link rel="component" href="${up}components/site-nav.fud">
<head><title>${title}</title></head>
<site-nav>ok</site-nav>
`;

interface OutFile {
  readonly type: 'chunk' | 'asset';
  readonly fileName: string;
  readonly code?: string;
  readonly source?: string;
}

let output: OutFile[];

beforeAll(async () => {
  const root = mkdtempSync(join(tmpdir(), 'fudic-manifest-shape-'));
  mkdirSync(join(root, 'src', 'routes', 'blog'), { recursive: true });
  mkdirSync(join(root, 'src', 'components'), { recursive: true });
  writeFileSync(join(root, 'src', 'components', 'site-nav.fud'), NAV);
  mkdirSync(join(root, 'src', 'layouts'), { recursive: true });
  writeFileSync(join(root, 'src', 'layouts', '_layout.fud'), LAYOUT);
  writeFileSync(join(root, 'src', 'routes', 'index.fud'), page('Home', '../'));
  writeFileSync(join(root, 'src', 'routes', 'about.fud'), page('About', '../'));
  writeFileSync(join(root, 'src', 'routes', 'blog', 'index.fud'), page('Blog', '../../'));
  writeFileSync(join(root, 'sw.json'), JSON.stringify({ shell: ['/fudic-main.js'] }));
  writeFileSync(join(root, 'fudic.json'), JSON.stringify({ id: 'test' }));
  const result = (await build({
    root,
    logLevel: 'silent',
    resolve: { alias: { ...runtimeAlias } },
    plugins: [fudic()],
    build: { write: false, minify: false },
  })) as unknown as { output: OutFile[] };
  output = result.output;
}, 120000);

const file = (): ManifestFile => manifestFile(output);

describe('the published manifest', () => {
  it('criterion 7: contains no URL — not a chunk, not an endpoint, not a dep', () => {
    // A `/` may legitimately appear in `base`, in `csp` and in a route `pattern`. Nowhere
    // else, and least of all inside `deps`.
    for (const record of file().routes) {
      for (const dep of record.deps ?? []) {
        expect(dep).not.toContain('/');
        expect(dep).not.toMatch(/\.js$/u);
      }
      expect(record).not.toHaveProperty('chunk');
      expect(record).not.toHaveProperty('data');
      expect(record).not.toHaveProperty('esm');
      expect(record).not.toHaveProperty('html');
    }
  });

  it('states `base` once instead of baking it into every URL', () => {
    expect(file().base).toBe('/');
  });

  it('every derived render URL lands on a file the build wrote', () => {
    // The property the whole SDD rests on. Names in, real files out.
    const table = compileManifest(file());
    const derived = file()
      .routes.map((r) => table.urls.renderUrl(r))
      .filter((u): u is string => u !== null);
    expect(derived).toHaveLength(3);
    for (const url of derived) {
      expect(emitted(output, url)).toBe(true);
    }
  });

  it('every derived dep URL lands on a file the build wrote', () => {
    const table = compileManifest(file());
    const deps = new Set(file().routes.flatMap((r) => r.deps ?? []));
    expect(deps.size).toBeGreaterThan(0);
    for (const name of deps) {
      expect(emitted(output, table.urls.depUrl(name))).toBe(true);
    }
  });

  it('every derived hydration URL lands on a file the build wrote', () => {
    // `/h` costs the manifest zero bytes: it is the same `deps` list, another prefix.
    const table = compileManifest(file());
    const tags = new Set(file().routes.flatMap((r) => r.deps ?? []));
    for (const tag of tags) {
      expect(emitted(output, table.urls.hydrateUrl(tag))).toBe(true);
    }
  });

  it('criterion 11: three routes fit well inside the budget', () => {
    // The early hints are the one part that is URLs by necessity — a `Link` names a URL — and
    // they are the server's, not the worker's (SDD-70 §3.10): the budget is measured without them.
    const parsed = JSON.parse(String(output.find((o) => o.fileName === 'fudic-routes.json')!.source)) as {
      routes: Record<string, unknown>[];
      headers?: unknown;
    };
    for (const route of parsed.routes) delete route['hints'];
    // The app's headers (SDD-84) are the app's to size, and do not grow with the route count.
    delete parsed.headers;
    const bytes = Buffer.byteLength(JSON.stringify(parsed), 'utf8');
    // The budget is about what a ROUTE costs: names, not URLs. A hydrating component also names
    // the `trusted` chunk, the one `fudic` Trusted Types policy its runtime paints through (SDD-84).
    // The chunk the runtime shares with the components is named after ONE of the `@fudic/dom`
    // modules it holds, and the bundler picks which: since `style:` (finding 6) it is `styles`, a
    // byte longer than before, for the same file. A few bytes of room for a name nobody chooses.
    expect(bytes).toBeLessThanOrEqual(264);
  });
});
