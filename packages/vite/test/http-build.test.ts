/**
 * SDD-56 in a real `vite build` and `vite preview`, in the model of SDD-60: each route and
 * component declares its server in a `.fudapi` beside it, `src/server` implements it with
 * `.handle`, and the halves of a middleware live in `src/server` and `src/browser`.
 *
 * - Criteria 7 and 8: the client output carries no line of a handler, nor what only a handler
 *   imports, nor anything of a server half — a middleware whose server half imports
 *   `node:crypto` builds for the client without it.
 * - BUG-47 criterion 3: nor a server module with an effect on load that only a server half used.
 * - Criterion 36: a component's function, used from two pages, is one URL by its `<id>`.
 * - Criterion 38: `vite preview` serves the functions from `.fudic/edge/functions.mjs`, with
 *   criteria 21, 23 and 35 repeated against it; and the error pages of §4.8.
 * - Criterion 37: a `load` that throws for a path of `paths` fails the build, naming both.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { framed } from './helpers/frames.js';
import { build, preview, type PreviewServer } from 'vite';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type AddressInfo } from 'node:net';
import { get } from 'node:http';
import { fudic } from '../src/index.js';
import { binInit, binProblem, binValue, type Ty } from './helpers/fud-bin.js';
import { httpAlias, writeHttpTypecheckConfig } from './helpers/http-project.js';

/** The package `@fudic/http`: its `fudapi/`, its compiled halves and its `dist`. */
const HTTP_PACKAGE = fileURLToPath(new URL('../../http', import.meta.url));

const USERS = `import { Service } from '@fudic/di';

export class Users {
  readonly list: string[] = ['ana', 'luis'];
  all(): string[] { return this.list; }
  find(q: string): string[] { return ['USERS_SERVICE_MARK', ...this.list].filter((n) => n.includes(q)); }
}
Service(Users);
`;

/**
 * The global chain (SDD-60 §3.5). `csrf` is `@fudic/http`'s, read off the `fudapi/` of a direct
 * dependency: the project lists it and carries it in `node_modules`, as an install leaves it.
 */
const HTTP = `chain
  use csrf
`;

/**
 * A server service with an effect on load: `Service(Tokens)` keeps Rollup from dropping the
 * module even when nothing reads `Tokens` (BUG-47 §2.1).
 */
const TOKENS = `import { Service } from '@fudic/di';

const USERS_TABLE: Record<string, string> = { 'TOKENS_TABLE_MARK': 'ana' };

export class Tokens {
  verify(token: string): string {
    const user = USERS_TABLE[token];
    if (user === undefined) throw new Error('token desconocido');
    return user;
  }
}
Service(Tokens);
`;

/** A middleware with two halves. */
const AUTH_API = `middleware auth
  client
  server
`;

const AUTH_CLIENT = `import { auth } from 'fudic:middlewares/auth';

auth.client((ctx, next) => {
  ctx.headers.set('x-user', 'CLIENT_HALF_MARK');
  return next(ctx);
});
`;

/** Its server half reads a node builtin and a server service: what must never reach the client. */
const AUTH_SERVER = `import { createHash } from 'node:crypto';
import { auth } from 'fudic:middlewares/auth';
import { Tokens } from '../services/tokens';

auth.server((ctx, next) => {
  const digest = createHash('sha256').update('SERVER_HALF_MARK').digest('hex');
  ctx.response.headers.set('x-digest', digest.slice(0, 8));
  ctx.response.headers.set('x-token-user', new Tokens().verify('TOKENS_TABLE_MARK'));
  return next(ctx);
});
`;

const USUARIOS_API = `load
  count  i32

get search
  use auth
  q  str
  -> str[]

delete remove
`;

/** Every page links a layout (SDD-88): the smallest one, which adds nothing to the body. */
const LAYOUT = `<!DOCTYPE html>
<html>
<head>@RenderHead()</head>
<body>@RenderBody()</body>
</html>
`;

const USUARIOS = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="server" href="./usuarios.fudapi">
<link rel="component" href="../components/user-form.fud">
@code {
  import { signal } from '@fudic/core';
  const clicks = signal(0);
  function find(): void {
    clicks.set(clicks() + 1);
    void search({ q: 'a' });
  }
}
<head><title>Usuarios</title></head>
<p>usuarios: @data.count</p><button @click=@find>buscar @clicks()</button><user-form></user-form>
`;

const USUARIOS_SERVER = `import { inject } from '@fudic/di';
import { notFound } from '@fudic/http';
import { load, search, remove } from 'fudic:routes/usuarios';
import { Users } from '../users';

load.handle(async () => ({ count: inject(Users).all().length }));
search.handle((ctx) => {
  const mark = 'HANDLE_BODY_MARK';
  return inject(Users).find(ctx.args.q).filter((n) => n !== mark);
});
remove.handle(() => {
  throw notFound('gone');
});
`;

/** The root route, with a function and a client half: its `<id>` is `routes/index`. */
const INDEX_API = `get hola
  -> str
`;

const INDEX = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="server" href="./index.fudapi">
@code {
  import { signal } from '@fudic/core';
  const n = signal(0);
  function bump(): void {
    n.set(n() + 1);
    void hola();
  }
}
<head><title>Inicio</title></head>
<button @click=@bump>@n()</button>
`;

const INDEX_SERVER = `import { hola } from 'fudic:routes/index';

hola.handle(() => 'ROOT_HANDLE_MARK');
`;

const OTRA = `<link rel="layout" href="../layouts/_layout.fud">
<link rel="component" href="../components/user-form.fud">
<head><title>Otra</title></head>
<user-form></user-form>
`;

const USER_FORM_API = `put save
  -> Saved

type Saved
  from   str
  count  i32
`;

const USER_FORM = `<link rel="server" href="./user-form.fudapi">

@code {
  import { signal } from '@fudic/core';
  const sent = signal(0);
  function go(): void {
    sent.set(sent() + 1);
    void save();
  }
}
<user-form>
  <template shadowrootmode="open"><button @click=@go>guardar</button></template>
</user-form>
`;

const USER_FORM_SERVER = `import { inject } from '@fudic/di';
import { save } from 'fudic:components/user-form';
import { Users } from '../users';

save.handle(() => ({ from: 'COMPONENT_HANDLE_MARK', count: inject(Users).all().length }));
`;

/** A route whose `load` throws: its page, its `.fudapi` and its handler. */
const throwing = (name: string, body: string): Record<string, string> => ({
  [`src/routes/${name}.fud`]: `<link rel="layout" href="../layouts/_layout.fud">
<link rel="server" href="./${name}.fudapi">
<head><title>x</title></head>
<p>@data.n</p>
`,
  [`src/routes/${name}.fudapi`]: 'load\n  n  i32\n',
  [`src/server/${name}.ts`]: `import { notFound, redirect } from '@fudic/http';
import { load } from 'fudic:routes/${name}';

load.handle(async (): Promise<{ n: number }> => {
  ${body}
});
`,
});

/** `data` is cast: nothing types `_error.fud`'s data yet (reported, not in any task). */
const ERROR_PAGE = `<link rel="layout" href="../layouts/_layout.fud">
<head><title>Error</title></head>
<h1>status @data.status</h1><p>@data.title</p><p>detail: [@data.detail]</p><p>path: [@data.path]</p><p>back: [@data.back]</p>
`;

/** The types of Node, as a real app has them: the typecheck reads `src/server` (SDD-60 §4.6). */
const NODE_TYPES = fileURLToPath(new URL('../node_modules/@types', import.meta.url));

/**
 * `verbatimModuleSyntax`, as `examples/basic` and any strict project: without it a TS strip
 * elides an import left unused on its own, and BUG-47 §2.1 could never be seen here.
 */
function project(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), 'fudic-http-build-'));
  writeHttpTypecheckConfig(root, {
    module: 'esnext',
    moduleResolution: 'bundler',
    verbatimModuleSyntax: true,
    typeRoots: [NODE_TYPES],
    types: ['node'],
  });
  for (const [path, text] of Object.entries({ 'src/layouts/_layout.fud': LAYOUT, ...files })) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

/**
 * `@fudic/http` installed as a workspace links it (SDD-60 §3.10): the index reads its `fudapi/`,
 * the root loads its halves, and the Service Worker's link pass — which takes no alias — resolves
 * `@fudic/http/contract` through it.
 */
function installHttp(root: string): void {
  writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: { '@fudic/http': '0.0.0' } }));
  mkdirSync(join(root, 'node_modules', '@fudic'), { recursive: true });
  symlinkSync(HTTP_PACKAGE, join(root, 'node_modules', '@fudic', 'http'), 'junction');
}

const config = (root: string) => ({
  root,
  logLevel: 'silent' as const,
  resolve: { alias: httpAlias },
  plugins: [fudic()],
  build: { minify: false },
  preview: { port: 0 },
});

/** Every file under `dir`, recursively, with its text. */
function filesUnder(dir: string): { path: string; text: string }[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [{ path, text: readFileSync(path, 'utf8') }];
  });
}

let root: string;
let server: PreviewServer;
let origin: string;

beforeAll(async () => {
  root = project({
    'src/users.ts': USERS,
    'src/http.fudapi': HTTP,
    'src/middlewares/auth.fudapi': AUTH_API,
    'src/browser/auth.ts': AUTH_CLIENT,
    'src/server/auth.ts': AUTH_SERVER,
    'src/services/tokens.ts': TOKENS,
    'src/routes/usuarios.fud': USUARIOS,
    'src/routes/usuarios.fudapi': USUARIOS_API,
    'src/server/usuarios.ts': USUARIOS_SERVER,
    'src/routes/otra.fud': OTRA,
    'src/routes/index.fud': INDEX,
    'src/routes/index.fudapi': INDEX_API,
    'src/server/index.ts': INDEX_SERVER,
    'src/components/user-form.fud': USER_FORM,
    'src/components/user-form.fudapi': USER_FORM_API,
    'src/server/user-form.ts': USER_FORM_SERVER,
    ...throwing('missing', "throw notFound('no está');"),
    ...throwing('go', "throw redirect('/login');"),
    ...throwing('boom', "throw new Error('secreto');"),
    'src/routes/_error.fud': ERROR_PAGE,
    'sw.json': JSON.stringify({ shell: [] }),
    'fudic.json': JSON.stringify({ id: 'test' }),
  });
  installHttp(root);
  await build(config(root));
  server = await preview(config(root));
  origin = `http://localhost:${(server.httpServer.address() as AddressInfo).port}`;
}, 240000);

afterAll(async () => {
  await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
});

describe('criteria 7 and 8: the client output', () => {
  const client = () =>
    filesUnder(join(root, 'dist')).filter((f) => f.path.endsWith('.js') || f.path.endsWith('.html'));

  it('the client stubs are there: the browser can call search and save', () => {
    const all = client().map((f) => f.text).join('\n');
    // A stub is its `<id>` and its name: the call is `/_fudic/fn/<id>/<name>` (SDD-60 §3.11).
    expect(all).toMatch(/id: "routes\/usuarios",\s*name: "search"/u);
    expect(all).toMatch(/id: "components\/user-form",\s*name: "save"/u);
    expect(all).toContain('CLIENT_HALF_MARK');
    // The root route's function hangs from its own `<id>`, `routes/index`.
    expect(all).toMatch(/id: "routes\/index",\s*name: "hola"/u);
    expect(all).not.toContain('ROOT_HANDLE_MARK');
  });

  it('carries nothing of a handler, nor what only a handler imports, nor any server half', () => {
    for (const file of client()) {
      for (const mark of ['HANDLE_BODY_MARK', 'COMPONENT_HANDLE_MARK', 'USERS_SERVICE_MARK', 'SERVER_HALF_MARK']) {
        expect(file.text, `${mark} in ${file.path}`).not.toContain(mark);
      }
    }
  });

  it('criterion 8: the middleware builds for the client without node:crypto', () => {
    for (const file of client()) {
      expect(file.text, file.path).not.toContain('node:crypto');
      expect(file.text, file.path).not.toContain('createHash');
    }
  });

  it('BUG-47 criterion 3: nothing of a server module with an effect on load, reached only from a server half', () => {
    for (const file of client()) {
      for (const mark of ['TOKENS_TABLE_MARK', 'token desconocido', 'USERS_TABLE', 'class Tokens', 'Service(Tokens)']) {
        expect(file.text, `${mark} in ${file.path}`).not.toContain(mark);
      }
    }
  });

  it('the server side keeps all of it: .fudic/edge/functions.mjs and its chunks', () => {
    expect(existsSync(join(root, '.fudic', 'edge', 'functions.mjs'))).toBe(true);
    const edge = filesUnder(join(root, '.fudic', 'edge')).map((f) => f.text).join('\n');
    expect(edge).toContain('HANDLE_BODY_MARK');
    expect(edge).toContain('SERVER_HALF_MARK');
    expect(edge).toContain('node:crypto');
    expect(edge).toContain('token desconocido');
  });
});

describe('criterion 38: vite preview serves the functions from functions.mjs', () => {
  const call = (path: string, init: RequestInit = {}) =>
    fetch(`${origin}/_fudic/fn${path}`, { ...init, headers: { 'x-fudic-csrf': '1', ...(init.headers as Record<string, string>) } });
  /** The canonical texts of SDD-67 §4.3 of these functions: the signatures their page sends. */
  const SEARCH = 'route()|query()|body(q:str)|->str[]';
  const REMOVE = 'route()|query()|body()|->';
  const SAVE = 'route()|query()|body()|->{from:str,count:i32}';
  const HOLA = 'route()|query()|body()|->str';
  const SAVED: Ty = { fields: () => ({ from: 'str', count: 'i32' }) };

  it('functions.mjs exports the handler and the table', async () => {
    const mod = (await import(join(root, '.fudic', 'edge', 'functions.mjs').replace(/\\/gu, '/').replace(/^(?=[A-Za-z]:)/u, 'file:///'))) as {
      functions: { url: string; method: string }[];
      handle: (r: Request) => Promise<Response | null>;
    };
    // What an adapter does with it: a Request in, a Response out, in plain Node.
    const res = await mod.handle(
      new Request('http://x/_fudic/fn/components/user-form/save', binInit(SAVE, {}, {}, { method: 'PUT', headers: { 'x-fudic-csrf': '1' } })),
    );
    expect(res!.status).toBe(200);
    expect(await mod.handle(new Request('http://x/usuarios'))).toBeNull();
    expect(mod.functions.map((f) => [f.url, f.method]).sort()).toEqual([
      ['/_fudic/fn/components/user-form/save', 'PUT'],
      ['/_fudic/fn/routes/index/hola', 'GET'],
      ['/_fudic/fn/routes/usuarios/remove', 'DELETE'],
      ['/_fudic/fn/routes/usuarios/search', 'GET'],
    ]);
  });

  it('criterion 21: GET search?q=… returns what handle returned, through the server half of auth', async () => {
    const res = await call('/routes/usuarios/search?q=an', binInit(SEARCH));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/fud+bin');
    expect(await binValue(res, { list: 'str' })).toEqual(['ana']);
    expect(res.headers.get('x-digest')).toMatch(/^[0-9a-f]{8}$/u);
    expect(res.headers.get('x-token-user')).toBe('ana');
  });

  it('criterion 23: a 404 thrown in handle is a problem', async () => {
    const res = await call('/routes/usuarios/remove', binInit(REMOVE, {}, {}, { method: 'DELETE' }));
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toBe('application/problem+fud');
    expect(await binProblem(res)).toEqual({ status: 404, title: 'Not Found', detail: 'gone' });
  });

  it('criterion 35: csrf from src/http.fudapi', async () => {
    const save = (headers: Record<string, string> = {}) => binInit(SAVE, {}, {}, { method: 'PUT', headers });
    expect((await fetch(`${origin}/_fudic/fn/components/user-form/save`, save())).status).toBe(403);
    expect((await call('/components/user-form/save', save({ 'sec-fetch-site': 'cross-site' }))).status).toBe(403);
    expect((await call('/components/user-form/save', save({ origin: 'https://evil.test' }))).status).toBe(403);
    expect((await fetch(`${origin}/_fudic/fn/routes/usuarios/search?q=l`, binInit(SEARCH))).status).toBe(200);
  });

  it('criterion 36: the component function, one URL by its <id>, inject from the request root', async () => {
    const res = await call('/components/user-form/save', binInit(SAVE, {}, {}, { method: 'PUT' }));
    expect(await binValue(res, SAVED)).toEqual({ from: 'COMPONENT_HANDLE_MARK', count: 2 });
  });

  it('the root route function answers at /_fudic/fn/routes/index/hola', async () => {
    expect(await binValue(await call('/routes/index/hola', binInit(HOLA)), 'str')).toBe('ROOT_HANDLE_MARK');
  });

  it('a path that is no function is 404, and what is not under /_fudic/fn goes on', async () => {
    expect((await call('/routes/nada/x')).status).toBe(404);
  });
});

describe('§4.8 in preview', () => {
  const page = (path: string) => fetch(`${origin}${path}`, { headers: { accept: 'text/html' }, redirect: 'manual' });

  it('a page whose load works renders', async () => {
    const res = await page('/usuarios');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('usuarios: 2');
  });

  it('criterion 27: notFound paints _error.fud with 404', async () => {
    const res = await page('/missing');
    expect(res.status).toBe(404);
    expect(await res.text()).toContain('status 404');
  });

  it('criterion 28: redirect is 303 with Location', async () => {
    const res = await page('/go');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/login');
  });

  it('anything else is a 500, without its message', async () => {
    const res = await page('/boom');
    expect(res.status).toBe(500);
    const html = await res.text();
    expect(html).toContain('status 500');
    expect(html).not.toContain('secreto');
  });

  it('criterion 29: /_fudic/error/500 paints _error.fud; a non-error status is not one', async () => {
    const res = await page('/_fudic/error/500');
    expect(res.status).toBe(500);
    expect(await res.text()).toContain('status 500');
    expect((await page('/_fudic/error/204')).status).toBe(404);
  });

  it('criterion 14: nothing of the query of /_fudic/error/401 reaches the page', async () => {
    const res = await page('/_fudic/error/401?detail=Llama+al+900');
    expect(res.status).toBe(401);
    const html = await res.text();
    expect(html).toContain('status 401');
    expect(html).toContain('detail: []');
    expect(html).not.toContain('900');
  });

  it('criteria 12–13: the path and the way back, from the Referer of this origin only', async () => {
    const refered = (path: string, referer: string) =>
      fetch(`${origin}${path}`, { headers: { accept: 'text/html', referer }, redirect: 'manual' });
    const call = await (await refered('/_fudic/error/401', `${origin}/usuarios?p=2`)).text();
    expect(call).toContain('path: [/usuarios]');
    expect(call).toContain('back: [/usuarios?p=2]');
    const load = await (await refered('/missing', `${origin}/usuarios`)).text();
    expect(load).toContain('path: [/missing]');
    expect(load).toContain('back: [/usuarios]');
    expect(await (await refered('/missing', 'https://evil.com/usuarios')).text()).toContain('back: []');
  });

  it('no route: _error.fud as a 404, and every page states its Referrer-Policy (SDD-73 §4.3)', async () => {
    const res = await page('/test');
    expect(res.status).toBe(404);
    expect(await res.text()).toContain('path: [/test]');
    // A file nobody has, or a POST, is a plain 404.
    expect(await (await fetch(`${origin}/nada.png`)).text()).not.toContain('path:');
    const post = await fetch(`${origin}/test`, { method: 'POST', headers: { accept: 'text/html' } });
    expect(await post.text()).not.toContain('path:');
    // A request with no `accept` at all (`fetch` always sends one) to a path with no extension is
    // the app's error page, not the host's plain 404 (finding 80).
    const bare = await new Promise<string>((resolve, reject) => {
      get(`${origin}/test`, (r) => {
        let body = '';
        r.on('data', (c: Buffer) => (body += c.toString()));
        r.on('end', () => resolve(body));
      }).on('error', reject);
    });
    expect(bare).toContain('path: [/test]');
    for (const path of ['/usuarios', '/missing', '/_fudic/error/401', '/test']) {
      expect((await page(path)).headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    }
  });

  it('the data endpoint answers the status of what load threw', async () => {
    const ok = await fetch(`${origin}/_fudic/data/usuarios`);
    expect(ok.headers.get('content-type')).toBe('application/fud+frames');
    expect(await framed(ok, { fields: { count: 'i32' } })).toEqual({ data: { count: 2 } });
    // A route that resolves nothing has no endpoint: nobody asks it for frames (SDD-70 §3.7).
    expect((await fetch(`${origin}/_fudic/data/otra`)).status).toBe(404);
    const missing = await fetch(`${origin}/_fudic/data/missing`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get('content-type')).toBe('application/problem+json');
    const go = await fetch(`${origin}/_fudic/data/go`);
    expect(go.status).toBe(303);
    expect(await go.json()).toEqual({ status: 303, title: 'Redirect', location: '/login' });
    const boom = await fetch(`${origin}/_fudic/data/boom`);
    expect(boom.status).toBe(500);
    expect(await boom.text()).not.toContain('secreto');
  });
});

describe('without _error.fud', () => {
  let bare: PreviewServer;
  let bareOrigin: string;

  beforeAll(async () => {
    const r = project({
      ...throwing('missing', "throw notFound('no está');"),
      'sw.json': JSON.stringify({ shell: [] }),
      'fudic.json': JSON.stringify({ id: 'bare' }),
    });
    await build(config(r));
    bare = await preview(config(r));
    bareOrigin = `http://localhost:${(bare.httpServer.address() as AddressInfo).port}`;
  }, 240000);

  afterAll(async () => {
    await new Promise<void>((resolve) => bare.httpServer.close(() => resolve()));
  });

  it('criterion 27: the minimal page with the 404', async () => {
    const res = await fetch(`${bareOrigin}/missing`, { headers: { accept: 'text/html' } });
    expect(res.status).toBe(404);
    const html = await res.text();
    expect(html).toContain('<h1>404</h1>');
    expect(html).toContain('Not Found');
  });

  it('no functions.mjs without functions, and /_fudic/fn goes on to a 404', async () => {
    const res = await fetch(`${bareOrigin}/_fudic/fn/routes/missing/x`);
    expect(res.status).toBe(404);
  });
});

describe('criterion 37: the prerender of a path that throws', () => {
  it('fails the build naming the URL and the status', async () => {
    const r = project({
      'src/routes/blog/[slug].fud': `<link rel="layout" href="../../layouts/_layout.fud">
<link rel="server" href="./[slug].fudapi">
<head><title>Blog</title></head>
<h1>@data.slug</h1>
`,
      'src/routes/blog/[slug].fudapi': 'load\n  slug  str\n\npaths\n',
      'src/server/blog.ts': `import { notFound } from '@fudic/http';
import { load, paths } from 'fudic:routes/blog/[slug]';

paths.handle(() => ['a', 'b']);
load.handle(async (ctx) => {
  if (ctx.params.slug === 'b') throw notFound();
  return { slug: ctx.params.slug };
});
`,
    });
    await expect(build({ ...config(r), build: { minify: false, write: false } })).rejects.toThrow(
      /FUD0620[\s\S]*\/blog\/b answered 404 Not Found/u,
    );
  }, 240000);

  it('a redirect for a path names its location', async () => {
    const r = project({
      'src/routes/old/[slug].fud': `<link rel="layout" href="../../layouts/_layout.fud">
<link rel="server" href="./[slug].fudapi">
<head><title>Old</title></head>
<h1>@data.n</h1>
`,
      'src/routes/old/[slug].fudapi': 'load\n  n  i32\n\npaths\n',
      'src/server/old.ts': `import { redirect } from '@fudic/http';
import { load, paths } from 'fudic:routes/old/[slug]';

paths.handle(() => ['a']);
load.handle(async (): Promise<{ n: number }> => {
  throw redirect('/new');
});
`,
    });
    await expect(build({ ...config(r), build: { minify: false, write: false } })).rejects.toThrow(
      /\/old\/a answered 303 → \/new/u,
    );
  }, 240000);
});
