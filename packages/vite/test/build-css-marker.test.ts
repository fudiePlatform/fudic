/**
 * SDD-89 §3.4, §3.6, §4.2 and §4.3 — the page's one stylesheet at `fudic:css`, in a real build
 * and on the dev server. Criteria 3 (the hint of the font), 5, 18, 19 and 20.
 *
 * The project: a guide in `src/guide` (tokens that name a font, and a piece), a `fonts.css`
 * that declares the font and one more nobody names, a layout sheet, a route sheet and a
 * `<style>` in the route. What is measured is the HTML, the files published with it, the
 * route's early hints and `.fudic/csp-needs.json`.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build, createServer, type Logger, type ViteDevServer } from 'vite';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fudic } from '../src/index.js';
import { runtimeAlias } from './helpers/alias.js';
import { routeHints } from '@fudic/transport';
import { manifestFile } from './helpers/manifest.js';

const FONT = 'src/brand/fonts/brand.woff2';

/** The layout with `marker` at the top of its head, and whatever else `head` adds after it. */
const LAYOUT = (marker: string, head = ''): string => `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <link rel="icon" href="../brand/favicon.svg">
    <link rel="preload" href="../brand/fonts/brand.woff2" as="font" type="font/woff2" crossorigin>
    <link rel="stylesheet" href="../brand/fonts.css">
    ${marker}
    <link rel="stylesheet" href="./layout.css">
    ${head}
    @RenderHead()
  </head>
  <body>@RenderBody()</body>
</html>
`;

const ROUTE = `<link rel="layout" href="../layouts/_layout.fud">
<head>
  <title>Inicio</title>
  <link rel="stylesheet" href="./index.css">
  <style>.route-style { color: teal; }</style>
</head>
<h1 class="layout-rule route-rule route-style">Hola</h1>
`;

const BASE: Readonly<Record<string, string>> = {
  'package.json': JSON.stringify({ name: 'css-marker', version: '1.0.0', type: 'module' }),
  'fudic.json': JSON.stringify({ kind: 'app', id: 'marker', prefix: 'app', guide: { sheet: 'src/guide/guide.css' } }),
  'sw.json': JSON.stringify({ shell: [] }),
  'src/guide/guide.css': '@import "./tokens.css";\n@import "./h1.css";\n@import "./pre.css";',
  'src/guide/tokens.css': ':root { --font: "Brand", system-ui; }',
  'src/guide/h1.css': ':where(h1) { font-family: var(--font); }',
  'src/guide/pre.css': ':where(pre) { tab-size: 2; }',
  'src/brand/favicon.svg': '<svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/></svg>',
  // Brand is named by the guide's tokens; Unused by nobody (criterion 5).
  'src/brand/fonts.css':
    '@font-face { font-family: "Brand"; src: url(./fonts/brand.woff2) format("woff2"); }\n' +
    '@font-face { font-family: "Unused"; src: url(./fonts/brand.woff2) format("woff2"); }',
  [FONT]: 'wOF2-not-really',
  'src/layouts/layout.css': '.layout-rule { margin: 0; }\n.layout-unused { margin: 1px; }',
  'src/layouts/print.css': '.layout-rule { color: black; }',
  'src/layouts/alt.css': '.layout-rule { color: gray; }',
  'src/routes/index.css': '.route-rule { padding: 0; }',
  'src/routes/index.fud': ROUTE,
};

interface OutFile {
  readonly type: 'chunk' | 'asset';
  readonly fileName: string;
  readonly code?: string;
  readonly source?: string | Uint8Array;
}

interface Built {
  readonly root: string;
  readonly output: OutFile[];
  readonly error?: string;
  readonly warnings: readonly string[];
}

function recorder(warnings: string[]): Logger {
  const noop = (): void => {};
  return {
    info: noop,
    warn: (message: string) => warnings.push(message),
    warnOnce: (message: string) => warnings.push(message),
    // An error diagnostic is logged before the build fails with a summary: keep it too.
    error: (message: string) => warnings.push(message),
    clearScreen: noop,
    hasErrorLogged: () => false,
    hasWarned: false,
  };
}

function project(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), 'fudic-css-marker-'));
  for (const [path, contents] of Object.entries({ ...BASE, ...files })) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), contents);
  }
  return root;
}

/** `write` puts the build on disk: only then does it leave `.fudic/csp-needs.json` for the editor. */
async function buildApp(files: Readonly<Record<string, string>>, write = false): Promise<Built> {
  const root = project(files);
  const warnings: string[] = [];
  try {
    const result = (await build({
      root,
      logLevel: 'warn',
      customLogger: recorder(warnings),
      resolve: { alias: { ...runtimeAlias } },
      plugins: [fudic()],
      build: { write, minify: false },
    })) as unknown as { output: OutFile[] };
    return { root, output: result.output, warnings };
  } catch (error) {
    return { root, output: [], error: error instanceof Error ? error.message : String(error), warnings };
  }
}

const text = (file: OutFile | undefined): string =>
  file?.source === undefined ? (file?.code ?? '') : typeof file.source === 'string' ? file.source : Buffer.from(file.source).toString('utf8');
const page = (built: Built): string => text(built.output.find((o) => o.fileName.endsWith('index.html')));
const published = (built: Built, url: string): string => text(built.output.find((o) => url.endsWith(o.fileName)));
const sheetsIn = (html: string): string[] => [...html.matchAll(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/gu)].map((m) => m[1]!);
const hintsOf = (built: Built): readonly string[] => {
  const manifest = manifestFile(built.output as never);
  return routeHints(manifest, manifest.routes.find((r) => r.pattern === '/')!);
};
const said = (built: Built): string => `${built.error ?? ''}\n${built.warnings.join('\n')}`;

describe('fudic:css — the page links one sheet (criterion 18)', () => {
  let built: Built;
  beforeAll(async () => {
    built = await buildApp({ 'src/layouts/_layout.fud': LAYOUT('<link rel="stylesheet" href="fudic:css">') });
  }, 300000);

  it('builds without a word about the marker', () => {
    expect(built.error).toBeUndefined();
    expect(said(built)).not.toMatch(/FUD0363|FUD1591/u);
  });

  it('one <link> where the marker was, and no other sheet of the page', () => {
    const html = page(built);
    const sheets = sheetsIn(html);
    expect(sheets).toHaveLength(1);
    expect(sheets[0]).toMatch(/^\/assets\/index-[\w-]+\.css$/u);
    expect(html).not.toContain('fudic:css');
    expect(html).not.toContain('<style');
    // In the place of the marker: after the font's preload, before what @RenderHead() writes.
    expect(html.indexOf('rel="preload"')).toBeLessThan(html.indexOf(sheets[0]!));
    expect(html.indexOf(sheets[0]!)).toBeLessThan(html.indexOf('<title>'));
  });

  it('holds the pruned guide, fonts.css, the layout sheet, the route sheet and its <style>, in cascade order', () => {
    const css = published(built, sheetsIn(page(built))[0]!);
    const order = ['--font', '@font-face', '.layout-rule', '.route-rule', '.route-style'].map((needle) => css.indexOf(needle));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // Pruned, each as before: what the page does not use is gone.
    expect(css).not.toContain('tab-size');
    expect(css).not.toContain('layout-unused');
  });

  it('criterion 5: the @font-face of fonts.css stays though fonts.css names no family; the one nobody names goes', () => {
    const css = published(built, sheetsIn(page(built))[0]!);
    expect(css).toContain('"Brand"');
    expect(css).not.toContain('"Unused"');
  });

  it('criterion 3: the font is published with a hash, and the preload and the url() point at the same file', () => {
    const html = page(built);
    const preload = /<link rel="preload" href="([^"]+)"/u.exec(html)?.[1];
    expect(preload).toMatch(/^\/assets\/brand-[\w-]+\.woff2$/u);
    expect(published(built, sheetsIn(html)[0]!)).toContain(preload!);
    expect(built.output.some((o) => preload!.endsWith(o.fileName))).toBe(true);
    // The favicon too, from the layout's own <link>.
    expect(html).toMatch(/<link rel="icon" href="\/assets\/favicon-[\w-]+\.svg">/u);
  });

  it('criteria 3 and 18: the hints are the joined sheet, then the font with its type and crossorigin, never the favicon', () => {
    const hints = hintsOf(built);
    const sheet = sheetsIn(page(built))[0]!;
    const font = /<link rel="preload" href="([^"]+)"/u.exec(page(built))![1]!;
    expect(hints[0]).toBe(`<${sheet}>; rel=preload; as=style`);
    expect(hints[1]).toBe(`<${font}>; rel=preload; as=font; type="font/woff2"; crossorigin`);
    expect(hints.join('\n')).not.toContain('favicon');
  });
});

describe('fudic:css?inline — the page carries its sheet (criterion 18)', () => {
  let built: Built;
  beforeAll(async () => {
    built = await buildApp({ 'src/layouts/_layout.fud': LAYOUT('<link rel="stylesheet" href="fudic:css?inline">') }, true);
  }, 300000);

  it('one <style> where the marker was, proved by its hash in the page’s <meta>, and no sheet linked', () => {
    expect(built.error).toBeUndefined();
    const html = page(built);
    expect(sheetsIn(html)).toEqual([]);
    const styles = [...html.matchAll(/<style([^>]*)>([\s\S]*?)<\/style>/gu)];
    expect(styles).toHaveLength(1);
    // Finished at build (SDD-92): no nonce, its hash in the policy of the page.
    expect(styles[0]![1]).not.toContain('nonce=');
    const hash = `'sha256-${createHash('sha256').update(styles[0]![2]!, 'utf8').digest('base64')}'`;
    expect(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/u.exec(html)?.[1]).toContain(hash);
    const css = html.slice(html.indexOf('<style'), html.indexOf('</style>'));
    expect(css).toContain('.layout-rule');
    expect(css).toContain('.route-style');
  });

  it('its url() are the public URLs of the assets', () => {
    const html = page(built);
    const css = html.slice(html.indexOf('<style'), html.indexOf('</style>'));
    const preload = /<link rel="preload" href="([^"]+)"/u.exec(html)![1]!;
    expect(css).toContain(`url(${preload})`);
  });

  it('no hint of a sheet, the font still', () => {
    const hints = hintsOf(built);
    expect(hints.some((h) => h.includes('as=style'))).toBe(false);
    expect(hints.some((h) => h.includes('as=font'))).toBe(true);
  });

  it('.fudic/csp-needs.json records the inline stylesheet', () => {
    const file = join(built.root, '.fudic', 'csp-needs.json');
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, 'utf8')).toContain("the page's stylesheet");
  });
});

describe('what joins and what stays apart (criterion 19)', () => {
  let built: Built;
  beforeAll(async () => {
    built = await buildApp({
      'src/layouts/_layout.fud': LAYOUT(
        '<link rel="stylesheet" href="fudic:css">',
        '<link rel="stylesheet" href="./print.css" media="print">\n' +
          '<link rel="stylesheet" href="./alt.css" title="Alt">\n' +
          '<link rel="stylesheet" href="https://cdn.example.com/x.css">',
      ),
    });
  }, 300000);

  it('a <link media="print"> joins, inside @media print', () => {
    expect(built.error).toBeUndefined();
    const css = published(built, sheetsIn(page(built)).find((h) => /\/assets\/index-/u.test(h))!);
    expect(css).toMatch(/@media print\s*\{[^}]*\.layout-rule\s*\{\s*color:\s*black/u);
  });

  it('a <link> with title and a sheet of another origin stay apart, in their place', () => {
    const html = page(built);
    const sheets = sheetsIn(html);
    const joined = sheets.findIndex((h) => /\/assets\/index-/u.test(h));
    const alt = sheets.findIndex((h) => /alt/u.test(h));
    const cdn = sheets.indexOf('https://cdn.example.com/x.css');
    expect(sheets).toHaveLength(3);
    expect(joined).toBe(0);
    expect(alt).toBeGreaterThan(joined);
    expect(cdn).toBeGreaterThan(alt);
    expect(html).toMatch(/title="Alt"/u);
  });
});

describe('without the marker, as before (criterion 18)', () => {
  it('the guide and each sheet in their own <link>', async () => {
    const built = await buildApp({ 'src/layouts/_layout.fud': LAYOUT('') });
    expect(built.error).toBeUndefined();
    const sheets = sheetsIn(page(built));
    expect(sheets.length).toBeGreaterThan(2);
    expect(hintsOf(built).filter((h) => h.includes('as=style')).length).toBe(sheets.length);
  }, 300000);
});

describe('a misplaced marker (criterion 20)', () => {
  it('two markers in the layout are FUD1591', async () => {
    const built = await buildApp({
      'src/layouts/_layout.fud': LAYOUT('<link rel="stylesheet" href="fudic:css">', '<link rel="stylesheet" href="fudic:css?inline">'),
    });
    expect(said(built)).toContain('FUD1591');
  }, 300000);

  it('a marker in a route is FUD1591', async () => {
    const built = await buildApp({
      'src/layouts/_layout.fud': LAYOUT(''),
      'src/routes/index.fud': ROUTE.replace('<title>Inicio</title>', '<title>Inicio</title><link rel="stylesheet" href="fudic:css">'),
    });
    expect(said(built)).toContain('FUD1591');
  }, 300000);

  it('fudic:cssx is a link to a file that is not there: FUD0363', async () => {
    const built = await buildApp({ 'src/layouts/_layout.fud': LAYOUT('<link rel="stylesheet" href="fudic:cssx">') });
    expect(said(built)).toContain('FUD0363');
    expect(said(built)).not.toContain('FUD1591');
  }, 300000);

  it('and so is fudic:runtimeish in a <script src>', async () => {
    const built = await buildApp({ 'src/layouts/_layout.fud': LAYOUT('<script type="module" src="fudic:runtimeish"></script>') });
    expect(said(built)).toContain('FUD0363');
  }, 300000);
});

describe('fudic:css on the dev server, which prunes too (§4.3)', () => {
  let server: ViteDevServer;
  let origin: string;
  let root: string;

  async function start(marker: string): Promise<void> {
    root = project({ 'src/layouts/_layout.fud': LAYOUT(marker) });
    server = await createServer({
      root,
      logLevel: 'silent',
      resolve: { alias: { ...runtimeAlias } },
      plugins: [fudic({ liveCheck: false })],
      server: { port: 0 },
    });
    await server.listen();
    origin = `http://localhost:${(server.httpServer!.address() as { port: number }).port}`;
  }

  const html = async (): Promise<string> => (await fetch(`${origin}/`, { headers: { accept: 'text/html' } })).text();

  afterAll(async () => {
    await server?.close();
  });

  it('fudic:css: the same one joined sheet as the build, in the place of the marker', async () => {
    await start('<link rel="stylesheet" href="fudic:css">');
    const body = await html();
    expect(body).not.toContain('fudic:css');
    const sheets = sheetsIn(body);
    expect(sheets).toHaveLength(1);
    expect(body.indexOf('rel="preload"')).toBeLessThan(body.indexOf(sheets[0]!));
    expect(body.indexOf(sheets[0]!)).toBeLessThan(body.indexOf('<title>'));
    const css = await (await fetch(`${origin}${sheets[0]!}`)).text();
    const order = ['--font', '@font-face', '.layout-rule', '.route-rule', '.route-style'].map((needle) => css.indexOf(needle));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    await server.close();
  }, 120000);

  it('fudic:css?inline: one <style>, and no sheet linked', async () => {
    await start('<link rel="stylesheet" href="fudic:css?inline">');
    const body = await html();
    expect(body).not.toContain('fudic:css');
    expect(sheetsIn(body)).toEqual([]);
    const css = body.slice(body.indexOf('<style'), body.indexOf('</style>'));
    expect(css).toContain('.layout-rule');
    expect(css).toContain('.route-style');
  }, 120000);
});
