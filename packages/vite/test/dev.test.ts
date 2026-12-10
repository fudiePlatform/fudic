/**
 * SDD-19 §4.10 end-to-end: a real Vite dev server serves the runtime artifacts that
 * `generateBundle` produces in build. The manifest is served from `manifestUrl` with
 * every route `ssr` (rendered on demand, not prerendered per save), and the
 * two bootstraps are served at stable root URLs — the Service Worker with a
 * `Service-Worker-Allowed` header so it could claim root scope.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createLogger, createServer, type ViteDevServer } from 'vite';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type AddressInfo } from 'node:net';
import { fudic } from '../src/index.js';
import { runtimeAlias, writeTypecheckConfig } from './helpers/alias.js';


/** Every page links a layout (SDD-88): the smallest one, which adds nothing to the body. */
const LAYOUT = `<!DOCTYPE html>
<html>
<head>@RenderHead()</head>
<body>@RenderBody()</body>
</html>
`;

const PAGE = `<link rel="layout" href="./_layout.fud">
<link rel="component" href="../components/dev-widget.fud">
<head><title>About</title></head>
<h1>About us</h1><dev-widget></dev-widget>
`;

/** A hydratable component: it has client code, so it gets a client module. */
const WIDGET = `@code {
  import { signal } from '@fudic/core';
  const hits = signal(0);
  function bump() { hits.set(hits() + 1); }
}

<dev-widget>
  <template shadowrootmode="open">
    <button @click="@bump">@hits()</button>
  </template>
</dev-widget>
`;

/**
 * A page that paints a URL attribute from a value: the server writes it through `guardUrl`,
 * which `@fudic/dom` loads INSIDE Vite's module runner here. Reading `import.meta.env` there
 * through an alias made this a 500 (SDD-32 §9.1).
 */
const LINK = `<link rel="layout" href="./_layout.fud">
@code {
  const target = "/about";
}
<head><title>Link</title></head>
<a href="@target">About</a>
`;

let server: ViteDevServer;
let origin: string;
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'fudic-dev-'));
  writeTypecheckConfig(root);
  mkdirSync(join(root, 'src', 'routes'), { recursive: true });
  mkdirSync(join(root, 'src', 'components'), { recursive: true });
  writeFileSync(join(root, 'src', 'routes', 'about.fud'), PAGE);
  writeFileSync(join(root, 'src', 'routes', 'link.fud'), LINK);
  writeFileSync(join(root, 'src', 'routes', '_layout.fud'), LAYOUT);
  writeFileSync(join(root, 'src', 'components', 'dev-widget.fud'), WIDGET);
  writeFileSync(join(root, 'sw.json'), JSON.stringify({ shell: [] }));
  writeFileSync(join(root, 'fudic.json'), JSON.stringify({ id: 'test' }));
  server = await createServer({
    root,
    logLevel: 'silent',
    resolve: { alias: { ...runtimeAlias } },
    // Not about the live typecheck, whose child is a whole TypeScript per server (BUG-51).
    plugins: [fudic({ liveCheck: false })],
    server: { port: 0 },
  });
  await server.listen();
  const address = server.httpServer!.address() as AddressInfo;
  origin = `http://localhost:${address.port}`;
}, 120000);

afterAll(async () => {
  await server.close();
});

describe('vite dev server (SDD-19 §4.10)', () => {
  it('serves the manifest with every route rendered by the edge in dev', async () => {
    const res = await fetch(`${origin}/fudic-routes.json`);
    expect(res.headers.get('content-type')).toContain('application/json');
    const manifest = (await res.json()) as { routes: Array<Record<string, unknown>> };
    expect(manifest.routes).toEqual([
      { pattern: '/about', mode: 'ssr' },
      { pattern: '/link', mode: 'ssr' },
    ]);
  });

  it('answers a function URL with a 404 problem: a project without a .fudapi has none (SDD-60 §4.4)', async () => {
    const res = await fetch(`${origin}/_fudic/fn/routes/about/save`, { method: 'PUT' });
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toBe('application/problem+json');
    expect(await res.json()).toEqual({ status: 404, title: 'Not Found', detail: 'no such server function' });
  });

  it('serves the Service Worker at a root URL with Service-Worker-Allowed', async () => {
    const res = await fetch(`${origin}/fudic-sw.js`);
    expect(res.headers.get('service-worker-allowed')).toBe('/');
    const code = await res.text();
    expect(code).toContain('createRouter');
  });

  it('does not register the Service Worker in dev (option A, §4.11)', async () => {
    const main = await (await fetch(`${origin}/fudic-main.js`)).text();
    expect(main).not.toContain('registerRenderServiceWorker');
    // And there is no Web Worker bootstrap at all any more.
    expect((await fetch(`${origin}/fudic-ww.js`)).status).toBe(404);
  });

  it('resolves the bootstrap URLs in the module pipeline, not just in the middleware', async () => {
    // What `transformIndexHtml` warms up for every module `<script src>` it sees. That
    // path skips the middlewares, so before this resolved the URL it threw and Vite
    // logged `Pre-transform error: Failed to load url /fudic-main.js`.
    expect((await server.transformRequest('/fudic-main.js'))?.code).toContain('installHydration');
    expect((await server.transformRequest('/fudic-sw.js'))?.code).toContain('createRouter');
    // A name that is not a bootstrap still falls through to Vite's own resolution.
    await expect(server.transformRequest('/nope.js')).rejects.toThrow(/Failed to load url/u);
  });

  it('SDD-17 §4.7.1 publishes each component’s client module at a stable URL per tag', async () => {
    // In a build this module is an emitted chunk whose URL the manifest derives. In dev it
    // exists only as `<path>.fud?client`, an id nothing serves — so without this the URL
    // the runtime asks for is a 404 and dev cannot hydrate, whatever the runtime does.
    const res = await fetch(`${origin}/@fudic/h/dev-widget.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/javascript');
    const code = await res.text();
    expect(code).toContain('customElements.define("dev-widget"');
    // Served through the module pipeline, so its bare imports are already rewritten.
    expect(code).not.toContain("from '@fudic/core'");
  });

  it('BUG-36 serves that module WITH its source map, so the `.fud` is debuggable in dev', async () => {
    // The middleware that answers this URL is the plugin's own, so Vite's module middleware
    // — the one that attaches the map — never runs. It used to write only `result.code`, and
    // the consequence was not a worse debugging experience but none: DevTools had the
    // generated module, no `.fud` in the Sources tree, and no line to break on.
    const code = await (await fetch(`${origin}/@fudic/h/dev-widget.js`)).text();
    const marker = '//# sourceMappingURL=data:application/json;base64,';
    expect(code).toContain(marker);
    const encoded = code.slice(code.indexOf(marker) + marker.length).trim();
    const map = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')) as {
      sources: string[];
      sourcesContent: string[];
      mappings: string;
    };
    // It names the file the author wrote and carries it, which is what puts it in Sources.
    expect(map.sources[0]).toContain('dev-widget.fud');
    expect(map.sourcesContent[0]).toContain('function bump()');
    expect(map.mappings.length).toBeGreaterThan(0);
  });

  it('the same URL resolves in the module graph, and an unknown tag is nobody’s', async () => {
    expect((await server.transformRequest('/@fudic/h/dev-widget.js'))?.code).toContain(
      'customElements.define',
    );
    // A tag no route renders has no client module: the request is not the plugin's.
    expect((await fetch(`${origin}/@fudic/h/no-such-tag.js`)).status).toBe(404);
  });

  it('renders a navigation on demand (§4.10)', async () => {
    const res = await fetch(`${origin}/about`, { headers: { accept: 'text/html' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('About us'); // the page body, rendered by the wrapper chunk
    expect(html).toContain('/@vite/client'); // dev client injected, so edits reload
  });

  it('SDD-32 §9.1 renders a page that paints a URL attribute (guardUrl in the module runner)', async () => {
    const res = await fetch(`${origin}/link`, { headers: { accept: 'text/html' } });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('href="/about"');
  });

  it('leaves a non-route path to the rest of the middlewares', async () => {
    const res = await fetch(`${origin}/nope`, { headers: { accept: 'text/html' } });
    expect(res.status).toBe(404);
  });
});

describe('the headers of the app in dev (SDD-84 §4.5)', () => {
  it('criterion 25: the worker carries sw.headers, no-cache and its scope', async () => {
    const res = await fetch(`${origin}/fudic-sw.js`);
    expect(res.headers.get('content-security-policy')).toBe("default-src 'self'; script-src 'self' 'unsafe-eval'");
    expect(res.headers.get('cache-control')).toBe('no-cache');
  });

  it('criterion 28: a page has page.headers but its CSP and HSTS; a change is good for the next response', async () => {
    const page = await fetch(`${origin}/about`, { headers: { accept: 'text/html' } });
    expect(page.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(page.headers.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(page.headers.has('content-security-policy')).toBe(false);
    expect(page.headers.has('strict-transport-security')).toBe(false);
    writeFileSync(join(root, 'page.headers'), 'Referrer-Policy: same-origin\nX-Custom: 1\n');
    let custom: string | null = null;
    for (let i = 0; i < 100 && custom === null; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      custom = (await fetch(`${origin}/about`, { headers: { accept: 'text/html' } })).headers.get('x-custom');
    }
    expect(custom).toBe('1');
    // What is wrong in it is said, and the server stays up.
    writeFileSync(join(root, 'page.headers'), 'Content-Type: text/plain\n');
    writeFileSync(join(root, 'sw.headers'), "Content-Security-Policy: script-src 'self'\n");
    let csp: string | null = '';
    for (let i = 0; i < 100 && csp !== "script-src 'self'"; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      csp = (await fetch(`${origin}/fudic-sw.js`)).headers.get('content-security-policy');
    }
    expect(csp).toBe("script-src 'self'");
    expect((await fetch(`${origin}/about`, { headers: { accept: 'text/html' } })).status).toBe(200);
  });
});

describe('dev — what is wrong before it starts (findings 13, 80, 96 and 113)', () => {
  it('starts, says each error in its lines, and serves without what it rejected', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fudic-dev-wrong-'));
    writeTypecheckConfig(dir);
    mkdirSync(join(dir, 'src', 'routes'), { recursive: true });
    writeFileSync(join(dir, 'src', 'routes', '_layout.fud'), LAYOUT);
    writeFileSync(join(dir, 'src', 'routes', 'index.fud'), '<link rel="layout" href="./_layout.fud">\n<head><title>Home</title></head>\n<p>home</p>\n');
    writeFileSync(join(dir, 'fudic.json'), JSON.stringify({ id: 'test' }));
    writeFileSync(join(dir, 'sw.json'), '{ shell');
    writeFileSync(join(dir, 'page.headers'), 'Permissions-Policy: camera=none\nX-Custom: 1\n');
    const errors: string[] = [];
    const warnings: string[] = [];
    const logger = createLogger('silent');
    logger.error = (message) => void errors.push(message);
    logger.warn = (message) => void warnings.push(message);
    const dev = await createServer({
      root: dir,
      customLogger: logger,
      resolve: { alias: { ...runtimeAlias } },
      plugins: [fudic({ liveCheck: false })],
      server: { port: 0, host: '127.0.0.1' },
    });
    try {
      await dev.listen();
      const at = `http://127.0.0.1:${(dev.httpServer!.address() as AddressInfo).port}`;
      expect(errors.some((e) => e.startsWith('page.headers:1:21 - error FUD1543'))).toBe(true);
      expect(errors.some((e) => e.includes('error FUD0390'))).toBe(true);
      expect(warnings).toEqual([]);
      const page = await fetch(`${at}/`, { headers: { accept: 'text/html' } });
      expect(page.status).toBe(200);
      expect(page.headers.get('x-custom')).toBe('1');
      expect(page.headers.has('permissions-policy')).toBe(false);
      // A URL nothing answers is the app's 404, whatever the client accepts; never Connect's.
      const curl = await fetch(`${at}/nope`, { headers: { accept: '*/*' } });
      expect([curl.status, curl.headers.get('content-type')]).toEqual([404, 'text/html; charset=utf-8']);
      const json = await fetch(`${at}/nope`, { headers: { accept: 'application/json' } });
      expect([json.status, json.headers.get('content-type')]).toEqual([404, 'application/problem+json']);
    } finally {
      await dev.close();
    }
  });

  it('a warning of sw.json is said as a warning, and the worker keeps the rest', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fudic-dev-warn-'));
    writeTypecheckConfig(dir);
    mkdirSync(join(dir, 'src', 'routes'), { recursive: true });
    writeFileSync(join(dir, 'src', 'routes', '_layout.fud'), LAYOUT);
    writeFileSync(join(dir, 'src', 'routes', 'index.fud'), '<link rel="layout" href="./_layout.fud">\n<head><title>Home</title></head>\n<p>home</p>\n');
    writeFileSync(join(dir, 'fudic.json'), JSON.stringify({ id: 'test' }));
    writeFileSync(join(dir, 'sw.json'), JSON.stringify({ shell: [], resources: { a: { pattern: '/a/**', policy: 'cache-first', ttl: 'forever' } } }));
    const warnings: string[] = [];
    const logger = createLogger('silent');
    logger.warn = (message) => void warnings.push(message);
    const dev = await createServer({
      root: dir,
      customLogger: logger,
      resolve: { alias: { ...runtimeAlias } },
      plugins: [fudic({ liveCheck: false })],
      server: { port: 0, host: '127.0.0.1' },
    });
    try {
      await dev.listen();
      expect(warnings.some((w) => w.includes('warning FUD0392') && w.includes('"forever"'))).toBe(true);
    } finally {
      await dev.close();
    }
  });
});
