/**
 * SDD-58 served: the dev server and `vite preview` over one app in `es` and `en`. By default `es`,
 * the first, is served at the root and only `en` has a prefix (finding 170); with
 * `prefixFirstLocale` both have one and `/` sends the browser to its language (criterion 26), the data endpoint answers under the prefixed pattern
 * (criterion 25), `_error.fud` speaks the language of the page that failed (§4.5), and in dev a
 * saved catalog is seen without a restart (criterion 34).
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { framed } from './helpers/frames.js';
import { build, createServer, preview, type PreviewServer, type ViteDevServer } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { fudic } from '../src/index.js';
import { writeI18nProject } from './helpers/i18n-project.js';

/** Every page links a layout (SDD-88), with the runtime script the pages carried in their own head. */
const LAYOUT = `<!DOCTYPE html>
<html>
<head><script src="fudic:runtime"></script>@RenderHead()</head>
<body>@RenderBody()</body>
</html>
`;

const ABOUT = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="component" href="../components/app-counter.fud">
<head><title>Acerca</title></head>
<p>Hola mundo</p><app-counter></app-counter>
`;

const POST = `<link rel="layout" href="../../layouts/_layout.fud">
<link rel="server" href="./[slug].fudapi">
<head><title>Blog</title></head>
<h1>Entrada @data.slug</h1>
`;

const MISSING = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="server" href="./missing.fudapi">
<head><title>x</title></head>
<p>@data.n</p>
`;

/** The servers of both routes: a `load` each, rendered on request (SDD-60 §3.4). */
const POST_API = `load
  slug  str
`;

const MISSING_API = `load
  n  i32
`;

/** A page with a form and no `load`: nothing in it waits for the implementations of its locale. */
const CONTACT = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="server" href="./contact.fudapi">
<head><title>x</title></head>
<form control=@contactForm form:=@send><input control=@contactForm.name><button>Va</button></form>
`;

const CONTACT_API = `form contactForm
  name  str = ""
    required  "Escribe tu nombre."

post send
  form contactForm
`;

const SERVER = `import { notFound } from '@fudic/http';
import { send } from 'fudic:routes/contact';
import { load as post } from 'fudic:routes/blog/[slug]';
import { load as missing } from 'fudic:routes/missing';

send.handle(() => {});
post.handle((ctx) => ({ slug: ctx.params.slug }));
missing.handle(() => {
  throw notFound('no está');
});
`;

const ERROR_PAGE = `<link rel="layout" href="../layouts/_layout.fud">
<head><title>Error</title></head>
<h1>Error @data.status</h1>
`;

const COUNTER = `@code {
  let n = 0;
  function mas(): void { n += 1; }
}
<app-counter>
  <template shadowrootmode="open">
    <button @click="@mas">Sumar uno</button>
  </template>
</app-counter>
`;

const FILES = {
  'src/components/app-counter.fud': COUNTER,
  'src/routes/about.fud': ABOUT,
  'src/layouts/_layout.fud': LAYOUT,
  'src/routes/blog/[slug].fud': POST,
  'src/routes/blog/[slug].fudapi': POST_API,
  'src/routes/missing.fud': MISSING,
  'src/routes/contact.fud': CONTACT,
  'src/routes/contact.fudapi': CONTACT_API,
  'src/routes/missing.fudapi': MISSING_API,
  'src/server/routes.ts': SERVER,
  'src/routes/_error.fud': ERROR_PAGE,
};

const EN = { 'Escribe tu nombre.': 'Write your name.', 'Hola mundo': 'Hello world', 'Error {status}': 'Failure {status}', 'Sumar uno': 'Add one' };

const html = (origin: string, path: string, headers: Record<string, string> = {}): Promise<Response> =>
  fetch(`${origin}${path}`, { headers: { accept: 'text/html', ...headers }, redirect: 'manual' });

/**
 * What dev and preview answer with the first locale at the root, the default (finding 170): a URL
 * without a prefix is the page in `es`, whatever the browser prefers, and `en` has its prefix.
 */
function servesAtRoot(name: string, origin: () => string): void {
  describe(`${name}: the first locale at the root`, () => {
    it('a URL without a prefix is its page in es, with no redirect', async () => {
      const res = await html(origin(), '/about', { 'accept-language': 'en-GB,en;q=0.9' });
      expect(res.status).toBe(200);
      expect(await res.text()).toContain('Hola mundo');
      expect((await html(origin(), '/blog/hola', { 'accept-language': 'en' })).status).toBe(200);
    });

    it('en under its prefix; /es/… is no page', async () => {
      expect(await (await html(origin(), '/en/about')).text()).toContain('Hello world');
      expect((await html(origin(), '/es/about')).status).toBe(404);
    });

    it('a function is still answered once its page is rendered in the other language', async () => {
      // With no version of the contract it is a 412, and one that nobody wrote is a 404 before that.
      const call = async (): Promise<number> => (await fetch(`${origin()}/_fudic/fn/routes/contact/send`, { method: 'POST' })).status;
      expect(await call()).toBe(412);
      expect((await html(origin(), '/en/contact')).status).toBe(200);
      expect(await call()).toBe(412);
    });

    it('the data endpoint under each pattern', async () => {
      expect(await framed(await fetch(`${origin()}/_fudic/data/blog/x`), { fields: { slug: 'str' } })).toEqual({ data: { slug: 'x' } });
      expect(await framed(await fetch(`${origin()}/_fudic/data/en/blog/x`), { fields: { slug: 'str' } })).toEqual({ data: { slug: 'x' } });
    });

    it('_error.fud in the language of the page, the root one for a page in none', async () => {
      expect(await (await html(origin(), '/missing')).text()).toContain('Error 404');
      expect(await (await html(origin(), '/en/missing')).text()).toContain('Failure 404');
      expect(await (await html(origin(), '/_fudic/error/404', { referer: `${origin()}/en/about` })).text()).toContain('Failure 404');
      expect(await (await html(origin(), '/_fudic/error/404')).text()).toContain('Error 404');
    });
  });
}

/** The checks dev and preview share with `prefixFirstLocale`: they answer the same requests the same way. */
function servesLocales(name: string, origin: () => string): void {
  describe(`${name}: criterion 26, \`/\``, () => {
    it('302 to the locale of Accept-Language that fits', async () => {
      const res = await html(origin(), '/', { 'accept-language': 'en-GB,en;q=0.9' });
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toBe('/en');
    });

    it('302 to the first locale with no header', async () => {
      const res = await html(origin(), '/');
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toBe('/es');
      expect(res.headers.get('vary')).toContain('Accept-Language');
    });
  });

  describe(`${name}: criterion 38, a page without its prefix`, () => {
    it('302 to the same page in the language that fits, varying by Accept-Language', async () => {
      const res = await html(origin(), '/blog/hola', { 'accept-language': 'en-GB,en;q=0.9' });
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toBe('/en/blog/hola');
      expect(res.headers.get('vary')).toContain('Accept-Language');
      expect((await html(origin(), '/about')).headers.get('location')).toBe('/es/about');
    });

    it('a prefixed URL answers 200 whatever Accept-Language says', async () => {
      expect((await html(origin(), '/en/about', { 'accept-language': 'es' })).status).toBe(200);
      expect((await html(origin(), '/es/about', { 'accept-language': 'en' })).status).toBe(200);
    });

    it('a URL that is no page is not sent anywhere', async () => {
      expect((await html(origin(), '/nada/de/nada')).status).not.toBe(302);
    });
  });

  describe(`${name}: criterion 25, the data endpoint under the prefixed pattern`, () => {
    it('/_fudic/data/en/blog/x answers the load of /en/blog/x', async () => {
      const res = await fetch(`${origin()}/_fudic/data/en/blog/x`);
      expect(await framed(res, { fields: { slug: 'str' } })).toEqual({ data: { slug: 'x' } });
    });
  });

  describe(`${name}: _error.fud in the language of the page (§4.5)`, () => {
    it('a page of /en/ that fails is told so in en', async () => {
      const res = await html(origin(), '/en/missing');
      expect(res.status).toBe(404);
      expect(await res.text()).toContain('Failure 404');
    });

    it('and one of /es/ in es', async () => {
      expect(await (await html(origin(), '/es/missing')).text()).toContain('Error 404');
    });

    it('/_fudic/error/404 speaks the language of the page it comes from', async () => {
      const from = await html(origin(), '/_fudic/error/404', { referer: `${origin()}/en/about` });
      expect(await from.text()).toContain('Failure 404');
      expect(await (await html(origin(), '/_fudic/error/404')).text()).toContain('Error 404');
    });

    it('and /en/_fudic/error/404 in en', async () => {
      expect(await (await html(origin(), '/en/_fudic/error/404')).text()).toContain('Failure 404');
    });
  });
}

describe('dev, the first locale at the root', () => {
  let server: ViteDevServer;
  let origin = '';
  beforeAll(async () => {
    const root = writeI18nProject({ locales: ['es', 'en'], files: FILES, installed: ['forms'], catalogs: { en: EN } });
    server = await createServer({ root, logLevel: 'silent', plugins: [fudic({ liveCheck: false })], server: { port: 0 } });
    await server.listen();
    origin = `http://localhost:${(server.httpServer!.address() as AddressInfo).port}`;
  }, 120000);
  afterAll(async () => {
    await server.close();
  });

  servesAtRoot('dev', () => origin);

  it('the head names the root page as en’s alternate and as x-default', async () => {
    const page = await (await html(origin, '/en/about')).text();
    expect(page).toContain(`<link rel="canonical" href="${origin}/en/about">`);
    expect(page).toContain(`<link rel="alternate" hreflang="es" href="${origin}/about">`);
    expect(page).toContain(`<link rel="alternate" hreflang="en" href="${origin}/en/about">`);
    expect(page).toContain(`<link rel="alternate" hreflang="x-default" href="${origin}/about">`);
    expect(await (await html(origin, '/about')).text()).toContain(`<link rel="canonical" href="${origin}/about">`);
  });
});

describe('preview, the first locale at the root', () => {
  let server: PreviewServer;
  let origin = '';
  beforeAll(async () => {
    const root = writeI18nProject({ locales: ['es', 'en'], files: FILES, installed: ['forms'], catalogs: { en: EN } });
    const config = { root, logLevel: 'silent' as const, plugins: [fudic()], preview: { port: 0 } };
    await build({ ...config, build: { minify: false } });
    server = await preview(config);
    origin = `http://localhost:${(server.httpServer.address() as AddressInfo).port}`;
  }, 240000);
  afterAll(async () => {
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
  });

  servesAtRoot('preview', () => origin);
});

describe('dev, prefixFirstLocale', () => {
  let root: string;
  let server: ViteDevServer;
  let origin = '';
  beforeAll(async () => {
    root = writeI18nProject({ locales: ['es', 'en'], prefixFirstLocale: true, files: FILES, installed: ['forms'], catalogs: { en: EN } });
    // Not about the live typecheck, whose child is a whole TypeScript per server (BUG-51).
    server = await createServer({ root, logLevel: 'silent', plugins: [fudic({ liveCheck: false })], server: { port: 0 } });
    await server.listen();
    origin = `http://localhost:${(server.httpServer!.address() as AddressInfo).port}`;
  }, 120000);
  afterAll(async () => {
    await server.close();
  });

  servesLocales('dev', () => origin);

  it('criterion 28: the head is absolute on the origin of the request, with its own canonical', async () => {
    const page = await (await html(origin, '/en/about')).text();
    expect(page).toContain(`<link rel="canonical" href="${origin}/en/about">`);
    expect(page).toContain(`<link rel="alternate" hreflang="es" href="${origin}/es/about">`);
    expect(page).toContain(`<link rel="alternate" hreflang="en" href="${origin}/en/about">`);
    expect(page).toContain(`<link rel="alternate" hreflang="x-default" href="${origin}/about">`);
  });

  it('renders each locale with its catalog', async () => {
    const en = await (await html(origin, '/en/about')).text();
    expect(en).toContain('Hello world');
    expect(en).toMatch(/<html[^>]* lang="en"/u);
    expect(await (await html(origin, '/es/about')).text()).toContain('Hola mundo');
  });

  it('criterion 30: the page of /en/ hydrates through its own coordinator, from en/', async () => {
    const page = await (await html(origin, '/en/about')).text();
    expect(page).toContain('src="/fudic-main.en.js"');
    const main = await (await fetch(`${origin}/fudic-main.en.js`)).text();
    expect(main).toContain('/@fudic/h/en/');
    const chunk = await fetch(`${origin}/@fudic/h/en/app-counter.js`);
    expect(chunk.status).toBe(200);
    const code = await chunk.text();
    expect(code).toContain('Add one');
    expect(code).not.toContain('Sumar uno');
  });

  it('the text of a `.fudapi` too, once its catalog is saved', async () => {
    const texts = async (): Promise<string> => (await server.environments.client.transformRequest('fudic:routes/contact?locale=en'))?.code ?? '';
    expect(await texts()).toContain('Write your name.');
    const file = join(root, 'src/locales/en/routes/contact.json');
    writeFileSync(file, readFileSync(file, 'utf8').replace('Write your name.', 'Type your name.'));
    await vi.waitFor(async () => expect(await texts()).toContain('Type your name.'), { timeout: 10000 });
  });

  it('criterion 34: saving a catalog is seen by /en/… without a restart', async () => {
    const file = join(root, 'src', 'locales', 'en', 'routes', 'about.json');
    writeFileSync(file, readFileSync(file, 'utf8').replace('Hello world', 'Hello there'));
    await vi.waitFor(
      async () => {
        expect(await (await html(origin, '/en/about')).text()).toContain('Hello there');
      },
      { timeout: 10000, interval: 200 },
    );
  });
});

describe('preview, prefixFirstLocale', () => {
  let server: PreviewServer;
  let origin = '';
  beforeAll(async () => {
    const root = writeI18nProject({ locales: ['es', 'en'], prefixFirstLocale: true, files: FILES, installed: ['forms'], catalogs: { en: EN } });
    const config = { root, logLevel: 'silent' as const, plugins: [fudic()], preview: { port: 0 } };
    await build({ ...config, build: { minify: false } });
    server = await preview(config);
    origin = `http://localhost:${(server.httpServer.address() as AddressInfo).port}`;
  }, 240000);
  afterAll(async () => {
    await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
  });

  servesLocales('preview', () => origin);

  it('criterion 28: a page the build wrote is absolute on site', async () => {
    const page = await (await html(origin, '/es/about')).text();
    expect(page).toContain('<link rel="canonical" href="https://example.com/es/about">');
    expect(page).toContain('<link rel="alternate" hreflang="x-default" href="https://example.com/about">');
  });
});
