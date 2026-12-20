/**
 * SDD-95 criteria 8 and 9, through a real build: a snippet two pages call is one function in one
 * chunk both import, and a snippet nobody calls is not in the build, nor the component only it
 * uses.
 *
 * With a Service Worker, so the build publishes the render chunks to look at (`sw/c`): they are
 * the server code of each route, bundled.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { build } from 'vite';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fudic } from '../src/index.js';
import { runtimeAlias } from './helpers/alias.js';

const BARE_LAYOUT = '<!DOCTYPE html>\n<html>\n<head>@RenderHead()</head>\n<body>@RenderBody()</body>\n</html>\n';

const UI = [
  '<link rel="component" href="../components/ui-ghost.fud">',
  '@snippet card(title: string) { <article class="card"><h3>@title</h3><p>SHARED-MARKUP</p></article> }',
  '@snippet unused() { <ui-ghost>UNUSED-MARKUP</ui-ghost> }',
].join('\n');

const GHOST = '<ui-ghost><template shadowrootmode="open"><i>GHOST-SHADOW</i></template></ui-ghost>\n';

const route = (title: string): string =>
  `<link rel="layout" href="../layouts/_layout.fud">\n<link rel="snippet" href="../snippets/ui.fud">\n<head><title>${title}</title></head>\n<main>@render card("${title}")</main>\n`;

interface OutFile {
  readonly type: 'chunk' | 'asset';
  readonly fileName: string;
  readonly code?: string;
  readonly source?: string | Uint8Array;
}

/** Every `.js` the build published, chunks and the link pass's assets alike, with its text. */
let chunks: { readonly fileName: string; readonly code: string }[];

beforeAll(async () => {
  const root = mkdtempSync(join(tmpdir(), 'fudic-snippets-build-'));
  for (const dir of ['routes', 'layouts', 'snippets', 'components']) mkdirSync(join(root, 'src', dir), { recursive: true });
  writeFileSync(join(root, 'src', 'layouts', '_layout.fud'), BARE_LAYOUT);
  writeFileSync(join(root, 'src', 'snippets', 'ui.fud'), UI);
  writeFileSync(join(root, 'src', 'components', 'ui-ghost.fud'), GHOST);
  writeFileSync(join(root, 'src', 'routes', 'index.fud'), route('Uno'));
  writeFileSync(join(root, 'src', 'routes', 'about.fud'), route('Dos'));
  writeFileSync(join(root, 'sw.json'), JSON.stringify({ shell: [] }));
  writeFileSync(join(root, 'fudic.json'), JSON.stringify({ id: 'test' }));
  const result = (await build({
    root,
    logLevel: 'silent',
    resolve: { alias: { ...runtimeAlias } },
    plugins: [fudic()],
    build: { write: false, minify: false },
  })) as unknown as { output: OutFile[] };
  chunks = result.output
    .filter((o) => o.fileName.endsWith('.js'))
    .map((o) => ({ fileName: o.fileName, code: o.code ?? String(o.source ?? '') }));
}, 300000);

const holding = (text: string): typeof chunks => chunks.filter((c) => c.code.includes(text));

describe('a snippet two pages call (criterion 9)', () => {
  it('its markup is in one chunk of the render code, which both routes import', () => {
    const render = chunks.filter((c) => c.fileName.startsWith('sw/c/'));
    const shared = holding('SHARED-MARKUP');
    expect(shared.map((c) => c.fileName), render.map((c) => c.fileName).join(', ')).toHaveLength(1);
    const routes = render.filter((c) => /sw\/c\/(index|about)-/u.test(c.fileName));
    expect(routes).toHaveLength(2);
    const name = shared[0]!.fileName.split('/').pop()!;
    for (const r of routes) {
      expect(r.code).not.toContain('SHARED-MARKUP');
      expect(r.code).toContain(name);
    }
  });

  it('each route calls it with its own title', () => {
    for (const title of ['Uno', 'Dos']) expect(holding(`"${title}"`).length).toBeGreaterThan(0);
  });
});

describe('a snippet nobody calls (criterion 9, SDD-29 §4.5)', () => {
  it('is not in the build', () => {
    expect(holding('UNUSED-MARKUP')).toEqual([]);
  });

  it('nor is the component only it uses', () => {
    expect(holding('GHOST-SHADOW')).toEqual([]);
    expect(holding('ui-ghost')).toEqual([]);
  });
});
