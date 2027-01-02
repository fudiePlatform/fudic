/**
 * CLI-43 — `/_guide`: the project's style guide as a page, served by `fudic dev` and never built.
 *
 * The pure half (the brand a layout links, the tokens a page receives, contrast, fluid sizes and
 * the page's source) is tested on strings; the other half on a real dev server and a real build
 * of a project that depends on `@fudic/guide`, has a brand and has extracted a piece.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { build, createServer, type ViteDevServer } from 'vite';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type AddressInfo } from 'node:net';
import { fudic } from '../src/index.js';
import {
  brandOf,
  contrast,
  GUIDE_DIR,
  GUIDE_PATTERN,
  guideFacts,
  guidePageSources,
  headLinks,
  modes,
  rootTokens,
  sizeAt,
  withGuidePage,
  writeGuidePage,
  appRoutes,
  type GuideFacts,
} from '../src/guide-page.js';
import type { DiscoverResult } from '../src/discover.js';
import { runtimeAlias } from './helpers/alias.js';

const GUIDE_PACKAGE = fileURLToPath(new URL('../../guide/', import.meta.url));

const LAYOUT = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    @* The brand. *@
    <link rel="icon" href="../brand/favicon.svg">
    <link rel="preload" href="../brand/fonts/brand.woff2" as="font" type="font/woff2" crossorigin>
    <link rel="stylesheet" href="../brand/tokens.css">
    <link rel="stylesheet" href="../styles/site.css">
    <link rel="stylesheet" href="fudic:css?inline">
    @RenderHead()
  </head>
  <body><main>@RenderBody()</main></body>
</html>
`;

/** A project with a brand, a guide piece of its own, and one page. */
function project(extra: Readonly<Record<string, string>> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'fudic-guide-page-'));
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'shop', private: true, type: 'module', dependencies: { '@fudic/guide': '*' } }),
    'fudic.json': JSON.stringify({ id: 'shop', guide: { pieces: 'src/guide' } }),
    'src/routes/index.fud': '<link rel="layout" href="../layouts/_layout.fud">\n<head><title>Home</title></head>\n<h1>Home</h1>\n',
    'src/layouts/_layout.fud': LAYOUT,
    'src/brand/favicon.svg': '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>',
    'src/brand/fonts/brand.woff2': 'wOF2-not-really',
    'src/brand/tokens.css': ':root {\n  --guide-accent: light-dark(#1d5fd1, #8ab4ff);\n}\n',
    'src/styles/site.css': 'header { margin: 0; }\n',
    'src/guide/button.css': ':where(button) { padding: 0; }\n',
    ...extra,
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  mkdirSync(join(root, 'node_modules', '@fudic'), { recursive: true });
  symlinkSync(GUIDE_PACKAGE, join(root, 'node_modules', '@fudic', 'guide'), 'junction');
  return root;
}

describe('the brand a layout links', () => {
  it('reads the links of the head, without its comments, with @@ read as @', () => {
    const links = headLinks('<head>@* <link rel="x" href="gone"> *@<link rel="icon" href="@@acme/brand/favicon.svg" crossorigin></head><link rel="late">');
    expect(links).toHaveLength(1);
    expect(links[0]!.get('href')).toBe('@acme/brand/favicon.svg');
    expect(links[0]!.get('crossorigin')).toBe('');
    expect(headLinks('<p>no head</p>')).toEqual([]);
  });

  it('keeps the favicon, the font it preloads and the sheets beside it, rebased to the page', () => {
    const root = project();
    const layoutPath = join(root, 'src', 'layouts', '_layout.fud');
    const brand = brandOf(layoutPath, LAYOUT, join(root, GUIDE_DIR));
    expect(brand.links).toEqual([
      '<link rel="icon" href="../../src/brand/favicon.svg">',
      '<link rel="preload" href="../../src/brand/fonts/brand.woff2" as="font" type="font/woff2" crossorigin>',
      '<link rel="stylesheet" href="../../src/brand/tokens.css">',
    ]);
    expect(brand.icon).toBe('../../src/brand/favicon.svg');
    // The layout's own sheet is not the brand's: it is beside no favicon.
    expect(brand.sheets).toEqual([join(root, 'src', 'brand', 'tokens.css')]);
    expect(brand.files).toHaveLength(3);
  });

  it('writes a package href as it is, and a preload with no type as a woff2', () => {
    const io = {
      exists: () => true,
      read: () => '',
      join: (_from: string, href: string) => `/abs/${href}`,
      dirname: (path: string) => path.slice(0, path.lastIndexOf('/')),
      resolvePackage: (specifier: string) => ({ ok: true as const, path: `/pkg/${specifier}` }),
    };
    const source = '<head><link rel="icon" href="@@acme/brand/favicon.svg"><link rel="preload" as="font" href="@@acme/brand/f.woff2"><link rel="stylesheet" href="@@acme/brand/tokens.css"><link rel="stylesheet"></head>';
    const brand = brandOf('/app/layout.fud', source, '/app/.fudic/guide', io);
    expect(brand.links).toEqual([
      '<link rel="icon" href="@@acme/brand/favicon.svg">',
      '<link rel="preload" href="@@acme/brand/f.woff2" as="font" type="font/woff2" crossorigin>',
      '<link rel="stylesheet" href="@@acme/brand/tokens.css">',
    ]);
  });

  it('is none without a favicon, or with one that cannot be resolved', () => {
    expect(brandOf('/a/l.fud', '<head><link rel="stylesheet" href="./x.css"></head>', '/a/g').links).toEqual([]);
    const unresolved = {
      exists: () => false,
      read: () => '',
      join: (_from: string, href: string) => href,
      dirname: (path: string) => path,
      resolvePackage: () => ({ ok: false as const, reason: 'not-installed' as const }),
    };
    expect(brandOf('/a/l.fud', '<head><link rel="icon" href="@@gone/favicon.svg"></head>', '/a/g', unresolved)).toEqual({ links: [], sheets: [], files: [] });
    expect(brandOf('/a/l.fud', '<head><link rel="icon" href="https://cdn.example/favicon.svg"></head>', '/a/g').links).toEqual([]);
  });

  it('leaves out a link that resolves nowhere', () => {
    // And one beside the favicon that is no icon, font or sheet: a link with no rel says nothing.
    const source = '<head><link href="./manifest.json"><link rel="icon" href="./favicon.svg"><link rel="stylesheet" href="https://cdn.example/x.css"></head>';
    expect(brandOf('/a/l.fud', source, '/a/g').links).toEqual(['<link rel="icon" href="../favicon.svg">']);
  });
});

describe('the tokens a page receives', () => {
  it('reads the top-level :root rules, later over earlier, and leaves at-rules out', () => {
    const css = `/* --guide-gone: 1; */
:root { --guide-a: 1; --guide-b: light-dark(#fff, #000) }
@media (prefers-reduced-motion: reduce) { :root { --guide-a: 0; } }
@supports (x: y) { .x { color: red; } }
.other { --guide-c: 3; }
:root { --guide-a: 2; color: red; }`;
    expect([...rootTokens(css)]).toEqual([
      ['--guide-a', '2'],
      ['--guide-b', 'light-dark(#fff, #000)'],
    ]);
  });

  it('splits light-dark() into its two modes, and a plain value into the same for both', () => {
    expect(modes('light-dark(#141413, #eeece4)')).toEqual({ light: '#141413', dark: '#eeece4' });
    expect(modes('#fff')).toEqual({ light: '#fff', dark: '#fff' });
    expect(modes('light-dark(rgb(1, 2, 3), oklch(0.8 0.1 40))')).toEqual({ light: 'rgb(1, 2, 3)', dark: 'oklch(0.8 0.1 40)' });
    expect(modes('light-dark(#fff)')).toEqual({ light: 'light-dark(#fff)', dark: 'light-dark(#fff)' });
  });

  it('measures contrast as WCAG does, on hex colours only', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#fff', '#ffffff')).toBe(1);
    expect(contrast('oklch(0.5 0.1 30)', '#fff')).toBeUndefined();
  });

  it('gives a size at a width: a rem, a clamp of rem and vw, or nothing', () => {
    expect(sizeAt('1rem', 360)).toBe(16);
    const fluid = 'clamp(2rem, 1.79rem + 0.95vw, 2.5rem)';
    expect(sizeAt(fluid, 360)).toBeCloseTo(32, 0);
    expect(sizeAt(fluid, 1200)).toBeCloseTo(40, 0);
    expect(sizeAt(fluid, 2000)).toBe(40);
    expect(sizeAt('2em', 360)).toBeUndefined();
  });
});

describe('the page', () => {
  const facts = (over: Partial<GuideFacts> = {}): GuideFacts => ({
    project: 'shop@1',
    brand: { links: [], sheets: [], files: [] },
    tokens: new Map([
      ['--guide-ink', 'light-dark(#141413, #eeece4)'],
      ['--guide-surface', 'light-dark(#faf9f5, #181715)'],
      ['--guide-accent', 'light-dark(#f0eee6, oklch(0.8 0.1 40))'],
      ['--guide-text-base', '1rem'],
      ['--guide-text-xl', 'min(2rem, 5vw)'],
      ['--guide-font-sans', 'Arial'],
      ['--guide-weight-bold', '600'],
      ['--guide-space-1', '0.25rem'],
      ['--guide-radius-sm', '0.25rem'],
      ['--guide-shadow-sm', '0 1px 2px #0002'],
    ]),
    tokenFrom: new Map([['--guide-ink', 'src/brand/tokens.css']]),
    pieces: [
      { name: 'p', from: '@fudic/guide', extracted: false },
      { name: 'h2', from: '@fudic/guide', extracted: false },
      { name: 'a', from: '@fudic/guide', extracted: false },
      { name: 'tokens', from: 'src/guide/tokens.css', extracted: true },
      { name: 'dialog', from: '@fudic/guide', extracted: false },
    ],
    brandFiles: [],
    ...over,
  });

  it('measures each pair the guide promises, in both modes, and says when it fails or cannot', () => {
    const { page } = guidePageSources(facts());
    expect(page).toContain('<code>ink</code> on <code>surface</code></td><td>4.5:1</td><td class="g-pass">');
    // accent on surface: too light in light mode, and not a hex in dark mode.
    expect(page).toMatch(/<code>accent<\/code> on <code>surface<\/code><\/td><td>4\.5:1<\/td><td class="g-fail">[\d.]+:1 fails<\/td><td class="g-meta">not measured<\/td>/u);
    // A pair whose tokens the project does not have is not listed.
    expect(page).not.toContain('<code>muted</code>');
  });

  it('writes every token with the file it comes from, and every piece with its origin', () => {
    const { page } = guidePageSources(facts());
    expect(page).toContain('<code>--guide-ink</code><span class="g-meta">#141413 · #eeece4</span><span class="g-meta">src/brand/tokens.css</span>');
    expect(page).toContain('<span class="g-meta">16px · 16px · 16px</span>');
    // A size this cannot compute is shown as written.
    expect(page).toContain('<span class="g-meta">min(2rem, 5vw)</span>');
    expect(page).toContain('<span class="g-own">src/guide/tokens.css</span>');
    expect(page).toContain('<h2 class="g-heading">Heading 2</h2>');
    expect(page).toContain('Shown in <code>p</code>.');
    expect(page).toContain('This whole page.');
    expect(page).toContain('Not shown: it needs a file or a script.');
    // `@` is text in a `.fud`: doubled.
    expect(page).toContain('shop@@1');
    expect(page).toContain('The layout links no favicon.');
  });

  it('shows the favicon at four sizes and lists the brand, when the layout links one', () => {
    const brand = { links: ['<link rel="icon" href="./f.svg">'], icon: './f.svg', sheets: [], files: [] };
    const { page, layout } = guidePageSources(facts({ brand, brandFiles: ['src/brand/f.svg'] }));
    expect(page).toContain('<img src="./f.svg" width="180" height="180" alt="">');
    expect(page).toContain('<li><code>src/brand/f.svg</code></li>');
    expect(layout).toContain('    <link rel="icon" href="./f.svg">\n    <link rel="stylesheet" href="fudic:css?inline">');
  });
});

describe('the icons', () => {
  it('draws each by its name, with the file it comes from, and links the section', () => {
    const root = project();
    mkdirSync(join(root, 'src', 'guide', 'icons'));
    writeFileSync(join(root, 'src', 'guide', 'icons', 'logo.svg'), '<svg viewBox="0 0 1 1"/>');
    const facts = guideFacts(root, undefined, join(root, GUIDE_DIR));
    expect(facts.icons).toContainEqual({ name: 'close', from: '@fudic/guide/icons/close.svg', own: false });
    expect(facts.icons).toContainEqual({ name: 'logo', from: 'src/guide/icons/logo.svg', own: true });
    const { page } = guidePageSources(facts);
    expect(page).toContain('<a href="#icons">Icons</a>');
    expect(page).toContain('style="mask-image: var(--guide-icon-logo)"></span><code>logo</code><span class="g-own">src/guide/icons/logo.svg</span>');
    expect(page).toContain('<code>close</code><span class="g-meta">@@fudic/guide/icons/close.svg</span>');
  });

  it('has no section with none', () => {
    const root = mkdtempSync(join(tmpdir(), 'fudic-guide-noicons-'));
    const { page } = guidePageSources(guideFacts(root, undefined, join(root, GUIDE_DIR)));
    expect(page).not.toContain('id="icons"');
  });
});

describe('the facts of a project', () => {
  it('with no guide, no pieces and no tokens; with no name, its folder', () => {
    const root = mkdtempSync(join(tmpdir(), 'fudic-guide-none-'));
    writeFileSync(join(root, 'package.json'), '{}');
    const facts = guideFacts(root, undefined, join(root, GUIDE_DIR));
    expect(facts.pieces).toEqual([]);
    expect(facts.tokens.size).toBe(0);
    expect(facts.project).toBe(root.split(/[\\/]/u).at(-1));
    const bare = mkdtempSync(join(tmpdir(), 'fudic-guide-bare-'));
    expect(guideFacts(bare, undefined, join(bare, GUIDE_DIR)).project).toBe(bare.split(/[\\/]/u).at(-1));
  });

  it('the extracted tokens and a new piece of the project, from where they are', () => {
    const root = project();
    writeFileSync(join(root, 'src', 'guide', 'tokens.css'), ':root { --guide-ink: #000; }');
    writeFileSync(join(root, 'src', 'guide', 'tag.css'), ':where(.tag) { margin: 0; }');
    const facts = guideFacts(root, undefined, join(root, GUIDE_DIR));
    expect(facts.tokens.get('--guide-ink')).toBe('#000');
    expect(facts.tokenFrom.get('--guide-ink')).toBe('src/guide/tokens.css');
    expect(facts.pieces).toContainEqual({ name: 'tag', from: 'src/guide/tag.css', extracted: true });
  });

  it('a brand sheet that is gone gives no tokens', () => {
    const root = project();
    const facts = guideFacts(root, { path: join(root, 'src', 'layouts', '_layout.fud'), source: LAYOUT.replace('tokens.css', 'gone.css') }, join(root, GUIDE_DIR));
    expect(facts.tokenFrom.get('--guide-accent')).toBe('@fudic/guide/tokens.css');
  });

  it('a guide with no tokens.css gives no tokens, and still lists its pieces', () => {
    const root = mkdtempSync(join(tmpdir(), 'fudic-guide-own-'));
    const files: Record<string, string> = {
      'package.json': JSON.stringify({ name: 'shop', dependencies: { '@acme/guide': '*' } }),
      'node_modules/@acme/guide/package.json': JSON.stringify({ name: '@acme/guide', exports: { './*.css': './*.css', './fudic.json': './fudic.json' } }),
      'node_modules/@acme/guide/fudic.json': JSON.stringify({ kind: 'lib', guide: { sheet: 'guide.css' } }),
      'node_modules/@acme/guide/guide.css': '@import "./button.css";',
      'node_modules/@acme/guide/button.css': ':where(button) { padding: 0; }',
    };
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    const facts = guideFacts(root, undefined, join(root, GUIDE_DIR));
    expect(facts.tokens.size).toBe(0);
    expect(facts.pieces.map((p) => p.name)).toEqual(['button', 'guide']);
  });

  it('writes the page only when it changes', () => {
    const root = project();
    const path = writeGuidePage(root, undefined);
    const first = statSync(path).mtimeMs;
    writeFileSync(path, 'edited by hand');
    writeGuidePage(root, undefined);
    expect(readFileSync(path, 'utf8')).not.toBe('edited by hand');
    const again = statSync(path).mtimeMs;
    writeGuidePage(root, undefined);
    expect(statSync(path).mtimeMs).toBe(again);
    expect(again).toBeGreaterThanOrEqual(first);
  });

  it('adds /_guide once, even when the routes it is given already have it', () => {
    const root = project();
    const none: DiscoverResult = { routes: [], diagnostics: [], parse: [], errorPages: [] };
    const once = withGuidePage(none, root);
    expect(once.routes.map((r) => r.route.pattern)).toEqual([GUIDE_PATTERN]);
    expect(withGuidePage(once, root).routes).toHaveLength(1);
    // The app's routes are its own: the manifest and the link pass never see the guide.
    expect(appRoutes(once.routes)).toEqual([]);
    // A route whose layout is gone gives no brand.
    const lost = { ...once.routes[0]!, route: { file: 'x.fud', pattern: '/x', params: [] }, analysis: { ...once.routes[0]!.analysis, layoutHref: './gone.fud' } };
    const page = readFileSync(withGuidePage({ ...none, routes: [lost] }, root).routes.at(-1)!.absPath, 'utf8');
    expect(page).toContain('The layout links no favicon.');
    // With several routes, the root's layout is the one that gives the brand.
    const home = { ...lost, route: { file: 'index.fud', pattern: '/', params: [] }, absPath: join(root, 'src', 'routes', 'index.fud'), analysis: { ...lost.analysis, layoutHref: '../layouts/_layout.fud' } };
    const branded = readFileSync(withGuidePage({ ...none, routes: [lost, home, lost] }, root).routes.at(-1)!.absPath, 'utf8');
    expect(branded).toContain('<img src="../../src/brand/favicon.svg"');
  });
});

describe('fudic dev serves /_guide, and a build never has it', () => {
  let server: ViteDevServer;
  let origin: string;
  let root: string;

  beforeAll(async () => {
    root = project();
    server = await createServer({
      root,
      logLevel: 'silent',
      resolve: { alias: { ...runtimeAlias } },
      plugins: [fudic({ liveCheck: false })],
      server: { port: 0 },
    });
    await server.listen();
    origin = `http://localhost:${(server.httpServer!.address() as AddressInfo).port}`;
  }, 120000);

  afterAll(async () => {
    await server.close();
  });

  it('with the guide, the brand over it, and the piece the project extracted', async () => {
    const res = await fetch(`${origin}${GUIDE_PATTERN}`, { headers: { accept: 'text/html' } });
    expect(res.status).toBe(200);
    const page = await res.text();
    expect(page).toContain('<title>Style guide · shop</title>');
    expect(page).toContain('<meta name="robots" content="noindex">');
    // The brand's accent, from the brand's file, measured.
    expect(page).toContain('#1d5fd1 · #8ab4ff</span><span class="g-meta">src/brand/tokens.css</span>');
    expect(page).toMatch(/<code>accent<\/code> on <code>surface<\/code><\/td><td>4\.5:1<\/td><td class="g-pass">/u);
    expect(page).toContain('<span class="g-own">src/guide/button.css</span>');
    expect(existsSync(join(root, GUIDE_DIR, '_guide.fud'))).toBe(true);
  });

  it('and the project\'s own pages are still there', async () => {
    const res = await fetch(`${origin}/`, { headers: { accept: 'text/html' } });
    expect(await res.text()).toContain('<h1>Home</h1>');
  });

  it('a build of the same project publishes no /_guide', async () => {
    const result = (await build({
      root,
      logLevel: 'silent',
      configFile: false,
      resolve: { alias: { ...runtimeAlias } },
      plugins: [fudic({ liveCheck: false })],
      build: { write: false, minify: false },
    })) as unknown as { output: { fileName: string; source?: unknown; code?: unknown }[] };
    const names = result.output.map((file) => file.fileName);
    expect(names).toContain('index.html');
    expect(names.some((name) => name.includes('_guide'))).toBe(false);
    const routes = String(result.output.find((file) => file.fileName === 'fudic-routes.json')?.source ?? '');
    expect(routes).not.toContain(GUIDE_PATTERN);
  }, 120000);
});

describe('in an app with two languages', () => {
  let server: ViteDevServer;

  afterAll(async () => {
    await server.close();
  });

  it('a component whose words go in t() is shown', async () => {
    const root = project({
      'fudic.json': JSON.stringify({ id: 'shop', locales: ['en', 'es'], sourceLocale: 'en' }),
      'src/components/x-save.fud': '<x-save><template shadowrootmode="open"><button aria-label=@t("Save it")>ok</button></template></x-save>\n',
    });
    server = await createServer({
      root,
      logLevel: 'silent',
      resolve: { alias: { ...runtimeAlias } },
      plugins: [fudic({ liveCheck: false })],
      server: { port: 0 },
    });
    await server.listen();
    const origin = `http://localhost:${(server.httpServer!.address() as AddressInfo).port}`;
    const res = await fetch(`${origin}${GUIDE_PATTERN}/x-save`, { headers: { accept: 'text/html' } });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('aria-label="Save it"');
  }, 120000);
});
