/**
 * SDD-92 in a real `vite build` and `vite preview`: every `ssg` page leaves the build finished, its
 * policy with its own hashes in a `<meta>` (criteria 1–3); `deploy.json` describes the app for any
 * host (criterion 6); `server.mjs` only imports what is painted on a request (criterion 7); and
 * preview serves the finished page as it is, with an `ETag` and a `304` (criterion 8).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build, preview, type PreviewServer } from 'vite';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { type AddressInfo } from 'node:net';
import { etagOf, NONCE_TOKEN } from '@fudic/transport';
import { fudic, type BuiltApp, type FudicOptions } from '../src/index.js';
import { httpAlias, writeHttpTypecheckConfig } from './helpers/http-project.js';

const BARE_LAYOUT = '<!DOCTYPE html>\n<html lang="es">\n<head><meta charset="utf-8">@RenderHead()</head>\n<body>@RenderBody()</body>\n</html>\n';

const PAGE_HEADERS = `Content-Security-Policy:
  default-src 'none'
  script-src 'self' 'nonce-{nonce}'
  style-src 'self' 'nonce-{nonce}'
  img-src 'self'
  frame-ancestors 'none'
  require-trusted-types-for 'script'
  trusted-types fudic
Referrer-Policy: strict-origin-when-cross-origin
X-Content-Type-Options: nosniff
`;

const ABOUT = `<link rel="layout" href="../layouts/_layout.fud">
<head><title>About</title></head>
<h1>About us</h1>
`;

const BLOG_API = `load ssg
  title  str

paths
`;

const BLOG = `<link rel="layout" href="../../layouts/_layout.fud">
<link rel="server" href="./[slug].fudapi">
<head><title>Blog</title></head>
<h1>@data.title</h1>
`;

const BLOG_SERVER = `import { load, paths } from 'fudic:routes/blog/[slug]';
load.handle((ctx) => ({ title: \`post \${ctx.params.slug}\` }));
paths.handle(() => ['hola', 'adios']);
`;

const PLAIN_API = `load ssr
  n  i32

form up
  docs  file[]
    max-size 300mb

post send
  form up
`;

const PLAIN = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="server" href="./plain.fudapi">
<head><title>Plain</title></head>
<p>n = @data.n</p>
`;

const PLAIN_SERVER = `import { load } from 'fudic:routes/plain';
load.handle(() => ({ n: 7 }));
`;

const config = (root: string, options: FudicOptions = {}) => ({
  root,
  logLevel: 'silent' as const,
  resolve: { alias: httpAlias },
  plugins: [fudic(options)],
  build: { minify: false },
  preview: { port: 0 },
});

const sha = (text: string): string => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

/** The `<meta>` policy of a written page, unescaped. */
const metaOf = (html: string): string | undefined =>
  /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/u.exec(html)?.[1]?.replace(/&quot;/gu, '"').replace(/&amp;/gu, '&');

/** The inline scripts and styles of a written page. */
const inline = (html: string, tag: 'script' | 'style'): string[] =>
  [...html.matchAll(new RegExp(`<${tag}(?![^>]*\\ssrc=)[^>]*>([\\s\\S]*?)</${tag}>`, 'gu'))].map((m) => m[1]!);

/** A project of `files` with `@fudic/forms` installed, built with `options`. */
async function built(files: Readonly<Record<string, string>>, options: FudicOptions = {}): Promise<string> {
  const at = mkdtempSync(join(tmpdir(), 'fudic-deploy-build-'));
  writeHttpTypecheckConfig(at, { module: 'esnext', moduleResolution: 'bundler', verbatimModuleSyntax: true, strict: true });
  // `max-size` comes with @fudic/forms: installed, as `fudic add forms` leaves it.
  writeFileSync(join(at, 'package.json'), JSON.stringify({ dependencies: { '@fudic/forms': '0.0.0' } }));
  mkdirSync(join(at, 'node_modules', '@fudic'), { recursive: true });
  symlinkSync(fileURLToPath(new URL('../../forms', import.meta.url)), join(at, 'node_modules', '@fudic', 'forms'), 'junction');
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(at, path, '..'), { recursive: true });
    writeFileSync(join(at, path), text);
  }
  await build(config(at, options));
  return at;
}

const BASE_FILES: Readonly<Record<string, string>> = {
  'fudic.json': JSON.stringify({ id: 'tienda' }),
  'page.headers': PAGE_HEADERS,
  'src/layouts/_layout.fud': BARE_LAYOUT,
  'src/routes/about.fud': ABOUT,
  'src/routes/blog/[slug].fudapi': BLOG_API,
  'src/routes/blog/[slug].fud': BLOG,
  'src/server/blog.ts': BLOG_SERVER,
};

let root: string;
/** The same pages with `paramFallback: 'notFound'`: `/blog/:slug` is only what the build wrote. */
let notFound: string;
let server: PreviewServer;
let origin: string;
const page = (path: string): string => readFileSync(join(root, 'dist', path), 'utf8');

beforeAll(async () => {
  root = await built({ ...BASE_FILES, 'src/routes/plain.fudapi': PLAIN_API, 'src/routes/plain.fud': PLAIN, 'src/server/plain.ts': PLAIN_SERVER });
  notFound = await built(BASE_FILES, { paramFallback: 'notFound' });
  server = await preview(config(root));
  origin = `http://localhost:${(server.httpServer.address() as AddressInfo).port}`;
}, 300_000);

afterAll(async () => {
  await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
});

describe('the ssg page, finished at build', () => {
  it('criterion 1: no token, no nonce, and the <meta> right behind <meta charset>, before any script, style or link', () => {
    for (const path of ['about/index.html', 'blog/hola/index.html', 'blog/adios/index.html']) {
      const html = page(path);
      expect(html).not.toContain(NONCE_TOKEN);
      expect(html).not.toMatch(/\snonce=/u);
      const meta = html.indexOf('<meta http-equiv="Content-Security-Policy"');
      const charset = /<meta charset="utf-8">/iu.exec(html);
      expect(charset).not.toBeNull();
      expect(meta).toBe(charset!.index + charset![0].length);
      const resource = /<(?:script|style|link)[\s>]/iu.exec(html);
      if (resource !== null) expect(meta).toBeLessThan(resource.index);
    }
  });

  it('criterion 2: the <meta> is page.headers’ policy with the page’s exact hashes, without frame-ancestors', () => {
    const html = page('about/index.html');
    const meta = metaOf(html)!;
    expect(meta).toMatch(/^default-src 'none'; script-src 'self'[^;]*; style-src 'self'[^;]*; img-src 'self'; require-trusted-types-for 'script'; trusted-types fudic$/u);
    expect(meta).not.toContain('frame-ancestors');
    expect(meta).not.toContain('nonce');
    const hashes = (directive: string): string[] => (new RegExp(`${directive} 'self'([^;]*)`, 'u').exec(meta)![1]!.match(/'sha256-[^']+'/gu) ?? []).sort();
    expect(hashes('script-src')).toEqual([...new Set(inline(html, 'script').map(sha))].sort());
    expect(hashes('style-src')).toEqual([...new Set(inline(html, 'style').map(sha))].sort());
  });

  it('criterion 3: two pages with different inline content carry different policies, each with its own hashes', () => {
    const about = page('about/index.html');
    const hola = page('blog/hola/index.html');
    const own = (html: string): string[] => [...inline(html, 'script'), ...inline(html, 'style')].map(sha);
    for (const hash of own(hola).filter((h) => !own(about).includes(h))) expect(metaOf(about)).not.toContain(hash);
    for (const hash of own(about).filter((h) => !own(hola).includes(h))) expect(metaOf(hola)).not.toContain(hash);
  });
});

describe('deploy.json (criterion 6)', () => {
  const deploy = (): BuiltApp => JSON.parse(readFileSync(join(root, '.fudic', 'edge', 'deploy.json'), 'utf8')) as BuiltApp;

  it('describes the app: its id, folders, runtime prefix and the header part every page shares', () => {
    const app = deploy();
    expect(app.id).toBe('tienda');
    expect(app.root).toBe(root.replace(/\\/gu, '/'));
    expect(app.base).toBe('/');
    expect(app.dist).toBe(join(root, 'dist').replace(/\\/gu, '/'));
    expect(app.server).toBe(join(root, '.fudic', 'edge', 'server.mjs').replace(/\\/gu, '/'));
    expect(app.runtimePrefix).toBe('/_fudic/');
    // The guards of the policy with the hashes of every finished page (none has an inline script
    // here), and what only a header carries: strict on its own, each page's <meta> narrowing it.
    expect(app.pageHeaders).toEqual({
      'Content-Security-Policy': "script-src 'self'; frame-ancestors 'none'",
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Content-Type-Options': 'nosniff',
    });
    expect(app.assetsHeaders.length).toBeGreaterThan(0);
    // No Service Worker in this app: nothing of sw.headers.
    expect(app).not.toHaveProperty('swHeaders');
    // build.sourcemap is off by default: the deploy is told so (finding 154).
    expect(app.sourcemap).toBe(false);
  });

  it('lists every written page, sorted, static, with its Link', () => {
    const { pages, links } = deploy();
    expect(pages.map((p) => p.path)).toEqual(['/about', '/blog/adios', '/blog/hola']);
    for (const p of pages) {
      expect(p.static).toBe(true);
      // Its list, by index into the app's `links`, which holds each list once.
      expect(Array.isArray(links[p.link])).toBe(true);
    }
    expect(new Set(links.map((list) => list.join('\n'))).size).toBe(links.length);
    // The ssr route is painted on request: no page of it.
    expect(pages.some((p) => p.path === '/plain')).toBe(false);
  });

  it('the uploads: a file field, and the largest max-size with where it is written', () => {
    const app = deploy();
    expect(app.uploads).toBe(true);
    expect(app.maxUpload).toBe(300 * 1024 * 1024);
    expect((app as BuiltApp & { maxUploadField?: string }).maxUploadField).toBe('routes/plain send.docs');
  });
});

describe('server.mjs (criterion 7)', () => {
  const serverModule = (): string => readFileSync(join(root, '.fudic', 'edge', 'server.mjs'), 'utf8');
  const routeLine = (pattern: string): string => serverModule().split('\n').find((l) => l.includes(`pattern: ${JSON.stringify(pattern)}`))!;

  it('imports the module of a route painted on a request', () => {
    expect(routeLine('/plain')).toMatch(/load: \(\) => import\(/u);
  });

  it('leaves out the module of a page the build already wrote: renders false', () => {
    expect(routeLine('/about')).toContain('load: undefined');
  });

  it('a route with params whose unwritten values are painted on request (paramFallback lazy) keeps its module', () => {
    expect(routeLine('/blog/:slug')).toMatch(/load: \(\) => import\(/u);
  });

  it('with paramFallback notFound, it is only what the build wrote: no module', () => {
    const line = readFileSync(join(notFound, '.fudic', 'edge', 'server.mjs'), 'utf8')
      .split('\n')
      .find((l) => l.includes('pattern: "/blog/:slug"'))!;
    expect(line).toContain('load: undefined');
    const app = JSON.parse(readFileSync(join(notFound, '.fudic', 'edge', 'deploy.json'), 'utf8')) as BuiltApp;
    expect(app.pages.map((p) => p.path)).toEqual(['/about', '/blog/adios', '/blog/hola']);
    // No function receives a file here.
    expect(app.uploads).toBe(false);
    expect(app.maxUpload).toBe(0);
    expect(app).not.toHaveProperty('maxUploadField');
  });
});

describe('preview serves the finished page as it is (criterion 8)', () => {
  const get = (path: string, headers: Record<string, string> = {}) => fetch(`${origin}${path}`, { headers: { accept: 'text/html', ...headers } });

  it('the bytes of the build, the header part of the policy, an ETag and a 304', async () => {
    const first = await get('/about');
    expect(first.status).toBe(200);
    expect(await first.text()).toBe(page('about/index.html'));
    expect(first.headers.get('content-security-policy')).toBe("script-src 'self'; frame-ancestors 'none'");
    expect(first.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    // The page's own tag; preview's compression weakens it (`W/`), and a 304 still answers it.
    const etag = first.headers.get('etag');
    expect(etag?.replace(/^W\//u, '')).toBe(await etagOf(page('about/index.html')));
    const again = await get('/about', { 'if-none-match': etag! });
    expect(again.status).toBe(304);
  });

  it('a page painted on request still goes with a fresh nonce', async () => {
    const first = await get('/plain');
    const second = await get('/plain');
    const nonce = (r: Response): string | undefined => /'nonce-([^']+)'/u.exec(r.headers.get('content-security-policy') ?? '')?.[1];
    expect(await first.text()).toContain('n = 7');
    expect(nonce(first)).toBeTruthy();
    expect(nonce(first)).not.toBe(nonce(second));
    expect(first.headers.has('etag')).toBe(false);
  });
});

describe('prerender: false (criterion 10)', () => {
  let at: string;
  let served: PreviewServer;
  let base: string;

  beforeAll(async () => {
    at = await built(BASE_FILES, { prerender: false });
    served = await preview(config(at, { prerender: false }));
    base = `http://localhost:${(served.httpServer.address() as AddressInfo).port}`;
  }, 300_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => served.httpServer.close(() => resolve()));
  });

  it('server.mjs carries every route', () => {
    const server = readFileSync(join(at, '.fudic', 'edge', 'server.mjs'), 'utf8');
    for (const pattern of ['/about', '/blog/:slug']) {
      expect(server.split('\n').find((l) => l.includes(`pattern: ${JSON.stringify(pattern)}`))).toMatch(/load: \(\) => import\(/u);
    }
  });

  it('writes no page, not even the values of paths: deploy.json lists none', () => {
    expect(existsSync(join(at, 'dist', 'about', 'index.html'))).toBe(false);
    expect(existsSync(join(at, 'dist', 'blog', 'hola', 'index.html'))).toBe(false);
    const app = JSON.parse(readFileSync(join(at, '.fudic', 'edge', 'deploy.json'), 'utf8')) as BuiltApp;
    expect(app.pages).toEqual([]);
  });

  it('serves in Node what would have been ssg, painted on request with a fresh nonce and the whole policy in the header', async () => {
    for (const path of ['/about', '/blog/hola']) {
      const first = await fetch(`${base}${path}`, { headers: { accept: 'text/html' } });
      const second = await fetch(`${base}${path}`, { headers: { accept: 'text/html' } });
      expect(first.status).toBe(200);
      const html = await first.text();
      expect(html).not.toContain('http-equiv="Content-Security-Policy"');
      const csp = first.headers.get('content-security-policy') ?? '';
      expect(csp).toContain('frame-ancestors');
      const nonce = /'nonce-([^']+)'/u.exec(csp)?.[1];
      expect(nonce).toBeTruthy();
      expect(nonce).not.toBe(/'nonce-([^']+)'/u.exec(second.headers.get('content-security-policy') ?? '')?.[1]);
    }
  });
});
