# pages

Rutas, layouts, los datos de una página (`load`), llamar al servidor desde una página, páginas de error y la sesión.

## Las rutas salen del sistema de ficheros

| Fichero | URL |
|---|---|
| `src/routes/index.fud` · `about.fud` · `blog/index.fud` | `/` · `/about` · `/blog` |
| `src/routes/blog/[slug].fud` | `/blog/:slug`, que se lee en el servidor como `ctx.params.slug` |
| `src/routes/_error.fud` | ninguna: la página de error |

- Un parámetro es `[name]`; los segmentos estáticos le ganan. Un layout o un componente bajo
  `src/routes` no es una ruta.
- Una **ruta** empieza con `<link rel="layout" href="…">` y no escribe `<!DOCTYPE>`, `<html>` ni
  `<body>`: un fragmento `<head>` opcional (su `<title>`), `@section`s y markup, en este orden:
  `<link rel="layout">`, `<link rel="component">` y `<link rel="server">`, `@code`, `<head>`,
  el resto (`FUD0421`). Toda página enlaza un layout: un fichero que empieza con `<!DOCTYPE html>` es
  un layout, nunca una página, y uno sin ningún hueco (`@RenderBody()`…) es `FUD1580`.
- `fudic_generate { kind: "page" }`, dada la URL (`/products`, `blog/:slug`), escribe la
  ruta enlazada al `_layout.fud` más cercano (subiendo desde la página, y luego `src/layouts/_layout.fud`),
  una `@section` vacía por cada sección de ese layout y un test unitario; sin layout que enlazar
  se niega (`FUD1582`): créalo con `fudic_generate { kind: "layout", name: "_layout" }`.
  `fudic_generate { kind: "api" }` añade después el `.fudapi` con un `load` y su handler.

## Layouts

Un documento completo con huecos, en `src/layouts`. `fudic_generate { kind: "layout" }` escribe uno.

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

- `@RenderBody()`: el markup de la ruta, exactamente una vez (`FUD0423`, `FUD0424`). `@RenderHead()`:
  el `<head>` de la ruta, dentro de `<head>` (`FUD0431`; si falta, `FUD0425`).
- `@RenderSection(name)`: lo rellena `@section name { … }`, si no queda vacío; con `required: true`
  hay que rellenarlo (`FUD0890`). Una `@section` que el layout no renderiza es `FUD0429`.
- Conserva el script `fudic:runtime`: sin él una página nunca reacciona a un clic. Un layout nunca
  enlaza otro layout (`FUD0439`) ni un `.fudapi` (`FUD1112`).
- Props: se declaran en un `@code` dentro de `<head>` que solo contiene `props<…>()` y hooks del ciclo de vida (`FUD0700`; ver Ciclo de vida de una ruta), y se leen solo
  en el head, nunca en `<body>` (`FUD0704`). Una ruta las resuelve en el `layout` de su `.fudapi`;
  una prop sin valor por defecto que la ruta omite es `FUD0702`.

## `load`: los datos de una página

`load` se declara en el `.fudapi` junto a la ruta (misma carpeta, mismo nombre; en otro sitio
`FUD1090`), se implementa en `src/server` y se lee en la vista como `data`. La ruta lo enlaza
con `<link rel="server" href="./x.fudapi">`. Solo se ejecuta en el servidor. Su línea es
`load [ssg|ssr|sw] [ttl <dur>] [<policy>] [page never|persist [<dur>]] [buffer <bytes>]`.

| Modo | Qué pasa |
|---|---|
| `ssg` | El build ejecuta `load` y escribe el HTML. Con parámetros necesita `paths` (`FUD0398`). |
| `ssr` | El servidor la renderiza en cada petición. Escríbelo para todo lo que dependa de quién pregunta. |
| `sw` | La renderiza el Service Worker, con sus datos de un endpoint que genera fudic. |
| ninguno escrito | Sin parámetros: `sw` (una página sin `load` es `ssg`). Con parámetros: `ssg` con `paths`, y los valores que no lista se renderizan bajo demanda; `sw` sin él. `ssr` nunca se infiere. |

- Sin `sw.json` en la raíz del proyecto (`fudic new` solo lo escribe con `--sw`; `fudic g sw` lo añade después): no hay Service Worker,
  y el servidor sirve todas las páginas.
- `ttl 5m` (`s`, `m`, `h`, `d`) y una política (`cache-first`, `network-first`,
  `stale-while-revalidate`, `network-only`): cómo guarda los datos el Service Worker. `page
  persist [<dur>]` guarda también el HTML renderizado de una página `sw` (por defecto `never`).
- `buffer`: bytes que retiene el stream de la página antes de enviar; `0` envía cada trozo en cuanto está, `16k`
  agrupa hasta 16384, por defecto 8192 (`FUD1325`). Una opción incorrecta es `FUD1074`.
- `form <name>` debajo de `load`: la página llega con ese formulario relleno. El handler devuelve su
  valor por el nombre del formulario, `{ personForm: person }`: todos los campos menos los ficheros;
  lo que el formulario no tiene se queda fuera. La página y sus componentes enlazan
  `control=@personForm.name` y no escriben nada más. Cuando `load` devuelve otra cosa, dásela al
  formulario en el nivel superior del `@code` de la página: `personForm.$set(data.person)`, o
  `$patch` con algunos campos. El servidor también ejecuta esa línea. De las dos formas los campos
  están en el HTML, `$reset()` vuelve a ellos y cada petición tiene los suyos; una contraseña no se
  pinta.
- `load` admite `use` / `skip`, nunca `fails` (`FUD1360`). Un `load` que lanza `notFound()` o
  `forbidden()` responde con ese estado y pinta `_error.fud`; `redirect("/")` redirige.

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

`paths` devuelve los valores del parámetro de la ruta y solo existe en una ruta con parámetros
(`FUD1091`). El handler de `layout` recibe `(ctx, data)`, siendo `data` lo que devolvió `load`.

## Campos `later` y `@await … @catch`

Un campo de `load` que termina en `later` es una promesa que el handler devuelve sin esperar: la página sale
sin él y la vista lo pinta dentro de `@await data.<field>`. Solo campos de `load` (`FUD1324`).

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

- Dentro de `@await` el campo es el valor; leído en otro sitio (`<p>@data.summary.total</p>` fuera
  del bloque) es `FUD1321`. `@await` sobre cualquier cosa que no sea un campo `later` de `data` es `FUD1320`.
- Solo en el cuerpo de una ruta, o en una `@section`; nunca en `<head>`, un componente
  ni un layout (`FUD1322`): pasa el valor resuelto a un componente como prop.
- `@catch (e)` es opcional, justo después de la llave (`FUD1323`); `e` tiene `status` y `title`. No hay
  rama de carga. Cada `@await` espera al anterior: pon los lentos al final.
- Si la página existe se decide en `load` antes de que devuelva: después del primer byte, `200`.

## Páginas de error

`_error.fud` no tiene URL ni `load`. Se pinta cuando un `load` lanza, cuando ninguna ruta coincide
y cuando una llamada falla y el middleware `error-pages` (tema fudapi) manda allí al navegador.
Su `data` es `ErrorPage` de `@fudic/http`: `status`, `title`, `path`, `home`, y `detail` y `back`
cuando se conocen. `home` (el inicio de la app) y `back` (de dónde venía el usuario, si es de esta
app) ya llevan el `base` de la app: se escriben tal cual en un `href`, nunca `"/"`.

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
  <p><a href=@data.back>Volver</a></p>
} @else {
  <p><a href=@data.home>Ir al inicio</a></p>
}
```

Una librería puede tener una página de error, `src/_error.fud`, compartida por sus apps: toda app
que dependa de ella (directamente o a través de otra librería) y no tenga su `_error.fud` la usa
para pintar sus errores sin escribir nada. La propia de la app gana siempre. Dos librerías de la
cadena con página y ninguna en la app es `FUD1570`: escribe la de la app. Se crea con
`fudic_generate { kind: "error-page" }` (en una app o en una librería), y `fudic_status` dice cuál
usa cada app (`project.errorPage`).

```fud path=src/_error.fud
<link rel="layout" href="./layouts/_layout.fud">

<head>
  <title>@data.status · @data.title</title>
</head>

<h1>@data.status · @data.title</h1>
@if (data.back !== undefined) {
  <p><a href=@data.back>Volver</a></p>
} @else {
  <p><a href=@data.home>Ir al inicio</a></p>
}
```

La página de error es una página: enlaza el mismo layout que las demás páginas de la app, así que
un error conserva la cabecera, el pie y los estilos de la app. La de una librería enlaza un layout
de la librería (`./layouts/_layout.fud`), el único que alcanza desde su carpeta en todas las apps;
una app que quiere que sus errores se parezcan a sus páginas usa ese layout también en sus rutas,
o escribe su propio `_error.fud`. Un `_error.fud` que no enlaza layout es `FUD1581`, y la app pinta
sus errores con una página mínima de serie hasta que lo enlace. Un layout con props que la página
de error tiene que dar las resuelve en `layout` de `_error.fudapi`, cuyo handler recibe el error
como `data` (una prop sin valor por defecto que falta es `FUD0702`):

```fudapi path=src/routes/_error.fudapi
# Las props del layout, a partir del error que se pinta.
layout
```

```ts path=src/server/routes/_error.ts
import { layout } from 'fudic:routes/_error';

layout.handle((ctx, data) => ({ area: `Error ${data.status}` }));
```

## Llamar al servidor: `task`

Las funciones de un `.fudapi` enlazado están en el `@code` y en la vista por su nombre, sin importarlas:
`await login({ user })`. `task` de `@fudic/core` añade estado, cancelación y orden.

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

`task(fn, source?, { initial?, mode? })` recibe la función, no una llamada:

- Con `source` llama en cada cambio de las signals que lee `source`; sin él, solo en
  `run(args)`. Nunca al crearse (ni nunca en el servidor): los primeros datos son los de `load`, vía `initial`.
- Un `get` se queda con la última llamada y aborta la que está en curso; los demás verbos hacen cola. `mode: "latest"
  | "queue"` lo cambia.
- Lecturas reactivas: `value()` (la última respuesta, o `initial`), `state()` (`idle`, `pending`, `done`,
  `failed`, `cancelled`), `pending()`, `error()`, `message()` (el texto de `error()`, o `""`).
- `run(args)` nunca rechaza: `{ ok: true, value }`, `{ ok: false, status: "failed", error }` o
  `{ ok: false, status: "cancelled" }`. `cancel()` aborta y descarta lo que espera.
- Un estado que está en el `catches` de la función, o un 422, llega a quien llama (`error()`, `ok: false`).
  Con `error-pages` en la cadena cualquier otro fallo navega fuera (`_error.fud`, o sus
  `routes`) y la task se queda en `pending`. Un texto de `fails` es el del `.fudapi`, en el locale de la página.

## Ciclo de vida de una ruta

Una ruta y su layout usan los hooks de un componente (`components#lifecycle`) en el nivel superior de su `@code`, con `host` como el `<body>`. Menos `beforeCreate` / `afterCreate`: siempre vienen del servidor (`FUD1561`). Los hooks de un layout, y los imports que leen, se ejecutan en el JavaScript de la ruta, antes que los de la propia ruta. Sus momentos son los del documento:

| Hook | Cuándo |
|---|---|
| `beforeHydrate` | antes de que la ruta adopte el `<body>` |
| `afterHydrate` | después de adoptar y enganchar |
| `onConnect` | justo después de `afterHydrate`, y otra vez en cada `pageshow` que trae la página de vuelta desde la bfcache |
| `onDisconnect` | en cada `pagehide` |
| `onDispose` | en un `pagehide` tras el que la página no va a volver, después de `onDisconnect` |

La bfcache es a una página lo que un movimiento con clave a un componente: se va y vuelve sin destruirse, con sus signals intactos. fudic escucha solo `pagehide` y `pageshow`, nunca `unload` (que saca la página de esa caché), y solo en una ruta que usa `onConnect`, `onDisconnect` u `onDispose`. Una ruta (o su layout) con `beforeHydrate`, `afterHydrate` u `onConnect` se hidrata al cargar, como una con un `effect` de nivel superior; si no, con su primer gesto.

El navegador no espera a ninguna promesa en `pagehide`: una transacción de IndexedDB o un `fetch` empezados en `onDisconnect` pueden no terminar nunca, sobre todo en móvil. Guarda lo que no se puede perder cuando cambia (un `effect`), y deja `onDisconnect` como último intento:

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

## Repintar tras una mutación

Una página solo se repinta cuando su path está en el `invalidates` de la función que llamó (`login` en
`pages#calling-the-server-task`): el navegador vuelve a pedir `data` al servidor, la página se repinta (filas con key, scroll y
foco conservados, una `signal(data.x)` sembrada de nuevo) y entonces la llamada se resuelve. Si no, nada
se recarga: actualiza tus signals con lo que devolvió la llamada. Una llamada que no es un `get` también descarta
los datos del Service Worker de la página actual. Los paths pueden ser patrones: `invalidates /blog/:slug`.

## La sesión: una cookie

Una cookie `HttpOnly` que solo escribe el código de servidor, como hace `login` en `pages#calling-the-server-task`; léela con
`ctx.cookies.get(name)` en un `load`, un handler o un middleware.

- `setCookie(ctx, name, value, options?)` escribe `Path=/; HttpOnly; Secure; SameSite=Lax`;
  opciones `maxAge`, `expires`, `path`, `domain`, `sameSite`, `secure`, `httpOnly`,
  `partitioned`. `deleteCookie(ctx, name)` la borra. Las dos funcionan también en un `load`,
  incluso justo antes de un `throw`.
- Si va `Secure` lo dice el servidor, nunca el host de la petición: dev y preview sobre `http` no
  lo ponen (así un móvil de la red local entra), un servidor desplegado sí. Un nombre `__Host-`
  va siempre con `Secure` y `Path=/` (con `domain` u otra `path` es un `TypeError`), uno
  `__Secure-` siempre con `Secure`; los navegadores aceptan los dos en `http://localhost`.
- Una respuesta que leyó la sesión (`ctx.cookies`, o la cabecera `cookie` o `authorization`)
  sale con `Cache-Control: private, no-store` salvo que el handler haya puesto la suya, y el Service
  Worker nunca la guarda: la página cacheada de un usuario nunca le llega a otro.
- Una página prerenderizada cuyo `load` o `layout` lee la sesión es `FUD1300`: escribe `load ssr`.

## Servir la app

`vite build` deja `.fudic/edge/server.mjs`: la app entera —páginas, sus datos, la redirección al
idioma, `_error.fud`, funciones— como `Request` de entrada y `Response` de salida, el mismo
código que corren dev y preview. En Node, con `@fudic/server`:

```js
import { createServer as listen } from 'node:http';
import { createServer } from '@fudic/server';
import { diskSpool, nodeApp, staticPages } from '@fudic/server/node';
import { config, createApp } from './.fudic/edge/server.mjs';

const app = createApp({ prerendered: staticPages('dist') });
const server = createServer(app, { ...config, spool: diskSpool, secret: process.env.FUDIC_SECRET });
listen(nodeApp(server, 'dist')).listen(3000);
```

- `nodeApp` sirve las páginas, después los ficheros de `dist` y, al final, `_error.fud` con un
  `404` para la navegación a la que nadie respondió. Montado a mano, el orden es el mismo:
  `nodeMiddleware(server)`, `staticFiles(dir)` y `nodeMiddleware(server, { notFound: true })` el último.
- Opciones: `secureCookies` (por defecto `true`), `trustProxy` (lee `Forwarded` /
  `X-Forwarded-*` para la URL pública, detrás de un proxy del que te fías; también
  `"serve": { "trustProxy": true }` en `fudic.json`), `secret` (firma el token de CSRF), `uploads`
  y `spool` (dónde espera una subida mientras corre su handler: `diskSpool` la escribe en un
  temporal; por defecto, en memoria).
- `use csrf` comprueba una cabecera propia más `Sec-Fetch-Site` y `Origin`. Con token además, la
  cadena de la función dice `use csrf` y debajo `token true`: el navegador lo pide a
  `/_fudic/csrf` contra una cookie `HttpOnly`, y el servidor necesita `FUDIC_SECRET`.

## Publicar: `fudic deploy`

Toda página prerenderizada sale del build terminada: sin nonce, con los scripts y estilos en línea
probados por su hash, y su propia política en un `<meta>` justo detrás de `<meta charset>`:

```html
<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'sha256-…' 'unsafe-inline'; …">
```

Así cualquier servidor de ficheros sirve bien `dist/`, sin código. Lo que un `<meta>` no admite
—`frame-ancestors`, `report-uri`, `sandbox`— y el resto de `page.headers` son iguales para todas
las páginas: el host los manda como cabeceras. Esa cabecera lleva además `script-src`, `object-src`
y `base-uri` con los hashes de todas las páginas de la app, para que sea estricta por sí misma; el
navegador aplica las dos políticas, y el `<meta>` de cada página la limita a sus propios scripts. El servidor solo lleva lo que se pinta en cada
petición: rutas `ssr` y `sw`, `_error.fud`, las funciones. Una página que no puede ir sin nonce
(`'strict-dynamic'`, o un script de otro origen que la política no nombra) lo conserva, y solo la
sirve el servidor.

`fudic add cloudflare` escribe dónde se publica la app e instala su conector:

```json
{
  "id": "tienda",
  "deploy": { "target": "cloudflare", "group": "tienda" }
}
```

- `target`: `static` (`dist/` en cualquier host, nada que publicar) o `cloudflare`. `group`: las
  apps de un grupo salen juntas, cada una bajo su `base` de Vite; por defecto, el `id` de la app.
- `fudic build` además prepara cada grupo y lo comprueba; `fudic preview` lo sirve como lo haría su
  plataforma; `fudic deploy` construye y publica cada grupo, `--project <app>` solo el de esa app,
  `--dry-run` todo menos publicar.
- Publicar es del usuario, con su propia sesión de la plataforma: nunca lances `fudic deploy` por
  él.
- Los source maps salen solo como diga `build.sourcemap` de `vite.config.ts`, también los del
  runtime del framework bajo `/_fudic/`: por defecto ninguno; `true`, junto a cada fichero y
  nombrado en él; `'hidden'`, junto a él sin nombrarlo (para un servicio de errores); `'inline'`,
  dentro. Un mapa lleva el código fuente entero: con `true`, cualquiera puede leerlo.

En Cloudflare un grupo es un Worker con ficheros estáticos: Cloudflare sirve cada fichero desde su
caché (con su `ETag` y su `304`, también en `workers.dev`) y llama al Worker para lo demás. En el
dominio propio del usuario, las funciones de la zona que reescriben el HTML (Email Obfuscation,
Automatic HTTPS Rewrites, Rocket Loader) hacen que Cloudflare quite el `ETag`: se apagan en su zona,
o "Respect Strong ETags" en una Cache Rule.

- `wrangler.jsonc` junto a `fudic.json` (`wrangler.<group>.jsonc` en la raíz del workspace para un
  grupo con nombre propio) es del usuario: rutas, `vars`, sus bindings, `compatibility_date`. fudic
  escribe él mismo `name`, `main`, `assets`, `upload_source_maps` (true solo con `build.sourcemap`)
  y `FUDIC_UPLOADS` (`FUD1611`).
- Lee la configuración y los secretos con `process.env.X`: vale igual en Node y en el Worker. Otros
  bindings, con `import { env } from 'cloudflare:workers'`; en `fudic dev` y en los tests es la
  simulación de Wrangler del mismo fichero.
- El código de servidor no lee nada del disco al servir: un Worker no tiene. Lo que necesite, lo
  `import`a, y entra en el build (`FUD1616` dice el fichero y la línea que no se empaqueta).
- Las subidas esperan en R2 (`<group>-uploads`, lo crea `fudic deploy`); el handler recibe un `File`
  que lee al usarse. Los límites del plan van en `"deploy": { "cloudflare": { "limits": { "body":
  "100mb", "workerSize": "3mb", "files": 20000 } } }`, por defecto los de los planes gratuitos
  (`FUD1613`, `FUD1617`, `FUD1618`).

## Traducciones, en breve

`"locales": ["en", "es"]` y `"site": "https://example.com"` en `fudic.json` construyen cada página
por locale: el primero en la raíz (`/about`), los demás bajo su prefijo (`/es/about`), sin
redirección; un enlace al primero se escribe `/en/about` o `/about`, y los dos van a `/about`, y la
portada de un idioma es `/es`, sin barra final. `"prefixFirstLocale": true` prefija también el
primero, y entonces `/` redirige según `Accept-Language`. El primero es el idioma del código salvo
que `sourceLocale` diga otro. Los nodos de texto y
atributos como `title`, `alt` no necesitan marca, ni `<meta name="description">`; un texto dentro de
un valor (una prop, un argumento de `@render`, el `@code`) va en `t()`, que un `.fud` llama sin
importarla: `.title=@t("About")` en la vista, `t("About")` en el `@code`. Un módulo `.ts` la importa
de `@fudic/i18n`. Un fichero que declara su propia `t` se queda con la suya. Las `<meta>` de Open
Graph y Twitter se nombran en `fudic.json`: `"i18nMeta": { "text": ["og:title", "og:description"],
"url": ["og:url"] }` (lo escribe `fudic add i18n`); las de `url` reciben el idioma como un enlace.
No escribas `<link rel="canonical">`: fudic lo escribe por locale. `fudic translate` escribe
`src/locales/<locale>/…json`, textos de `.fudapi` incluidos; rellena cada `translation`.

Comprueba con `fudic_check`. Temas relacionados: view, components, fudapi, testing.

## En lugar de… (hábitos de Razor y Blazor)

Una ruta y su layout se leen como páginas de Razor; estos son los sitios donde no lo son.

| En lugar de… | Escribe | Código |
|---|---|---|
| `@page "/about"` | nada: el fichero es la ruta, `src/routes/about.fud` (`pages#routes-come-from-the-file-system`) | — |
| `@layout MainLayout` | `<link rel="layout" href="../layouts/_layout.fud">`, la primera línea de la ruta | — |
| `@RenderSection("nav", required: false)` | `@RenderSection(nav)`; `@RenderSection(nav, required: true)` cuando hay que llenarla | `FUD0890` |
| `@section Nav { … }` | `@section nav { … }`, el nombre que pinta el layout | `FUD0429` |
| `@inject` en la página | `inject(Service)` de `@fudic/di` en `@code`, o los datos en `load` (`pages#load-the-data-of-a-page`) | — |
| `OnInitializedAsync` que carga datos | `load` en el `.fudapi` de la ruta: la página llega con sus datos | — |
