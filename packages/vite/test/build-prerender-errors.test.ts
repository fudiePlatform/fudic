/**
 * What the prerender does with a route it cannot render.
 *
 * Two cases and they are NOT the same, which is the correction SDD-39 §4.11 brings. A
 * `paths()` entry that does not cover every param is one URL of a route that still has
 * others: it is skipped with FUD0362 and the build completes. A page that THROWS is a page
 * that does not exist, and shipping the site without it — with CI in green — is publishing
 * a hole. That is `FUD0620`, and it breaks the build (§6.17).
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { build, type Rollup } from 'vite';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fudic } from '../src/index.js';
import { httpAlias, writeHttpTypecheckConfig } from './helpers/http-project.js';


interface OutFile {
  readonly type: 'chunk' | 'asset';
  readonly fileName: string;
}

/** `files` by their path inside `src/`; unminified unless `minify` says otherwise. */
async function buildRoutes(files: Record<string, string>, minify = false): Promise<{ output: OutFile[]; warnings: string[] }> {
  const root = mkdtempSync(join(tmpdir(), 'fudic-prerr-'));
  writeHttpTypecheckConfig(root);
  for (const [rel, content] of Object.entries({ 'layouts/_layout.fud': BARE_LAYOUT, ...files })) {
    const abs = join(root, 'src', rel);
    mkdirSync(join(abs, '..'), { recursive: true });
    writeFileSync(abs, content);
  }
  const warnings: string[] = [];
  const result = (await build({
    root,
    logLevel: 'silent',
    resolve: { alias: httpAlias },
    plugins: [fudic()],
    build: {
      write: false,
      minify,
      rollupOptions: { onwarn: (w: Rollup.RollupLog) => warnings.push(w.message) },
    },
  })) as unknown as { output: OutFile[] };
  return { output: result.output, warnings };
}

/** The layout every page links (SDD-88): the smallest one, so the body is the page's markup. */
const BARE_LAYOUT = '<!DOCTYPE html>\n<html>\n<head>@RenderHead()</head>\n<body>@RenderBody()</body>\n</html>\n';

describe('what the prerender does with a route it cannot render', () => {
  describe('a paths() entry missing a param (FUD0362)', () => {
    let output: OutFile[];
    let warnings: string[];
    beforeAll(async () => {
      const page = `<link rel="layout" href="../../layouts/_layout.fud">
<link rel="server" href="./[id].fudapi">
<h1>C @data.id</h1>
`;
      const api = 'load\n  id  str\n\npaths\n';
      // The entry that misses `id` is cast past the contract's `string`: what FUD0362 guards
      // is the run-time value, whatever the handler's types claimed.
      const server = `import { load, paths } from 'fudic:routes/customer/[id]';

load.handle((ctx) => ({ id: ctx.params.id }));
paths.handle(() => ['1', { wrong: 'x' } as unknown as string]);
`;
      ({ output, warnings } = await buildRoutes({
        'routes/customer/[id].fud': page,
        'routes/customer/[id].fudapi': api,
        'server/customer.ts': server,
      }));
    }, 120000);

    it('prerenders the covered id and warns FUD0362 for the incomplete one', () => {
      expect(output.some((o) => o.fileName === 'customer/1/index.html')).toBe(true);
      expect(warnings.some((w) => w.includes('FUD0362'))).toBe(true);
      // The incomplete entry produced no file.
      expect(output.filter((o) => o.fileName.endsWith('index.html'))).toHaveLength(1);
    });
  });

  describe('a page that throws while rendering (FUD0620, §6.17)', () => {
    it('fails the build instead of shipping a site with one page missing', async () => {
      // Well typed and portable, and broken at run time: the first of an empty list is
      // undefined, and reading a field of it throws a TypeError while prerendering. A name that
      // does not exist would no longer get this far: since SDD-35 the typecheck stops the build
      // on it first (TS2304).
      const page = `<link rel="layout" href="../layouts/_layout.fud">
@code {
  type Item = { n: number };
  const lista: readonly Item[] = [];
}
<head><title>Boom</title></head>
<h1>@(lista[0].n)</h1>
`;
      await expect(buildRoutes({ 'routes/boom.fud': page })).rejects.toThrow(/FUD0620/u);
    }, 120000);

    it('with nothing that names a line — a load that throws a string — it says no place', async () => {
      const server = "import { load, paths } from 'fudic:routes/odd/[id]';\n\nload.handle(() => { throw 'odd-throw'; });\npaths.handle(() => ['1']);\n";
      const failure = await buildRoutes({
        'routes/odd/[id].fud': '<link rel="layout" href="../../layouts/_layout.fud">\n<link rel="server" href="./[id].fudapi">\n<h1>@data.n</h1>\n',
        'routes/odd/[id].fudapi': 'load\n  n  str\n\npaths\n',
        'server/odd.ts': server,
      }).then(
        () => '',
        (error: unknown) => (error instanceof Error ? error.message : String(error)),
      );
      expect(failure).toMatch(/FUD0620/u);
      expect(failure).not.toContain('(at ');
    }, 120000);
  });

  describe('a load that throws, with the edge minified (SDD-95)', () => {
    it('names the file and the line the author wrote, not the minified chunk', async () => {
      // The edge goes out minified, like every nested build; the source maps are what keep an
      // error of the prerender pointing at the author's code.
      const server = [
        "import { load, paths } from 'fudic:routes/boom/[id]';",
        '',
        'function explode(): never {',
        "  throw new Error('boom-in-load');",
        '}',
        '',
        'load.handle(() => explode());',
        "paths.handle(() => ['1']);",
        '',
      ].join('\n');
      const failure = await buildRoutes(
        {
          'routes/boom/[id].fud': '<link rel="layout" href="../../layouts/_layout.fud">\n<link rel="server" href="./[id].fudapi">\n<h1>@data.n</h1>\n',
          'routes/boom/[id].fudapi': 'load\n  n  str\n\npaths\n',
          'server/boom.ts': server,
        },
        true,
      ).then(
        () => '',
        (error: unknown) => (error instanceof Error ? error.message : String(error)),
      );
      expect(failure).toMatch(/FUD0620/u);
      expect(failure).toContain('boom-in-load');
      // The `throw` is on line 4 of `server/boom.ts`.
      expect(failure).toMatch(/server[\\/]boom\.ts:4\b/u);
    }, 120000);
  });
});
