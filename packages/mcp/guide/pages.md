# pages

Routes, layouts, a page's data (`load`), calling the server from a page, error pages and the session.

## Routes come from the file system

| File | URL |
|---|---|
| `src/routes/index.fud` · `about.fud` · `blog/index.fud` | `/` · `/about` · `/blog` |
| `src/routes/blog/[slug].fud` | `/blog/:slug`, read on the server as `ctx.params.slug` |
| `src/routes/_error.fud` | none: the error page |

- A parameter is `[name]`; static segments win over it. A layout or component under
  `src/routes` is not a route.
- A **route** starts with `<link rel="layout" href="…">` and writes no `<!DOCTYPE>`, `<html>` or
  `<body>`: an optional `<head>` fragment (its `<title>`), `@section`s and markup, in this order:
  `<link rel="layout">`, `<link rel="component">` and `<link rel="server">`, `@code`, `<head>`,
  the rest (`FUD0421`). Every page links a layout: a file that starts with `<!DOCTYPE html>` is a
  layout, never a page, and one with no hole (`@RenderBody()`…) is `FUD1580`.
- `fudic_generate { kind: "page" }`, given the URL (`/products`, `blog/:slug`), writes the
  route linked to the nearest `_layout.fud` (up from the page, then `src/layouts/_layout.fud`),
  one empty `@section` per section of that layout and a unit test; with no layout to link it
  refuses (`FUD1582`): create one with `fudic_generate { kind: "layout", name: "_layout" }`.
  `fudic_generate { kind: "api" }` then adds the `.fudapi` with a `load` and its handler.

## Layouts

A whole document with holes, in `src/layouts`. `fudic_generate { kind: "layout" }` writes one.

```fud path=src/layouts/_layout.fud
<!DOCTYPE html>
<html lang="en">
  <head>
    @code {
      const { area = "Shop" } = props<{ area?: string }>();
    }
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta property="article:section" content=@area>
    @* Keep this line: fudic puts its scripts here. *@
    <script type="module" src="fudic:runtime"></script>
    @RenderHead()
  </head>
  <body>
    @RenderSection(nav)
    <main>@RenderBody()</main>
  </body>
</html>
```

- `@RenderBody()`: the route's markup, exactly once (`FUD0423`, `FUD0424`). `@RenderHead()`:
  the route's `<head>`, inside `<head>` (`FUD0431`; missing, `FUD0425`).
- `@RenderSection(name)`: filled by `@section name { … }`, else empty; with `required: true` it
  must be filled (`FUD0890`). A `@section` the layout does not render is `FUD0429`.
- Keep the `fudic:runtime` script: without it a page never reacts to a click. A layout never
  links another layout (`FUD0439`) nor a `.fudapi` (`FUD1112`).
- Props: declared in a `@code` inside `<head>` holding only `props<…>()` and lifecycle hooks
  (`FUD0700`; see Lifecycle of a route), read only in the head, never in `<body>` (`FUD0704`). A route resolves them in `layout` of its `.fudapi`;
  a prop with no default that the route leaves out is `FUD0702`.

## `load`: the data of a page

`load` is declared in the `.fudapi` beside the route (same folder, same name; elsewhere
`FUD1090`), implemented in `src/server`, and read in the view as `data`. The route links it
with `<link rel="server" href="./x.fudapi">`. It runs on the server only. Its line is
`load [ssg|ssr|sw] [ttl <dur>] [<policy>] [page never|persist [<dur>]] [buffer <bytes>]`.

| Mode | What happens |
|---|---|
| `ssg` | The build runs `load` and writes the HTML. With parameters it needs `paths` (`FUD0398`). |
| `ssr` | The server renders it on every request. Write it for anything that depends on who asks. |
| `sw` | The Service Worker renders it, with its data from an endpoint fudic generates. |
| none written | No parameters: `sw` (a page with no `load` is `ssg`). Parameters: `ssg` with `paths`, values it does not list rendered on demand; `sw` without. `ssr` is never inferred. |

- No `sw.json` at the project root (`fudic new` writes one only with `--sw`; `fudic g sw` adds it later): no Service Worker,
  and the server serves every page.
- `ttl 5m` (`s`, `m`, `h`, `d`) and a policy (`cache-first`, `network-first`,
  `stale-while-revalidate`, `network-only`): how the Service Worker keeps the data. `page
  persist [<dur>]` keeps the rendered HTML of an `sw` page too (default `never`).
- `buffer`: bytes the page stream holds before sending; `0` sends every piece at once, `16k`
  groups up to 16384, default 8192 (`FUD1325`). A bad option is `FUD1074`.
- `form <name>` under `load`: the page arrives with that form filled. The handler returns its value
  by the form's name, `{ personForm: person }`: every field but the files; one the form has no field
  for is left out. The page and its components bind `control=@personForm.name` and write nothing
  else. When `load` returns something else, give it to the form at the top level of the page's
  `@code`: `personForm.$set(data.person)`, or `$patch` with some fields. The server runs that line
  too. Both ways the fields are in the HTML, `$reset()` goes back to them, and each request has its
  own; a password is not painted.
- `load` takes `use` / `skip`, never `fails` (`FUD1360`). A `load` that throws `notFound()` or
  `forbidden()` answers with that status and paints `_error.fud`; `redirect("/")` redirects.

```fudapi path=src/routes/blog/[slug].fudapi
# Prerendered once per slug that paths gives; another slug is rendered on demand.
load
  title  str
  body   str

# Every slug the build prerenders.
paths

# The props of _layout.fud, resolved after load.
layout
```

```ts path=src/server/routes/blog/[slug].ts
import { notFound } from '@fudic/http';
import { layout, load, paths } from 'fudic:routes/blog/[slug]';

const posts = [{ slug: 'hello', title: 'Hello', body: 'The first post.' }];

load.handle((ctx) => {
  const post = posts.find((p) => p.slug === ctx.params.slug);
  if (post === undefined) throw notFound(`There is no post called "${ctx.params.slug}".`);
  return { title: post.title, body: post.body };
});

paths.handle(() => posts.map((p) => p.slug));

layout.handle(() => ({ area: 'Blog' }));
```

```fud path=src/routes/blog/[slug].fud
<link rel="layout" href="../../layouts/_layout.fud">
<link rel="server" href="./[slug].fudapi">

<head>
  <title>@data.title</title>
</head>

<h1>@data.title</h1>
<p>@data.body</p>
```

`paths` returns the values of the route's parameter and exists only on a route with parameters
(`FUD1091`). The `layout` handler receives `(ctx, data)`, `data` being what `load` returned.

## `later` fields and `@await … @catch`

A `load` field ending in `later` is a promise the handler returns unawaited: the page goes out
without it and the view paints it inside `@await data.<field>`. Only fields of `load` (`FUD1324`).

```fudapi path=src/routes/dashboard.fudapi
# The title comes with the first byte; each later field when its promise settles.
load ssr
  title    str
  summary  Summary  later
  alerts   str  later

type Summary
  total   i32
  active  i32
```

```ts path=src/server/routes/dashboard.ts
import { notFound } from '@fudic/http';
import { load } from 'fudic:routes/dashboard';

const after = <T>(ms: number, value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), ms));

load.handle(() => ({
  title: 'Dashboard',
  summary: after(2000, { total: 12, active: 9 }),
  alerts: after(3000, null).then(() => {
    throw notFound('the alerts service does not answer');
  }),
}));
```

```fud path=src/routes/dashboard.fud
<link rel="layout" href="../layouts/_layout.fud">
<link rel="server" href="./dashboard.fudapi">

<h1>@data.title</h1>

@await data.summary {
  <p>@data.summary.active of @data.summary.total are active.</p>
}

@await data.alerts {
  <p>@data.alerts</p>
} @catch (e) {
  <p>Could not load the alerts (@e.status @e.title).</p>
}
```

- Inside `@await` the field is the value; read elsewhere (`<p>@data.summary.total</p>` outside
  the block) it is `FUD1321`. `@await` on anything but a `later` field of `data` is `FUD1320`.
- Only in the body of a route, or a `@section`; never in `<head>`, a component
  or a layout (`FUD1322`): pass the resolved value to a component as a prop.
- `@catch (e)` is optional, right after the brace (`FUD1323`); `e` has `status` and `title`. No
  loading branch. Each `@await` waits for the one before it: put slow ones last.
- Whether the page exists is decided in `load` before it returns: after the first byte, `200`.

## Error pages

`_error.fud` has no URL and no `load`. It paints when a `load` throws, when no route matches,
and when a call fails and the `error-pages` middleware (topic fudapi) sends the browser there.
Its `data` is `ErrorPage` of `@fudic/http`: `status`, `title`, `path`, `home`, and `detail` and
`back` when known. `home` (the app's home) and `back` (where the user came from, when it is of
this app) already carry the app's `base`: write them as they are in an `href`, never `"/"`.

```fud path=src/routes/_error.fud
<link rel="layout" href="../layouts/_layout.fud">

<head>
  <title>Error @data.status</title>
</head>

<h1>@data.status · @data.title</h1>
@if (data.detail !== undefined) {
  <p>@data.detail</p>
}
@if (data.back !== undefined) {
  <p><a href=@data.back>Back</a></p>
} @else {
  <p><a href=@data.home>Home</a></p>
}
```

A library can have one error page, `src/_error.fud`, shared by its apps: every app that depends
on it (directly or through another library) and has no `_error.fud` of its own paints its errors
with it, writing nothing. The app's own always wins. Two libraries of the chain with one and none
in the app is `FUD1570`: write the app's. Create it with `fudic_generate { kind: "error-page" }`
(in an app or a library), and `fudic_status` says which one each app uses (`project.errorPage`).

```fud path=src/_error.fud
<link rel="layout" href="./layouts/_layout.fud">

<head>
  <title>@data.status · @data.title</title>
</head>

<h1>@data.status · @data.title</h1>
@if (data.back !== undefined) {
  <p><a href=@data.back>Back</a></p>
} @else {
  <p><a href=@data.home>Home</a></p>
}
```

The error page is a page: it links the same layout as the other pages of the app, so an error
keeps the app's header, footer and styles. A library's links a layout of the library
(`./layouts/_layout.fud`), the only one it reaches from its folder in every app; an app that
wants its errors to look like its pages uses that layout in its routes too, or writes its own
`_error.fud`. An `_error.fud` that links no layout is `FUD1581`, and the app paints its errors
with a minimal built-in page until it does. A layout with props the error page must give
resolves them in `layout` of `_error.fudapi`, whose handler gets the error as `data` (a prop with
no default left out is `FUD0702`):

```fudapi path=src/routes/_error.fudapi
# The props of the layout, from the error being painted.
layout
```

```ts path=src/server/routes/_error.ts
import { layout } from 'fudic:routes/_error';

layout.handle((ctx, data) => ({ area: `Error ${data.status}` }));
```

## Calling the server: `task`

The functions of a linked `.fudapi` are in the `@code` and the view by name, unimported:
`await login({ user })`. `task` of `@fudic/core` adds state, cancellation and order.

```fudapi path=src/routes/products.fudapi
# Per request: the list changes, and `session` is read from the session cookie.
load ssr
  products  Product[]
  session   str?

# Sets the session cookie; the page asks for its data again, which says who is in.
post login
  invalidates /products
  user  str

get search
  q  str
    max-length 80
  -> Product[]

# A 409 is the page's to paint: `catches` keeps it here.
put save
  catches 409
  fails locked 409 "That product is locked."
  id      i32
  active  bool

type Product
  id      i32
  name    str
  active  bool
```

```ts path=src/server/routes/products.ts
import { setCookie } from '@fudic/http';
import { load, login, save, SaveFails, search, type Product } from 'fudic:routes/products';

let products: readonly Product[] = [{ id: 1, name: 'Coffee', active: true }];

load.handle((ctx) => {
  const session = ctx.cookies.get('sid');
  return { products, ...(session !== undefined ? { session } : {}) };
});

login.handle((ctx) => setCookie(ctx, 'sid', ctx.args.user));

search.handle((ctx) => products.filter((p) => p.name.includes(ctx.args.q)));

save.handle((ctx) => {
  if (ctx.args.id === 1 && !ctx.args.active) throw SaveFails.locked();
  products = products.map((p) => (p.id === ctx.args.id ? { ...p, active: ctx.args.active } : p));
});
```

```fud path=src/routes/products.fud
<link rel="layout" href="../layouts/_layout.fud">
<link rel="server" href="./products.fudapi">

@code {
  import { signal, task } from "@fudic/core";

  const text = signal("");
  const found = task(search, () => ({ q: text() }), { initial: [] });
  const saving = task(save);

  function edit(e: Event) {
    text.set((e.target as HTMLInputElement).value);
  }

  async function turnOff() {
    const result = await saving.run({ id: 1, active: false });
    if (result.ok) text.set("");
  }

  async function signIn() {
    await login({ user: "ana" });
  }
}

<h1>Products</h1>
<p>Signed in: @(data.session === undefined ? "nobody" : data.session)</p>
<button @click=@signIn>Sign in as Ana</button>
<button @click=@turnOff>Turn Coffee off</button>
<ul>
  @foreach (const p of data.products) key (p.id) {
    <li>@p.name</li>
  }
</ul>
<input type="search" aria-label="Search" @input=@edit>
<span role="status">@(found.pending() ? "Searching…" : "")</span>
@foreach (const p of found.value()) key (p.id) {
  <p>Found: @p.name</p>
}
@if (saving.message() !== "") {
  <p role="alert">@saving.message()</p>
}
```

`task(fn, source?, { initial?, mode? })` takes the function, not a call:

- With `source` it calls on each change of the signals `source` reads; without, only on
  `run(args)`. Never on creation (and never on the server): the first data is `load`'s, via `initial`.
- A `get` keeps the latest call, aborting the one in flight; other verbs queue. `mode: "latest"
  | "queue"` overrides it.
- Tracked reads: `value()` (last answer, or `initial`), `state()` (`idle`, `pending`, `done`,
  `failed`, `cancelled`), `pending()`, `error()`, `message()` (the text of `error()`, or `""`).
- `run(args)` never rejects: `{ ok: true, value }`, `{ ok: false, status: "failed", error }` or
  `{ ok: false, status: "cancelled" }`. `cancel()` aborts and drops what waits.
- A status in the function's `catches`, or a 422, reaches the caller (`error()`, `ok: false`).
  With `error-pages` in the chain any other failure navigates away (`_error.fud`, or its
  `routes`) and the task stays `pending`. A `fails` text is the `.fudapi`'s, in the page's locale.

## Lifecycle of a route

A route and its layout use the hooks of a component (`components#lifecycle`) at the top level of their `@code`, with `host` being the `<body>`. Not `beforeCreate` / `afterCreate`: they always come from the server (`FUD1561`). A layout's hooks, and the imports they read, run in the route's JavaScript, before the route's own. Their moments are the document's:

| Hook | When |
|---|---|
| `beforeHydrate` | before the route adopts the `<body>` |
| `afterHydrate` | after adopting and hooking up |
| `onConnect` | right after `afterHydrate`, and again on each `pageshow` that brings the page back from the back-forward cache |
| `onDisconnect` | on each `pagehide` |
| `onDispose` | on a `pagehide` after which the page will not come back, after `onDisconnect` |

The back-forward cache is to a page what a keyed move is to a component: it leaves and comes back without being destroyed, signals intact. fudic listens to `pagehide` and `pageshow` only, never `unload` (which takes the page out of that cache), and only in a route that uses `onConnect`, `onDisconnect` or `onDispose`. A route (or its layout) with `beforeHydrate`, `afterHydrate` or `onConnect` hydrates at load, as one with a top-level `effect` does; otherwise it hydrates on its first gesture.

The browser waits for no promise on `pagehide`: an IndexedDB transaction or a `fetch` started in `onDisconnect` may never finish, on a phone above all. Save what must not be lost when it changes (an `effect`), and keep `onDisconnect` as the last try:

```ts path=src/stores/cart.ts
import { signal } from "@fudic/core";

/** The items of the cart, shared by every page that imports them. */
export const items = signal<readonly string[]>([]);

function store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("shop", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("kv");
    open.onsuccess = () => resolve(open.result.transaction("kv", mode).objectStore("kv"));
    open.onerror = () => reject(open.error);
  });
}

/** What was saved under `key`, or an empty list. */
export async function readList(key: string): Promise<readonly string[]> {
  const kv = await store("readonly");
  return new Promise((resolve) => {
    const get = kv.get(key);
    get.onsuccess = () => resolve((get.result as readonly string[] | undefined) ?? []);
    get.onerror = () => resolve([]);
  });
}

/** Save `list` under `key`. */
export async function saveList(key: string, list: readonly string[]): Promise<void> {
  (await store("readwrite")).put(list, key);
}
```

```fud path=src/routes/cart.fud
<link rel="layout" href="../layouts/_layout.fud">

@code {
  import { effect } from "@fudic/core";
  import { items, readList, saveList } from "../stores/cart";

  let loaded = false;

  // Saved on every change, once read back.
  effect(() => {
    const now = items();
    if (loaded) void saveList("cart", now);
  });

  afterHydrate(async () => {
    items.set(await readList("cart"));
    loaded = true;
  });

  onDisconnect(() => {
    void saveList("cart", items());
  });
}

<head><title>Cart</title></head>
<p>Your cart is kept in this browser.</p>
```

```fud broken=FUD1561 path=src/routes/welcome.fud
<link rel="layout" href="../layouts/_layout.fud">

@code {
  afterCreate(() => {
    console.log("created");
  });
}

<p>Welcome</p>
```

## Repaint after a mutation

A page repaints only when its path is in the `invalidates` of the function it called (`login` in
`pages#calling-the-server-task`): the browser asks the server for `data` again, the page repaints (keyed rows, scroll and
focus kept, a `signal(data.x)` seeded again), and then the call resolves. Otherwise nothing
reloads: set your signals from what the call returned. A call that is not a `get` also drops
the Service Worker's data for the current page. Paths may be patterns: `invalidates /blog/:slug`.

## The session: a cookie

An `HttpOnly` cookie only server code writes, as `login` does in `pages#calling-the-server-task`; read it with
`ctx.cookies.get(name)` in a `load`, a handler or a middleware.

- `setCookie(ctx, name, value, options?)` writes `Path=/; HttpOnly; Secure; SameSite=Lax`;
  options `maxAge`, `expires`, `path`, `domain`, `sameSite`, `secure`, `httpOnly`,
  `partitioned`. `deleteCookie(ctx, name)` removes it. Both work in a `load` too, even right
  before a `throw`.
- Whether `Secure` goes is the server's to say, never the request's host: dev and preview over
  `http` leave it out (so a phone on the local network signs in), a deployed server puts it.
  A `__Host-` name always goes `Secure` with `Path=/` (with `domain` or another `path` it is a
  `TypeError`), a `__Secure-` one always `Secure`; browsers accept both on `http://localhost`.
- An answer that read the session (`ctx.cookies`, or the `cookie` or `authorization` header)
  goes out `Cache-Control: private, no-store` unless the handler set its own, and the Service
  Worker never keeps it: one user's cached page never reaches another.
- A prerendered page whose `load` or `layout` reads the session is `FUD1300`: write `load ssr`.

## Serving the app

`vite build` leaves `.fudic/edge/server.mjs`: the whole app — pages, their data, the redirect to
a locale, `_error.fud`, functions — as `Request` in, `Response` out, the same code dev and
preview run. On Node, with `@fudic/server`:

```js
import { createServer as listen } from 'node:http';
import { createServer } from '@fudic/server';
import { diskSpool, nodeApp, staticPages } from '@fudic/server/node';
import { config, createApp } from './.fudic/edge/server.mjs';

const app = createApp({ prerendered: staticPages('dist') });
const server = createServer(app, { ...config, spool: diskSpool, secret: process.env.FUDIC_SECRET });
listen(nodeApp(server, 'dist')).listen(3000);
```

- `nodeApp` serves the pages, then the files of `dist`, then `_error.fud` as a `404` for a
  navigation nothing answered. Mounted by hand the order is the same: `nodeMiddleware(server)`,
  `staticFiles(dir)`, and `nodeMiddleware(server, { notFound: true })` last.
- Options: `secureCookies` (default `true`), `trustProxy` (read `Forwarded` / `X-Forwarded-*`
  for the public URL, behind a proxy you trust; also `"serve": { "trustProxy": true }` in
  `fudic.json`), `secret` (signs the CSRF token), `uploads` and `spool` (where an upload waits
  while its handler runs: `diskSpool` writes it to a temporary file; the default is memory).
- `use csrf` checks a header of its own plus `Sec-Fetch-Site` and `Origin`. With a token as
  well, the function's chain says `use csrf` and under it `token true`: the browser fetches it
  from `/_fudic/csrf` against an `HttpOnly` cookie, and the server needs `FUDIC_SECRET`.

## Deploying: `fudic deploy`

Every prerendered page leaves the build finished: no nonce, its inline scripts and styles proved
by their hashes, and its own policy in a `<meta>` right behind `<meta charset>`:

```html
<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'sha256-…' 'unsafe-inline'; …">
```

So any file server serves `dist/` right, with no code. What a `<meta>` cannot carry —
`frame-ancestors`, `report-uri`, `sandbox` — and the rest of `page.headers` are the same for every
page: the host sends them as headers. That header also carries `script-src`, `object-src` and
`base-uri` with the hashes of every page of the app, so it is strict on its own; the browser
enforces both policies, and each page's `<meta>` keeps it to its own scripts. The server keeps only what is painted on each request:
`ssr` and `sw` routes, `_error.fud`, the functions. A page that cannot go without a nonce
(`'strict-dynamic'`, or a script of another origin the policy does not name) keeps it, and only the
server serves it.

`fudic add cloudflare` writes where the app goes, and installs its connector:

```json
{
  "id": "shop",
  "deploy": { "target": "cloudflare", "group": "shop" }
}
```

- `target`: `static` (`dist/` on any host, nothing to publish) or `cloudflare`. `group`: the apps
  of one group go out together, each under its Vite `base`; by default the app's `id`.
- `fudic build` also prepares each group and checks it; `fudic preview` serves it as its platform
  would; `fudic deploy` builds and publishes every group, `--project <app>` only that app's,
  `--dry-run` everything but the publishing.
- Publishing is the user's, with their own session of the platform: never run `fudic deploy` for
  them.
- Source maps go out only as `build.sourcemap` of `vite.config.ts` says, the framework's runtime
  under `/_fudic/` included: none by default; `true`, beside each file and named in it; `'hidden'`,
  beside it and not named (for an error reporter); `'inline'`, inside it. A map carries the whole
  source: with `true`, anyone can read it.

On Cloudflare a group is one Worker with static files: Cloudflare serves every file from its cache
(with its `ETag` and `304`, also on `workers.dev`) and calls the Worker for the rest. On the user's own
domain, zone features that rewrite HTML (Email Obfuscation, Automatic HTTPS Rewrites, Rocket Loader)
make Cloudflare drop the `ETag`: they go off in its zone, or "Respect Strong ETags" in a Cache Rule.

- `wrangler.jsonc` beside `fudic.json` (`wrangler.<group>.jsonc` at the workspace root for a group
  named apart) is the user's: routes, `vars`, their own bindings, `compatibility_date`. fudic writes
  `name`, `main`, `assets`, `upload_source_maps` (true only with `build.sourcemap`) and
  `FUDIC_UPLOADS` itself (`FUD1611`).
- Read settings and secrets with `process.env.X`: it works the same in Node and in the Worker.
  Other bindings with `import { env } from 'cloudflare:workers'`; in `fudic dev` and the tests it
  is Wrangler's simulation of the same file.
- Server code reads nothing from the disk while serving: a Worker has none. What it needs, it
  `import`s, and it goes in the build (`FUD1616` names the file and line that does not bundle).
- Uploads wait in R2 (`<group>-uploads`, created by `fudic deploy`); the handler gets a `File` that
  reads when used. The plan's limits go in `"deploy": { "cloudflare": { "limits": { "body": "100mb",
  "workerSize": "3mb", "files": 20000 } } }`, the free plans' by default (`FUD1613`, `FUD1617`,
  `FUD1618`).

## Translations, briefly

`"locales": ["en", "es"]` and `"site": "https://example.com"` in `fudic.json` build each page
per locale: the first at the root (`/about`), the others under their prefix (`/es/about`), with no
redirect; a link to the first is written `/en/about` or `/about`, both go to `/about`, and a
language's home is `/es`, without a trailing slash. `"prefixFirstLocale": true` prefixes the first
too, and `/` then redirects by `Accept-Language`. The first is the code's language unless
`sourceLocale` names another. Text nodes and
attributes like `title`, `alt` need no marking, nor `<meta name="description">`; a text inside a
value (a prop, an argument of `@render`, `@code`) goes in `t()`, which a `.fud` calls without
importing it: `.title=@t("About")` in the view, `t("About")` in `@code`. A `.ts` module imports
it from `@fudic/i18n`. A file that declares a `t` of its own keeps it. The `<meta>` of Open Graph
and Twitter are named in `fudic.json`: `"i18nMeta": { "text": ["og:title", "og:description"],
"url": ["og:url"] }` (`fudic add i18n` writes it); `url` ones take the language like a link. Do
not write `<link rel="canonical">`: fudic writes it per locale. `fudic translate` writes
`src/locales/<locale>/…json`, `.fudapi` texts included; fill in each `translation`.

Check with `fudic_check`. Related topics: view, components, fudapi, testing.

## Instead of… (Razor and Blazor habits)

A route and its layout read like Razor pages; these are the places where they are not.

| Instead of… | Write | Code |
|---|---|---|
| `@page "/about"` | nothing: the file is the route, `src/routes/about.fud` (`pages#routes-come-from-the-file-system`) | — |
| `@layout MainLayout` | `<link rel="layout" href="../layouts/_layout.fud">`, the first line of the route | — |
| `@RenderSection("nav", required: false)` | `@RenderSection(nav)`; `@RenderSection(nav, required: true)` when it must be filled | `FUD0890` |
| `@section Nav { … }` | `@section nav { … }`, the name the layout renders | `FUD0429` |
| `@inject` in the page | `inject(Service)` from `@fudic/di` in `@code`, or the data in `load` (`pages#load-the-data-of-a-page`) | — |
| `OnInitializedAsync` loading data | `load` in the route's `.fudapi`: the page arrives with its data | — |
