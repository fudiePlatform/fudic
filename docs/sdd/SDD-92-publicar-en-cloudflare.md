# SDD-92 — Publicar en Cloudflare: `fudic deploy` y sus adaptadores

> **Estado:** `Listo` (2026-12-10) — [tareas](./SDD-92-Task.md).
> **Paquetes:** `@fudic/deploy` (nuevo) · `@fudic/cloudflare` (nuevo) · `@fudic/config` · `@fudic/vite` ·
> `@fudic/cli` · `@fudic/mcp` · `@fudic/diagnostics` · documentación y un tutorial
> **Depende de:** SDD-45 (el runtime publicado), SDD-60 (las funciones de servidor), SDD-73 (el
> `103`), SDD-81 (el servidor y los ficheros), SDD-84 (las cabeceras de la app), SDD-91 (las páginas
> estáticas con hashes) — todas en `Hecho`.
> **Rango de diagnósticos:** `FUD1610`–`FUD1619`.
> **Decisiones de gramática:** ninguna.
> **Origen:** conversación con Pedro del 2026-12-10, y una medición con `wrangler dev` (§1.3).
>
> **Qué cambia en una frase.** Cualquier app de fudic se publica en Cloudflare con `fudic deploy`:
> fudic prepara un Worker con los ficheros de la app servidos desde la red de Cloudflare, lo prueba
> en local con `fudic preview` sobre el mismo motor que Cloudflare, y lo sube; y `fudic deploy`
> queda abierto a otros adaptadores, con Cloudflare como el primero.

## 1. Contexto y objetivo

### 1.1. Lo que hay hoy

El servidor de fudic ya habla el idioma de Cloudflare: `@fudic/server` recibe un `Request` y
devuelve un `Response`, sin importar nada de Node. El build escribe `.fudic/edge/server.mjs`, la app
entera sin leer el disco, y hoy una app se monta en Node con diez líneas
(`examples/basic/node-server.mjs`):

```js
const server = createServer(createApp({ prerendered: staticPages(dist) }), options);
listen(nodeApp(server, dist)).listen(3000);
```

Lo que falta es todo lo que rodea a esas diez líneas en Cloudflare: quién escribe el Worker y su
configuración, cómo se sirven los ficheros, dónde esperan las subidas, de dónde sale el secreto y
cómo se prueba antes de subir. La CLI ya reserva el sitio (`fudic new --target`, SDD-22 §4.6), pero
el único destino es `static` y cualquier otro da `FUD0447`.

### 1.2. Lo que decidió la conversación

- **`fudic deploy`, con adaptadores.** Cloudflare es el primero, no el único: el comando y el
  contrato no saben de Cloudflare; el adaptador sí.
- **Un Worker por app o uno para varias: lo decide cada desarrollador.** En un workspace, unas
  veces interesa un Worker por app y otras uno para todas.
- **Los ficheros, desde la caché de Cloudflare.** Si Cloudflare no sirviera los estáticos se
  perdería lo mejor del edge: la caché compartida en todo el mundo.
- **Se cierra entero.** Nada queda fuera de alcance.

### 1.3. Lo que se midió con `wrangler dev`

Con `wrangler` 4.172.1 (que lleva `workerd`, el mismo motor que Cloudflare), primero con un Worker
de prueba y después con `examples/basic` montado dentro de un Worker:

| Pregunta | Medido |
|---|---|
| ¿`_headers` puede llevar la CSP de cada página? | No: **100 reglas** como máximo (las siguientes se ignoran) y **2000 caracteres por línea** (la línea se ignora). La unión de los hashes de todas las páginas en una sola regla tampoco cabe en una web mediana |
| ¿Y una CSP en `<meta>` con la de la cabecera para lo demás? | Se descarta sin medir: Observatory no analiza la `<meta>` cuando también hay CSP en cabecera, y bajaría la nota A+ de SDD-90 |
| ¿Puede el Worker servir el HTML sin perder la caché? | Sí. El Worker pide la página a los estáticos (`env.ASSETS.fetch`), que responden desde la caché (`CF-Cache-Status: HIT`), y le pone su CSP. El `304` funciona |
| ¿Se pueden servir los ficheros con hash sin pasar por el Worker? | Sí. `run_worker_first` con negaciones (`"!/assets/*"`, `"!/_fudic/0.0.1-*"`, `"!/fudic-*.js"`) los deja a Cloudflare; lo demás pasa por el Worker |
| ¿`_headers` respeta "la ruta más específica gana" de `assets.headers`? | No: **acumula**. `/*` con `no-cache` y `/assets/*` con `immutable` dan `Cache-Control: no-cache, public, max-age=31536000, immutable`. Con `! Cache-Control` en la regla más específica queda solo la suya, en cualquier orden |
| `AsyncLocalStorage` con `nodejs_compat` | Funciona: tres peticiones lentas de `/sesion/ana` cruzadas con tres rápidas de `/sesion/luis`, y cada una ve lo suyo |
| `process.env` dentro del Worker | Trae las `vars` de Wrangler y los secretos: el mismo código de servidor vale en Node y en Cloudflare |
| `examples/basic` en el Worker | Páginas, `_error.fud`, funciones, reglas remotas, datos y Service Worker: la suite `preview` de Playwright pasa salvo lo de esta tabla. El Worker pesa **194 KiB** comprimido |
| Una subida de 200 MB | **Revienta**: `Blob size 209715200 exceeds limit 134217728`. Un Worker tiene 128 MB de memoria, y la subida va a memoria |
| La misma subida a R2 por partes | Pasa: partes de 10 MB, el handler recibe un `File` (`instanceof File`) que lee de R2 según se consume, y el hash coincide |
| `getPlatformProxy` de `wrangler` | Da los bindings (R2, KV, D1…) simulados dentro de Node: lo que necesita `fudic dev` |
| `process.setSourceMapsEnabled` | En Cloudflare existe pero lanza "not implemented": el Worker no arrancaba. **Arreglado al medir** (§4.13) |
| `request.signal` al irse el cliente | No se puede ver en local: `wrangler dev` no avisa al Worker. Se mide en el despliegue real (criterio 30) |

Los límites de Cloudflare que no se ven en local, de su documentación (2026-12): el cuerpo de una
petición, 100 MB en Free y Pro, 200 MB en Business y 500 MB o más en Enterprise; el Worker
comprimido, 3 MB en el plan gratuito y 10 MB en el de pago; los ficheros estáticos, 20 000 por
versión en el gratuito y 100 000 en el de pago, y 25 MiB cada uno.

Midiendo salieron también tres fallos que no son de Cloudflare, arreglados en la misma sesión:

- **`fudic:runtime?inline` rompía la hidratación de una página estática** (SDD-91). Un
  `<script type="module">` en línea con `import` solo llevaba su hash, y con `'strict-dynamic'` lo
  que importa un script escrito por el parser se bloquea sin nonce. `/vivo` no hidrataba, en Node
  igual que en Cloudflare. Ahora lleva un cargador como el del módulo externo (§4.13).
- **El e2e de cabeceras de `examples/basic` esperaba un nonce en `/`**, que desde SDD-91 sale con
  hashes. El nonce se comprueba ahora en una página SSR y la estática tiene su propio test.
- **Un e2e de `forms` contaba al instante un envío que fudic hace después.** Con un servidor más
  lento (el Worker con la máquina cargada: Node 12 de 12, Worker 9 de 12), el `submit` llega
  mientras las reglas cargan, y BUG-62 lo retiene y lo repite al terminar: el envío llega, cinco
  segundos después la cuenta es la buena. El test espera ahora la cuenta (12 de 12 en los dos).

### 1.4. El objetivo

Que publicar en Cloudflare sea un comando, que lo que se prueba en local sea lo que se publica, y
que la app no pierda nada por el camino: ni la caché del edge, ni la CSP, ni el `304`, ni las
subidas grandes, ni el aislamiento entre peticiones.

## 2. Dependencias

- **SDD-81 §3.10** — `createServer(app, options)` de `@fudic/server`, con `fetch`, `notFound` y
  `staticHeaders`; `ServerApp.prerendered(pathname)`; `ServerOptions.spool`, `secret`,
  `secureCookies`, `onWarning`.
- **`.fudic/edge/server.mjs`** — `createApp({ prerendered })` y `config`, escrito por el build
  (`@fudic/vite`, `server-module.ts`). Sus módulos solo importan `node:async_hooks`.
- **SDD-45 §4.2** — el runtime publicado bajo `/_fudic/<versión>-<hash>/`, del origen y no de la app.
- **SDD-84** — `assets.headers`, `page.headers`, `sw.headers`; "la ruta más específica gana,
  cabecera a cabecera"; un valor vacío no sale.
- **SDD-91** — `staticPage` en `@fudic/transport`: la página estática con hashes y su `ETag`.
- **SDD-81 §3.5** — `Spool` de `@fudic/http/server`: `put(bytes, meta) → File` y `release()`.
- **SDD-22 §4.6** — `fudic new --target`, `AVAILABLE_TARGETS` y `FUD0447`.
- **BUG-50** — `fudic dev` y `fudic preview` de un workspace: un proxy delante, cada app en su `base`.

## 3. Interfaz pública

### 3.1. `fudic.json`: la clave `deploy`

```jsonc
{
  "deploy": {
    "target": "cloudflare",          // the adapter: `@fudic/cloudflare`
    "group": "tienda",               // apps of one group go out together; default: the app's `id`
    "cloudflare": {                  // what only this target reads
      "limits": {                    // the plan's, checked at build; default: the free plans'
        "body": "100mb",             // largest request body (Free/Pro 100mb, Business 200mb…)
        "workerSize": "3mb",         // largest Worker, compressed (paid: 10mb)
        "files": 20000               // most static files per version (paid: 100000)
      }
    }
  }
}
```

Sin `deploy`, la app no se publica con `fudic deploy` (`FUD1610`). Dos apps de un workspace con el
mismo `group` salen juntas; con distinto, cada una por su lado. En Cloudflare, un grupo es un
Worker. `target` y `group` son de todos los destinos y los valida `@fudic/config`; lo de un
destino va bajo su nombre (`deploy.cloudflare`) y lo valida el esquema que trae su adaptador
(`Adapter.schema`), con el mismo `FUD0725` para un valor que no encaja.

### 3.2. El fichero de Wrangler del desarrollador

Lo que es de la cuenta y no de fudic — el dominio y sus rutas, las `vars`, los bindings de D1, KV o
R2 propios, la `compatibility_date`, `observability` — vive en un fichero de Wrangler que es del
desarrollador:

| Proyecto | Fichero |
|---|---|
| Una app suelta | `wrangler.jsonc`, junto a su `fudic.json` |
| Un workspace | `wrangler.<group>.jsonc` en la raíz, uno por grupo |

fudic escribe y es dueño de: `name` (el `group`), `main`, `assets`, el binding `FUDIC_UPLOADS` y
`upload_source_maps`. Si el fichero del desarrollador escribe una de esas claves con otro valor,
`FUD1611`. `compatibility_flags` es de los dos: fudic añade `nodejs_compat` y
`enable_request_signal` a los que haya.

### 3.3. La CLI

```text
fudic new <name> --target cloudflare     # scaffolds the app ready for Cloudflare
fudic add cloudflare [--group <name>]    # an app you already have; in a workspace, with --project
fudic build                              # also prepares .fudic/cloudflare/ and checks it (§4.9)
fudic preview                            # a Cloudflare app runs in wrangler dev (workerd)
fudic deploy [--project <name>] [--dry-run]
```

- `fudic add cloudflare` escribe `deploy` en `fudic.json`, el fichero de Wrangler (con
  `compatibility_date` de ese día y `observability.enabled`), añade `@fudic/cloudflare` y `wrangler`
  (versiones exactas) a `devDependencies` y la línea de tipos de Wrangler al `tsconfig.json`
  (§4.11). `--group` pone el grupo; sin él, el `id` de la app.
- `fudic new --target cloudflare` es `new` + `add cloudflare`. `AVAILABLE_TARGETS` pasa a
  `['static', 'cloudflare']`.
- `fudic deploy` compila, prepara, sube el secreto y crea el bucket de subidas si hacen falta
  (§4.10), y despliega con `wrangler deploy`. Escribe la URL de cada Worker. En un workspace,
  despliega cada grupo de las apps con `deploy`; con `--project`, el grupo de esa app entero.
  `--dry-run` hace todo menos subir.

### 3.4. El contrato de un adaptador (`@fudic/deploy`)

```ts
/** One app of the project, built: what an adapter is handed. */
interface BuiltApp {
  readonly id: string;
  readonly root: string;            // the app's folder
  readonly base: string;            // Vite's base, with its trailing slash
  readonly dist: string;            // outDir
  readonly server: string;          // .fudic/edge/server.mjs
  readonly assetsHeaders: ManifestHeaders['assets'];
  readonly uploads: boolean;        // some .fudapi declares a `file` field
  readonly maxUpload: number;       // the largest body a call of it may send
  readonly runtimePrefix: string;   // `/_fudic/0.0.1-` of this build
  readonly deploy: DeployConfig;    // its `deploy` of fudic.json
}

/** A group: the apps that go out together (one Worker, on Cloudflare). */
interface DeployUnit {
  readonly name: string;
  readonly apps: readonly BuiltApp[];
}

/** What a file of the unit is: the adapter decides from it what its function serves. */
type FileKind = 'immutable' | 'page' | 'own' | 'other'; // hashed · prerendered HTML · worker/manifest · the rest

interface Adapter {
  readonly target: string;
  /** The JSON Schema of `deploy.<target>` in fudic.json. */
  readonly schema: JsonSchema;
  /** Modules the server build leaves as imports for the platform (`cloudflare:*`). */
  external(id: string): boolean;
  /** What dev and tests resolve those modules to, in Node. */
  devAliases(root: string): Promise<Readonly<Record<string, string>>>;
  /** Writes what the platform takes, and checks it. Errors are diagnostics, never a throw. */
  prepare(unit: DeployUnit, io: DeployIo): Promise<Prepared>;
  /** Serves the prepared unit as the platform would, on `port`. */
  preview(prepared: Prepared, port: number, io: DeployIo): RunningPreview;
  /** Publishes it; resolves with its public URLs. */
  deploy(prepared: Prepared, io: DeployIo, options: { readonly dryRun: boolean }): Promise<DeployResult>;
  /** The files `fudic add <target>` writes and the packages it installs. */
  scaffold(project: ScaffoldInput): ScaffoldPlan;
}

function adapterFor(target: string, projectRoot: string): Promise<Adapter>; // FUD0447 if none
function deployUnits(apps: readonly BuiltApp[]): readonly DeployUnit[];  // by `group`
function assetLayout(unit: DeployUnit): readonly LaidFile[];              // §4.3, each with its FileKind
function resolvedAssetHeaders(unit: DeployUnit): readonly HeaderRule[];   // §4.4
```

`@fudic/deploy` dice qué es cada fichero (`FileKind`), pero no quién lo sirve: qué va directo de
la plataforma y qué pasa por la función lo decide cada adaptador. Cloudflare lo decide en §4.1;
otra plataforma que sirva primero los estáticos y pueda poner cabeceras por ruta decidiría otra
cosa con los mismos datos.

Cada `BuiltApp` lo escribe el build de la app, con o sin `deploy`, en `.fudic/edge/deploy.json`
junto a `server.mjs`: el plugin es quien sabe qué `.fudapi` reciben ficheros y con qué `max-size`.
La CLI lo lee; ningún adaptador vuelve a analizar la app.

`@fudic/deploy` no sabe de ninguna plataforma: lo común a cualquier adaptador (agrupar, colocar
los ficheros bajo su `base`, fundir el runtime, resolver `assets.headers`) vive aquí. El adaptador
se carga del `node_modules` del proyecto (`@fudic/<target>`); sin él, `FUD1615` con el comando que
lo instala.

### 3.5. `@fudic/cloudflare`

```ts
// '@fudic/cloudflare': the adapter, in Node.
export const adapter: Adapter;

// '@fudic/cloudflare/worker': what runs in the Worker.
export function createWorker(apps: readonly AppModule[]): ExportedHandler;
export function r2Spool(bucket: R2Bucket): Spool;

// '@fudic/cloudflare/dev': `cloudflare:workers` in Node (dev and tests).
export const env: Record<string, unknown>;
```

`AppModule` es lo que exporta un `.fudic/edge/server.mjs` (`createApp`, `config`) con su `base`.

### 3.6. Lo que escribe `prepare`

```text
.fudic/cloudflare/<group>/           # in the app; in a workspace, at the root
├── worker.mjs                       # the entry: createWorker([...the apps' server.mjs])
├── wrangler.json                    # the developer's file + what fudic owns
└── assets/                          # what Cloudflare serves
    ├── _headers                     # assets.headers, translated (§4.4)
    ├── _fudic/0.0.1-…/…             # the runtime of every app, fused (§4.3)
    └── <base>/…                     # each app's dist under its base
```

### 3.7. Diagnósticos

| Código | Cuándo | Dónde |
|---|---|---|
| `FUD1610` | `fudic deploy` en un proyecto sin ninguna app con `deploy`, o con `target: "static"` (no hay nada que subir: `dist/` se publica en cualquier servidor de ficheros) | CLI |
| `FUD1611` | El fichero de Wrangler escribe una clave de fudic con otro valor (§3.2) | build |
| `FUD1612` | `assets.headers` traducido no cabe en `_headers`: más de 100 reglas o una línea de más de 2000 caracteres; dice cuántas y cuál | build |
| `FUD1613` | Un límite de subida (`serve.uploads` o un `max-size` de un `.fudapi`) por encima de `deploy.cloudflare.limits.body`; dice el campo y los dos valores | build |
| `FUD1614` | Dos apps del mismo Worker con el mismo `base` | build |
| `FUD1615` | Falta el adaptador o `wrangler` en el proyecto; dice el comando que los instala | CLI, build |
| `FUD1616` | El código de servidor importa algo que el Worker no tiene: el error de empaquetado de Wrangler, con el fichero y la línea de `src/server` | build |
| `FUD1617` | El Worker comprimido pasa de `deploy.cloudflare.limits.workerSize`; dice el tamaño | build |
| `FUD1618` | Los ficheros estáticos pasan de `deploy.cloudflare.limits.files`, o uno pasa de 25 MiB; dice cuál | build |
| `FUD1619` | `wrangler` falló al desplegar: su mensaje, sin su pila | CLI |

Cada código es un fichero en `@fudic/diagnostics/src/codes/` con su `.md`, como manda el catálogo.

## 4. Comportamiento

### 4.1. Quién sirve qué

| Petición | La sirve | Por qué |
|---|---|---|
| `/<base>assets/*`, `/_fudic/<versión>-*`, `/<base>fudic-boot-*.js`, `/<base>fudic-main-*.js` | Cloudflare, sin el Worker | Llevan hash en el nombre: son inmutables y van con las cabeceras de `_headers` |
| Una página prerenderizada | El Worker, con los bytes de la caché | Necesita su CSP con hashes, que no cabe en `_headers` (§1.3) |
| Una página que se pinta en cada petición, `_error.fud`, `/_fudic/fn`, `/_fudic/rule`, `/_fudic/csrf`, `/_fudic/data` | El Worker | Es código |
| `fudic-sw.js`, `fudic-routes.json` | El Worker | Llevan `sw.headers` y `no-cache` siempre, y el `Service-Worker-Allowed` del scope |
| Cualquier otro fichero (`/logo.svg`, `/fonts/*`) | El Worker, con los bytes de la caché | Lleva lo que diga `assets.headers` aunque `_headers` no lo pueda decir |

`run_worker_first` es `["/*", "!<base>assets/*", "!/_fudic/<versión>-*", "!<base>fudic-boot-*",
"!<base>fudic-main-*"]` por cada app y versión del runtime de la unidad. Lo que pasa por el Worker
llega a sus bytes con `env.ASSETS.fetch`, que contesta desde la caché de Cloudflare: el Worker
añade cabeceras, nunca vuelve a mandar los bytes desde otro sitio.

### 4.2. El Worker

`worker.mjs` es:

```js
import { createWorker } from '@fudic/cloudflare/worker';
import * as tienda from '../../apps/tienda/.fudic/edge/server.mjs';
import * as admin from '../../apps/admin/.fudic/edge/server.mjs';
export default createWorker([{ ...tienda, base: '/' }, { ...admin, base: '/admin/' }]);
```

`createWorker`, por cada petición:

1. Elige la app por el `base` más largo que empieza la ruta.
2. Le pide la respuesta a su servidor (`fetch`); si no es suya, a los estáticos (`env.ASSETS`), con
   lo que diga `staticHeaders` encima (un valor `''` quita la cabecera); si tampoco, `notFound`.
3. Crea el servidor una vez por isolate, con el `config` de la app y:
   - `prerendered(pathname)`: `env.ASSETS.fetch` de `<base><pathname>/`, solo si es `text/html`;
   - `secret`: `process.env.FUDIC_SECRET`;
   - `spool`: `r2Spool(env.FUDIC_UPLOADS)` si la app recibe ficheros, la de memoria si no;
   - `onWarning`: todo menos `FUD1604`. En un Worker, `request.url` ya es la URL pública que
     Cloudflare escribe: el aviso de "estás detrás de un proxy y no lo lees" no aplica.

No hay `103` desde el Worker: Cloudflare lo genera con su Early Hints a partir de las cabeceras
`Link`, que la respuesta final ya lleva (SDD-70, anexo). La compresión también es de Cloudflare.

### 4.3. Los ficheros, colocados

- Cada `dist` se copia bajo su `base` en `assets/`: en un Worker con `/` y `/admin/`, el de admin
  va en `assets/admin/`.
- El runtime (`_fudic/<versión>-<hash>/…`) es del origen (SDD-45 §4.2): se funde en la raíz.
  Misma ruta, mismos bytes, porque los escribe el framework. En un workspace, **cada Worker lleva la
  unión del runtime de todas las apps del workspace con `deploy`**: dos Workers en el mismo dominio
  (`tienda.com/*` y `tienda.com/admin/*`) reciben cada uno las peticiones de `/_fudic/` que su ruta
  coge, y la pieza que solo usa admin tiene que estar también en el de tienda.
- Dos apps del mismo Worker con el mismo `base` son `FUD1614`.
- Fuera de `assets/` quedan los `.map` de los ficheros del servidor y nada más se sube que no se
  sirva.

### 4.4. `assets.headers` en `_headers`

`_headers` acumula (§1.3), y `assets.headers` dice "la más específica gana, cabecera a cabecera".
La traducción respeta lo segundo con lo primero:

- `/**` es `/*` y `/x/**` es `/x/*`; cada regla lleva delante el `base` de su app.
- En cada regla, una cabecera que también escribe una regla menos específica que la cubre va
  precedida de `! Nombre`.
- Un valor vacío (no sale) es solo `! Nombre`.
- Más de 100 reglas, o una línea de más de 2000 caracteres: `FUD1612`.

Lo que sirve el Worker lleva además `staticHeaders` encima, así que las dos vías dan las mismas
cabeceras. El criterio 6 lo comprueba fichero a fichero contra Node.

### 4.5. Las páginas prerenderizadas

El Worker no cambia nada de SDD-91: el servidor de fudic recibe el HTML, lo sirve sin nonce, con la
CSP de sus hashes y su `ETag`, y contesta `304` a un `If-None-Match` que coincide. La diferencia
con Node es de dónde salen los bytes: de la caché de estáticos de Cloudflare, no del disco. El
resultado de `staticPage` se guarda por ruta en el isolate, como en Node.

### 4.6. Las subidas, en R2

Un Worker tiene 128 MB de memoria y una subida grande no cabe (§1.3). Una app que recibe ficheros
(algún `.fudapi` con un campo `file`), en Cloudflare, los espera en R2:

- `r2Spool` escribe cada fichero en el bucket por partes de 10 MB (subida multiparte de R2): nunca
  hay más de una parte en memoria.
- El handler recibe un `File` de verdad cuyos bytes siguen en R2: `size`, `name` y `type` sin leer
  nada; `stream()`, `arrayBuffer()`, `text()` y `slice()` leen de R2 al usarse.
- `release()` borra del bucket lo que puso la petición, también si se canceló a medias.
- El bucket es `<group>-uploads`, con el binding `FUDIC_UPLOADS`. `fudic deploy` lo crea si no
  existe (`wrangler r2 bucket create`). En `fudic preview`, Wrangler lo simula en local.
- El límite de cuerpo del plan no lo cambia nada: un límite de subida por encima de
  `deploy.cloudflare.limits.body` es `FUD1613` en el build.

### 4.7. Lo que la app lee del entorno

- `process.env` trae las `vars` de Wrangler y sus secretos, en Cloudflare igual que en Node (§1.3).
  Es la forma recomendada para la configuración: el mismo código vale en los dos sitios.
- Los bindings propios de Cloudflare (D1, KV, R2, colas) se leen con
  `import { env } from 'cloudflare:workers'`. El build del servidor deja `cloudflare:*` como import
  (`Adapter.external`), y Wrangler lo resuelve.
- En `fudic dev` y en `fudic test`, que corren en Node, `cloudflare:workers` es
  `@fudic/cloudflare/dev`: su `env` sale de `getPlatformProxy` de Wrangler, con el fichero de
  Wrangler de la app, y simula en local esos mismos bindings.

### 4.8. El secreto

Sin `secret`, en producción no hay token CSRF y toda función que lo pide falla. `fudic deploy`
mira con `wrangler secret list` si el Worker tiene `FUDIC_SECRET`; si no, sube uno nuevo de 32
bytes aleatorios con el propio despliegue (`--secrets-file`, en un fichero temporal que se borra
después). Uno que ya existe no se toca nunca: cambiarlo invalidaría las sesiones abiertas.

### 4.9. El build

Con `deploy`, `fudic build` hace además, por cada unidad: `prepare` (§3.6), y
`wrangler deploy --dry-run --outdir` sobre lo preparado para que Wrangler empaquete el Worker como
lo hará al subirlo. De ahí salen `FUD1616` (un import que el Worker no tiene) y `FUD1617` (el
tamaño). Un error de cualquiera de los diagnósticos del build hace fallar el build: "compilo o no
compilo", no hay que esperar al despliegue para enterarse.

La preparación es de la CLI y no del plugin, porque un Worker puede juntar varias apps y solo la
CLI las ve todas. `vite build` a secas compila la app como hoy y escribe su `deploy.json`, sin
preparar nada; `fudic build`, `fudic preview` y `fudic deploy` preparan. Los ejemplos con `deploy`
pasan a construirse con `fudic build`.

### 4.10. `fudic deploy`

1. `fudic build` de las apps con `deploy` (o la de `--project` y las de su Worker).
2. Por cada unidad: el bucket si hace falta (§4.6), el secreto si falta (§4.8), y
   `wrangler deploy --config .fudic/cloudflare/<group>/wrangler.json`.
3. Escribe la URL de cada Worker. Si Wrangler falla, `FUD1619` con su mensaje y exit 1.

La cuenta y la sesión son de Wrangler (`wrangler login` o `CLOUDFLARE_API_TOKEN`): fudic no las
guarda ni las pide.

### 4.11. Los tipos

`fudic add cloudflare` deja en el `tsconfig.json` de la app el fichero que genera `wrangler types`
(`worker-configuration.d.ts`). `fudic build` y `fudic dev` lo regeneran cuando cambia el fichero de
Wrangler: un binding nuevo tiene su tipo en `env` sin hacer nada.

### 4.12. `fudic preview`

Una app con `target: "cloudflare"` se previsualiza en `wrangler dev` con lo preparado: el mismo
`workerd`, los mismos `_headers`, el mismo `run_worker_first`, R2 simulado. En un workspace, el
proxy de BUG-50 manda cada `base` al puerto de su Worker; dos apps de un Worker comparten puerto.
`--https` sigue siendo del proxy. `fudic dev` no cambia: Vite, con `cloudflare:workers` resuelto
por §4.7.

### 4.13. Lo que ya se arregló al medir

- **`setSourceMapsEnabled`** (`@fudic/vite`, `api-root.ts`): el módulo raíz del servidor lo llama
  dentro de un `try`. Test: `api-units.test.ts`, con un `process` que lanza.
- **El módulo en línea de una página estática** (`@fudic/transport`, `static-page.ts`): un
  `<script type="module">` en línea con el marcador sale como un cargador que crea el módulo con su
  texto (por `createScript` de la política `fudic` bajo Trusted Types). El texto conserva su hash
  en la CSP, y el cargador lleva el suyo. Los scripts que crean los cargadores llevan
  `async = false` antes que sus atributos: corren en el orden de la página, salvo que la página
  pidiera `async`. Probado en Chrome, Edge y Firefox (`/vivo` hidrata, sin violaciones) y con sus
  tests en `static-page.test.ts`.
- **El e2e de cabeceras** de `examples/basic`: el nonce por respuesta, en `/sesion/luis`; la página
  estática, con hashes, `ETag` y `304`.
- **El e2e de `forms`** (`a known error does not hand the submit…`): la cuenta de envíos se espera
  con `expect.poll`, porque un envío retenido por BUG-62 se repite cuando las reglas están listas.

### 4.14. Lo que no cambia

- `@fudic/server` no cambia: el Worker es otro "pegamento", como `@fudic/server/node`.
- Una app sin `deploy` se construye y se sirve como hoy.
- El Service Worker, la caché del navegador y sus `id` por app (SDD-20) no cambian.

## 5. Criterios de aceptación

**El contrato y la configuración**

1. `deploy` en `fudic.json` se valida: `target` y `group` con el esquema de `@fudic/config`,
   `deploy.cloudflare` con el de su adaptador (`FUD0725` en los dos); `group` por defecto es el
   `id`; los límites por defecto son los de los planes gratuitos.
2. `fudic deploy` sin ninguna app con `deploy`, o con `static`: `FUD1610`, exit 1, nada escrito.
3. Un `target` sin adaptador instalado: `FUD1615` con el comando; uno que no existe: `FUD0447`.
4. Un fichero de Wrangler que escribe `main`, `assets`, `name` (distinto) o el binding
   `FUDIC_UPLOADS`: `FUD1611`; `compatibility_flags` propios se conservan y se añaden los dos.

**Lo preparado**

5. `prepare` de una app con `base` `/` y otra con `/admin/` en un Worker: cada `dist` bajo su base,
   el runtime de las dos fundido en la raíz, `run_worker_first` con sus negaciones.
6. `_headers`: para cada fichero de `examples/basic`, las cabeceras que da `wrangler dev` (directo o
   por el Worker) son las mismas que da `vite preview` en Node.
7. 101 reglas en `assets.headers` traducido, o una línea de 2001 caracteres: `FUD1612`.
8. Dos apps de un Worker con el mismo `base`: `FUD1614`.
9. En un workspace con dos Workers, cada uno lleva el runtime de las dos apps.

**El build**

10. `max-size 300mb` en un `.fudapi` con `cloudflare.limits.body` de `100mb`: `FUD1613` con el campo; con
    `200mb` de límite y `150mb` de campo, nada.
11. Un `src/server` que importa un módulo que el Worker no tiene: `FUD1616` con su fichero y línea.
12. Un Worker por encima de `cloudflare.limits.workerSize`: `FUD1617` con el tamaño.
13. Más ficheros que `cloudflare.limits.files`, o uno de más de 25 MiB: `FUD1618`.
14. Cambiar el fichero de Wrangler regenera `worker-configuration.d.ts` en el siguiente build.

**El Worker, en `wrangler dev`**

15. La suite `preview` de Playwright de `examples/basic` pasa entera en un proyecto nuevo,
    `cloudflare`, contra `fudic preview` de la app con `deploy`: subidas de 200 MB y su cancelación
    incluidas. Donde el test de cancelación mira hoy el directorio temporal de Node, en ese proyecto
    mira el bucket de R2 local (`getPlatformProxy` sobre el mismo fichero de Wrangler).
16. Una página prerenderizada sale con CSP de hashes, sin nonce, con `ETag`; con `If-None-Match`,
    `304`; sus bytes vienen de los estáticos (`CF-Cache-Status`).
17. Un fichero con hash no pasa por el Worker (no aparece en su registro); `/logo.svg` sí, con su
    `Cache-Control` de `assets.headers`.
18. Tres `/sesion/ana` y tres `/sesion/luis` cruzadas: cada respuesta con su usuario.
19. Una subida de 200 MB llega al handler como `File` con su tamaño y su hash, sin el error de
    memoria de §1.3; al terminar, el bucket está vacío; cancelada a medias, también. Tests de
    `r2Spool` en `workerd`: partes de 10 MB, un `File` que no lee nada hasta usarse, `slice()`,
    `release()` tras un error a mitad.
20. `cloudflare:workers` en `src/server`: su `env` es el de Wrangler en `fudic preview`, y el de
    `getPlatformProxy` en `fudic dev` y en `fudic test`, con los mismos bindings.
21. `process.env.X` de una `var` de Wrangler, en `fudic preview` y en `fudic dev`.
22. `FUD1604` no se avisa en el Worker; cualquier otro aviso sí.
23. Un workspace con un Worker para `tienda` y `admin`, y otro con un Worker para cada una: las dos
    formas pasan la suite de `examples/workspace` en `fudic preview`.

**La CLI y el MCP**

24. `fudic new demo --target cloudflare`: `fudic build` y `fudic preview` sin tocar nada; la página
    sale de `workerd`.
25. `fudic add cloudflare` en una app existente, y con `--project` en un workspace.
26. `fudic deploy --dry-run`: todo menos subir, y dice qué subiría.
27. El MCP: `fudic_status` dice el destino y el Worker de cada app; `fudic_add` acepta
    `cloudflare`; `fudic_new` acepta `--target cloudflare`; la guía tiene el capítulo de publicar.

**El despliegue real** (con la cuenta de Pedro)

28. `fudic deploy` de `examples/basic` deja la app en una URL pública: la suite `preview` pasa
    contra ella, salvo la subida de 200 MB, que en Free y Pro da `413` de Cloudflare, como dice la
    documentación de `cloudflare.limits.body`.
29. El secreto se crea en el primer despliegue y el segundo no lo cambia (una sesión abierta sigue
    valiendo).
30. Un cliente que se va a mitad de una página lenta (`/espera`): el Worker ve `request.signal`
    abortado (su registro), y el render se para.
31. En un dominio propio con Early Hints activado, la segunda navegación a una página recibe `103`
    con sus `Link`.
32. Observatory da a la app desplegada la misma nota que en local (A+).
33. HSTS sale en la respuesta HTTPS; `X-Forwarded-*` de Cloudflare no producen `FUD1604`.

**La documentación**

34. Un capítulo de la documentación ("Publicar en Cloudflare") y el tutorial `cloudflare`, con
    cada comando y cada salida sacados de una ejecución real.

## 6. Cobertura

`@fudic/deploy` y `@fudic/cloudflare` nacen con los umbrales al 100 % en las cuatro métricas y
`coverage.include: ['src/**/*.ts']`. La parte de `@fudic/cloudflare/worker` se prueba en `workerd`
(con el pool de Workers de Vitest o con `wrangler dev`) y también cuenta. Los paquetes que se tocan
no bajan; el código nuevo de `@fudic/vite`, `@fudic/cli`, `@fudic/config` y `@fudic/mcp`, al 100 %.

## 7. Fuera de alcance

Nada.

## 8. Decisiones

### 8.1. Tomadas al redactar

- **Workers con ficheros estáticos, no Pages.** Es la forma que Cloudflare recomienda hoy, y la que
  deja elegir qué pasa por el Worker (`run_worker_first`).
- **El HTML de una página estática pasa por el Worker; sus bytes, no.** Por las medidas de §1.3:
  `_headers` no puede llevar una CSP por página más allá de 100 páginas, ni la unión de los hashes
  más allá de unas 25, y la CSP en `<meta>` baja la nota de Observatory. El Worker pide la página a
  la caché de Cloudflare y le pone la cabecera: se paga una invocación por navegación, no se pierde
  la caché. Lo que no es HTML y lleva hash, la mayoría de los bytes de una visita, no toca el
  Worker.
- **Un `dist` más el adaptador, no un build distinto.** El build no cambia por el destino: el
  adaptador toma lo que el build ya escribe (`dist`, `server.mjs`). Así lo que se prueba en Node y
  lo que sube a Cloudflare salen del mismo build.
- **Wrangler hace el empaquetado y la subida.** fudic no reimplementa la API de Cloudflare: prepara
  la carpeta y llama a Wrangler, que el proyecto tiene con versión exacta. Wrangler es también quien
  guarda la sesión.
- **El fichero de Wrangler es del desarrollador, con claves de fudic.** Un desarrollador de
  Cloudflare espera su `wrangler.jsonc`; lo que fudic necesita controlar va aparte y se comprueba.
- **En un workspace, el runtime de todas las apps en cada Worker.** Unos KB repetidos a cambio de
  que dos Workers en un mismo dominio no tengan que saber el uno del otro.
- **`process.env` antes que `env`.** Porque funciona igual en Node y en Cloudflare. `env` queda
  para lo que solo tiene Cloudflare.
- **R2 para las subidas, siempre que la app recibe ficheros.** Sin umbral: una regla de "en memoria
  hasta X MB" sería un límite que el desarrollador no ve hasta que falla. Si la app no recibe
  ficheros, no hay bucket.
- **El MCP no despliega.** `fudic_status`, `fudic_add` y `fudic_new` conocen Cloudflare; subir a
  producción es una acción de la persona, con su sesión de Wrangler, no del agente.
- **Los límites del plan en `fudic.json`, sin nombres de plan.** Los planes de Cloudflare cambian de
  nombre y de cifras; el desarrollador pone las del suyo y el build las comprueba.
- **Un contrato que no habla de Cloudflare** (revisión del 2026-12-10, a petición de Pedro, pensando
  en Netlify y Vercel). Lo común tiene nombres neutros: `group` y no `worker`, y `DeployUnit` es un
  grupo. Lo de cada destino cuelga de su nombre (`deploy.cloudflare.limits`) y lo valida el esquema
  de su adaptador, porque cada plataforma tiene sus propios límites. `@fudic/deploy` clasifica los
  ficheros (`FileKind`) y deja a cada adaptador decidir qué sirve su función. Un adaptador nuevo es
  así su pegamento: la entrada de su función, su configuración, su `preview` y su `deploy`.
- **Lo que este contrato no resuelve para otra plataforma.** Donde la función acepta poco cuerpo por
  petición (en Vercel y en Netlify, unos pocos MB según su documentación), las subidas de SDD-81, que
  pasan por el servidor, no caben: allí el navegador tendría que subir directo al almacenamiento con
  una URL firmada. Eso es el adaptador de esa plataforma y su propia SDD, no un pendiente de esta:
  en Cloudflare las subidas caben, por R2.
