/**
 * SDD-19 §6.13: a literal `src` to a file that does not exist raises FUD0363 as a warning
 * and is left as a literal — the build completes (does not abort). A sibling asset that
 * does exist is still linked, proving only the missing one is skipped.
 *
 * Since BUG-40 a linked asset is named and published by the HOST and not by the bundler —
 * three passes over one `.fud` cannot be allowed to answer differently — so
 * `build.assetsInlineLimit` no longer reaches it, and there is no inlining at all: what a
 * document links is a file, at any size.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { build, type Rollup } from 'vite';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fudic } from '../src/index.js';
import { runtimeAlias } from './helpers/alias.js';
import { allCode } from './helpers/output.js';


/** The layout every page links (SDD-88): the smallest one, so the body is the page's markup. */
const BARE_LAYOUT = '<!DOCTYPE html>\n<html>\n<head>@RenderHead()</head>\n<body>@RenderBody()</body>\n</html>\n';

const PAGE = `<link rel="layout" href="../layouts/_layout.fud">
<head><title>Home</title></head>
<img src="./missing.png">
<img src="./present.png">
`;

interface OutFile {
  readonly type: 'chunk' | 'asset';
  readonly fileName: string;
  readonly code?: string;
}

let output: OutFile[];
const warnings: string[] = [];

beforeAll(async () => {
  const root = mkdtempSync(join(tmpdir(), 'fudic-missing-'));
  mkdirSync(join(root, 'src', 'routes'), { recursive: true });
  mkdirSync(join(root, 'src', 'layouts'), { recursive: true });
  writeFileSync(join(root, 'src', 'layouts', '_layout.fud'), BARE_LAYOUT);
  writeFileSync(join(root, 'src', 'routes', 'index.fud'), PAGE);
  writeFileSync(join(root, 'src', 'routes', 'present.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 9]));
  // A Service Worker, so the build publishes a render chunk to assert on: since SDD-27
  // §5.1 the `page` chunks are pruned, and `sw/c` is the render code that ships.
  writeFileSync(join(root, 'sw.json'), JSON.stringify({ shell: ['/fudic-main.js'] }));
  writeFileSync(join(root, 'fudic.json'), JSON.stringify({ id: 'test' }));
  const result = (await build({
    root,
    logLevel: 'silent',
    resolve: { alias: { ...runtimeAlias } },
    plugins: [fudic()],
    build: {
      write: false,
      minify: false,
      rollupOptions: { onwarn: (w: Rollup.RollupLog) => warnings.push(w.message) },
    },
  })) as unknown as { output: OutFile[] };
  output = result.output;
}, 120000);

describe('vite build — missing asset (FUD0363)', () => {
  it('completes the build (does not abort) and warns FUD0363 for the missing asset', () => {
    expect(output.length).toBeGreaterThan(0); // the build produced output → it did not abort
    expect(warnings.some((w) => w.includes('FUD0363') && w.includes('missing.png'))).toBe(true);
  });

  it('leaves the missing URL as a literal but links the existing asset', () => {
    const code = allCode(output);
    // Kept as a literal (not an import → no abort): in a static piece of the server module,
    // where its quotes are escaped (SDD-95 §4.1), or as a string of its own.
    expect(code).toMatch(/src=\\"\.\/missing\.png\\"|"\.\/missing\.png"/u);
    // The sibling is gone from the output as the author wrote it, which is what "linked"
    // means: only the missing one was skipped.
    expect(code).not.toContain('./present.png');
    const present = output.find((o) => /^assets\/present-[\w-]{8}\.png$/u.test(o.fileName));
    expect(present).toBeDefined();
  });
});
