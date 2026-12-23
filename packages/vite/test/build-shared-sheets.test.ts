/**
 * SDD-95 criteria 14 and 15, through a real build: nothing the same in every page lives in each
 * one. The style polyfill is not in any route's render code (it is `@fudic/ssr`'s, one copy), and
 * two pages whose pruned sheet comes out the same import one `fudic:sheet/<hash>` module, whose
 * text is once in the build.
 *
 * With a Service Worker, so the build publishes the render chunks to look at (`sw/c`).
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { build } from 'vite';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fudic } from '../src/index.js';
import { runtimeAlias } from './helpers/alias.js';

/** The layout embeds a relative sheet, pruned against each page (SDD-49) and written inline. */
const LAYOUT =
  '<!DOCTYPE html>\n<html>\n<head><link rel="stylesheet" href="./site.css?inline">@RenderHead()</head>\n<body>@RenderBody()</body>\n</html>\n';
const SHEET = '.shared-rule { color: rebeccapurple; }\n.only-uno { color: teal; }\n';

/** A component with a sheet of its own, so every page adopts one and writes the polyfill. */
const CARD = '<head><style>:host { display: block; }</style></head>\n<app-card><template shadowrootmode="open"><slot></slot></template></app-card>\n';

const route = (title: string): string =>
  `<link rel="layout" href="../layouts/_layout.fud">\n<link rel="component" href="../components/app-card.fud">\n` +
  `<head><title>${title}</title></head>\n<app-card class="shared-rule">${title}</app-card>\n`;

let chunks: { readonly fileName: string; readonly code: string }[];

beforeAll(async () => {
  const root = mkdtempSync(join(tmpdir(), 'fudic-shared-sheets-'));
  for (const dir of ['routes', 'layouts', 'components']) mkdirSync(join(root, 'src', dir), { recursive: true });
  writeFileSync(join(root, 'src', 'layouts', '_layout.fud'), LAYOUT);
  writeFileSync(join(root, 'src', 'layouts', 'site.css'), SHEET);
  writeFileSync(join(root, 'src', 'components', 'app-card.fud'), CARD);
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
  })) as unknown as { output: { fileName: string; code?: string; source?: string | Uint8Array }[] };
  chunks = result.output
    .filter((o) => o.fileName.endsWith('.js'))
    .map((o) => ({ fileName: o.fileName, code: o.code ?? String(o.source ?? '') }));
}, 300000);

const holding = (text: string): string[] => chunks.filter((c) => c.code.includes(text)).map((c) => c.fileName);
const routes = (): typeof chunks => chunks.filter((c) => /^sw\/c\/(index|about)-/u.test(c.fileName));

describe('the style polyfill (criterion 14)', () => {
  it('is in no route’s render code: each one imports it from the renderer', () => {
    expect(routes()).toHaveLength(2);
    for (const r of routes()) {
      expect(r.code).not.toContain('MutationObserver');
      expect(r.code).toContain('STYLE_POLYFILL');
    }
  });
});

describe('a pruned sheet two pages share (criterion 15)', () => {
  it('is once in the build, in a chunk both routes import', () => {
    const at = holding('rebeccapurple');
    expect(at, chunks.map((c) => c.fileName).join(', ')).toHaveLength(1);
    const name = at[0]!.split('/').pop()!;
    for (const r of routes()) {
      expect(r.code).not.toContain('rebeccapurple');
      expect(r.code).toContain(name);
    }
  });

  it('and what no page uses was pruned away', () => {
    expect(holding('only-uno')).toEqual([]);
  });
});
