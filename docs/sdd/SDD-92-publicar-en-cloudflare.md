# SDD-92 — Publicar en cualquier sitio: páginas estáticas que se bastan solas, `fudic deploy` y Cloudflare

> **Estado:** `Hecho` (2026-12-23) — [tareas](./SDD-92-Task.md).
> **Paquetes:** `@fudic/vite` · `@fudic/transport` · `@fudic/server` · `@fudic/deploy` (nuevo) ·
> `@fudic/cloudflare` (nuevo) · `@fudic/config` · `@fudic/cli` · `@fudic/mcp` · `@fudic/diagnostics` ·
> la web de fudic · documentación y un tutorial
> **Depende de:** SDD-45 (el runtime publicado), SDD-60 (las funciones de servidor), SDD-73 (el
> `103`), SDD-81 (el servidor y los ficheros), SDD-84 (las cabeceras de la app), SDD-91 (las páginas
> estáticas con hashes) — todas en `Hecho`.
> **Rango de diagnósticos:** `FUD1610`–`FUD1629` (usa `FUD1610`–`FUD1623`).
> **Decisiones de gramática:** ninguna.
> **Origen:** conversación con Pedro del 2026-12-10, y lo medido con `wrangler dev`, con la web de
> fudic y en Chrome, Edge y Firefox (§1.3).
>
> **Qué cambia en una frase.** Una página `ssg` sale del build terminada, con su CSP exacta dentro
> de su propio `<head>`: cualquier servidor de ficheros la sirve bien, sin código. El servidor solo
> lleva lo que se pinta en cada petición. Sobre eso, `fudic deploy` publica con adaptadores, y
> Cloudflare es el primero: sus ficheros desde su caché, y un Worker solo para lo que no es un fichero.

## 1. Contexto y objetivo

### 1.1. Lo que hay hoy

- **Una página `ssg` no se basta sola.** El build la escribe con el marcador del nonce, y es
  `@fudic/server` quien, al servirla, quita el marcador, calcula los hashes y pone la CSP en la
  cabecera (SDD-91). Un servidor de ficheros cualquiera la serviría sin CSP, y con un marcador que
  no significa nada.
- **El servidor carga con todas las rutas.** `.fudic/edge/server.mjs` importa el módulo de cada
  ruta, también de las que nunca se pintan en una petición porque ya están escritas. En la web de
  fudic eso son 23 MB, por 2 rutas que de verdad se pintan en cada petición.
- **Publicar es a mano.** Hoy una app se monta en Node con diez líneas
  (`examples/basic/node-server.mjs`). La CLI reserva el sitio para los destinos (`fudic new --target`,
  SDD-22 §4.6), pero el único es `static` y cualquier otro da `FUD0447`.

### 1.2. Lo que decidió la conversación

- **No pensar en Cloudflare, sino en cualquier sitio.** Lo que se pueda resolver en el build, se
  resuelve en el build, para todos los destinos. Afecta al compilador.
- **Toda página `ssg` sale con su CSP en su `<head>`.** La suya, exacta: un script de un tercero que
  solo usa una ruta no entra en la CSP de las demás. Unir las CSP de varias páginas para que quepan
  en la configuración de un host se descartó: "tercermundista" (Pedro).
- **El servidor solo sirve lo que no es un fichero.** En la web de fudic, las dos páginas de
  diagnósticos, `_error.fud` y las funciones. El resto lo sirve el host desde su caché, con su `304`.
- **El código de servidor de las páginas `ssg` no se sube.** Es "una barbaridad" (Pedro): 23 MB en
  la web.
- **`fudic deploy`, con adaptadores.** Cloudflare es el primero y no el único: el comando y el
  contrato no saben de Cloudflare.
- **Un grupo por app o uno para varias: lo decide cada desarrollador.**
- **Prioridad: publicar la web de fudic en Cloudflare.** Es el primer despliegue real.
- **Se cierra entero.** Nada queda fuera de alcance.

### 1.3. Lo medido

Con `wrangler` 4.172.1 (lleva `workerd`, el motor de Cloudflare), con `examples/basic` y con las
tres apps de `web/` (`site`, `mcp`, `tutorials`):

| Pregunta | Medido |
|---|---|
| ¿Qué es estático en la web? | 247 páginas `ssg` (137 + 30 + 80). Se pintan en cada petición 2 rutas (diagnósticos) y `_error.fud`. Sin Service Worker |
| El código de servidor | `site`: **23 MB** con todas las rutas; con solo las que se pintan en cada petición, **99 KiB** comprimido. `examples/basic` entero: 194 KiB |
| ¿Sirve Cloudflare primero los ficheros y el Worker lo demás? | Sí, sin configurar nada: la página estática sale de los ficheros con `ETag` y `304`; diagnósticos y `404` llegan al Worker |
| ¿Cabe la CSP de cada página en `_headers`? | No: **100 reglas** como máximo y **2000 caracteres por línea**. En la web harían falta 221 reglas exactas |
| ¿Y la CSP en un `<meta>` de la propia página? | **Sí.** Chrome, Edge y Firefox: la página hidrata (componentes definidos, política de Trusted Types creada) sin una sola violación, y un script en línea añadido y no listado queda bloqueado |
| ¿Y Observatory? | Leído en su código (1.7.2): une la CSP de la cabecera y la del `<meta>`, no penaliza el `<meta>`, y toma `frame-ancestors` solo de la cabecera |
| Lo que no vale en `<meta>` | `frame-ancestors`, `report-uri` y `sandbox` (estándar CSP). En `page.headers` son de toda la app: caben en una regla |
| El `Link` de cada página (el `103`) | 3 variantes en `site`, 1 en `mcp`, 2 en `tutorials`; solo cambia el coordinador `fudic-main-…`. Un `Link` por defecto por app y una excepción por página distinta: unas 15 reglas |
| ¿`_headers` respeta "la más específica gana"? | No: **acumula** (`no-cache, public, max-age=31536000, immutable`). Con `! Nombre` en la regla más específica queda solo la suya, si va detrás en el orden de Cloudflare: sus rutas, byte a byte (corregido al publicar, §8.2) |
| `AsyncLocalStorage` (`nodejs_compat`) | Aísla las peticiones: `/sesion/ana` lentas cruzadas con `/sesion/luis` rápidas, cada una con lo suyo |
| `process.env` en el Worker | Trae las `vars` y los secretos de Wrangler, como en Node |
| Una subida de 200 MB | En memoria revienta (`Blob size … exceeds limit 134217728`); por R2 en partes de 10 MB llega con su hash, como un `File` que lee al usarse |
| `getPlatformProxy` de Wrangler | Da los bindings simulados dentro de Node: lo que necesitan `fudic dev` y los tests |
| La web en el Worker | Los diagnósticos fallaban: `src/server/lib/diagnostics.ts` lee los `.md` del disco al servir, y un Worker no tiene disco |
| `request.signal` al irse el cliente | No se ve en local; se mide al desplegar (criterio 37) |

Límites de Cloudflare de su documentación (2026-12): cuerpo de una petición, 100 MB en Free y Pro,
200 MB en Business; Worker comprimido, 3 MB gratis y 10 MB de pago; ficheros estáticos, 20 000 o
100 000 por versión, 25 MiB cada uno.

**La opción `prerender` del plugin** (`fudic({ prerender: false })`, por defecto `true`): no escribe
ninguna página en el build, y lo que sería `ssg` se pinta cuando se pide, como una ruta `sw`. Está en
el README de `@fudic/vite` y en `/docs/vite`, ningún proyecto del repo la usa, y ni la CLI ni
`fudic.json` la exponen. Con ella no hay páginas estáticas: todo pasa por el servidor. Se mantiene;
§4.10 dice qué supone al publicar.

Midiendo salieron y se arreglaron en la sesión cuatro fallos (§4.14): `setSourceMapsEnabled` que
lanza en Cloudflare; `fudic:runtime?inline` que no hidrataba en una página estática (también en
Node); y dos e2e de `examples/basic` que daban por buenas cosas que ya no lo eran.

### 1.4. El objetivo

Que una app de fudic se pueda publicar en cualquier host sin perder nada: ni la caché del edge, ni la
CSP exacta de cada página, ni el `304`, ni el `103`, ni las subidas grandes. Y que publicar sea un
comando.

## 2. Dependencias

- **SDD-91**, con lo que cambió **SDD-93 §8.2** — `staticPage(html)` en `@fudic/transport`: quita
  el marcador y calcula los hashes de lo que va en línea. Los `<script src>` quedan tal cual, sin
  cargador, y los deja entrar el `'self'` de la CSP. Junto a eso, `hashPolicy` y
  `staticPageHeadersFor`, que hoy se llaman al servir.
- **SDD-84** — `page.headers`, `assets.headers`, `sw.headers`; "la más específica gana, cabecera a
  cabecera"; un valor vacío no sale; el `103` lleva la CSP y la `Referrer-Policy`.
- **SDD-81 §3.10** — `createServer(app, options)`, `fetch`, `notFound`, `staticHeaders`,
  `ServerApp.prerendered`; `ServerOptions.spool`, `secret`, `onWarning`.
- **`.fudic/edge/server.mjs`** — `createApp` y `config`, escrito por el build (`server-module.ts`).
- **SDD-45 §4.2** — el runtime bajo `/_fudic/<versión>-<hash>/`, del origen.
- **SDD-81 §3.5** — `Spool`: `put(bytes, meta) → File` y `release()`.
- **SDD-22 §4.6** — `fudic new --target`, `AVAILABLE_TARGETS`, `FUD0447`.
- **BUG-50** — `fudic dev` y `fudic preview` de un workspace: un proxy delante.

## 3. Interfaz pública

### 3.1. La página `ssg`, terminada en el build

El prerender de `@fudic/vite` escribe cada página `ssg` ya en su forma final:

```html
<!DOCTYPE html><html lang="es"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'sha256-…'; style-src 'self' 'sha256-…'; …; require-trusted-types-for 'script'; trusted-types fudic">
…
```

- **El `<meta>` es la CSP de `page.headers` de esa página**, con `'nonce-{nonce}'` rellenado por sus
  hashes (SDD-91 §3.1), menos `frame-ancestors`, `report-uri` y `sandbox`.
- **Va justo detrás de `<meta charset>`**, y antes de cualquier `<script>`, `<style>` o `<link>`: una
  CSP en `<meta>` solo vale para lo que viene después, y `<meta charset>` tiene que seguir en los
  primeros 1024 bytes.
- **Sin nonce y sin marcador**, con sus `<script src>` tal cual (SDD-93 §8.2).
- **`frame-ancestors`, `report-uri` y `sandbox`** van en la cabecera `Content-Security-Policy`, que
  sirve quien sirva la página (§3.5, §4.4). Son de toda la app.
- **Una página que no puede salir sin nonce** se queda como hoy, con su marcador: no es estática y
  la sirve el servidor con nonce (§4.3). Le pasa a una CSP con `'strict-dynamic'`, que ignora
  `'self'`, y a un `<script src>` de otro origen que la CSP no nombra (`staticPageHeadersFor` da
  `null`).

### 3.2. Lo que el build escribe para servirla

Junto a `server.mjs`, `.fudic/edge/deploy.json` describe la app compilada para cualquier servidor o
adaptador:

```ts
interface BuiltApp {
  readonly id: string;
  readonly root: string;                 // the app's folder
  readonly base: string;                 // Vite's base, with its trailing slash
  readonly dist: string;                 // outDir
  readonly server: string;               // .fudic/edge/server.mjs
  readonly runtimePrefix: string;        // `/_fudic/`: the runtime and the libraries' publications (§8.1)
  /** Every prerendered page, by path without `base`. */
  readonly pages: readonly {
    readonly path: string;
    readonly static: boolean;            // false: it kept its nonce marker (§3.1)
    readonly link: readonly string[];    // its `Link` values (the 103)
  }[];
  /** What every page response carries besides its own: page.headers without the CSP's meta part. */
  readonly pageHeaders: Readonly<Record<string, string>>;
  readonly assetsHeaders: ManifestHeaders['assets'];
  readonly swHeaders?: Readonly<Record<string, string>>;
  readonly uploads: boolean;             // some .fudapi declares a `file` field
  readonly maxUpload: number;            // the largest file a call may send; 0 without uploads
  readonly maxUploadField?: string;      // where it is written: serve.uploads.maxFileSize or `<id> <fn>.<slot>`
  readonly deploy?: DeployConfig;        // its `deploy` of fudic.json
}
```

### 3.3. `server.mjs`, solo con lo que se pinta en cada petición

`server.mjs` importa el módulo de una ruta solo si esa ruta se puede pintar en una petición: `ssr`,
`sw`, una `ssg` con parámetros cuyo valor no escrito se pinta (`paramFallback: 'lazy'`), y una `ssg`
cuyos datos pide el Service Worker (`/_fudic/data`, si la app tiene `sw.json` y la ruta `load`).
Además, `_error.fud` y la raíz de funciones. Una ruta `ssg` sin nada de eso va en la tabla con
`renders: false`: el servidor la conoce, pero no la puede pintar.

### 3.4. `@fudic/server`

- **Una página prerenderizada estática se sirve tal cual**: su HTML del build, con `pageHeaders`, sus
  `Link`, un `ETag` (el hash del HTML, guardado por ruta) y `304` a un `If-None-Match` que coincide.
  Ya no se transforma al servir: el `<meta>` lleva la CSP.
- **Una prerenderizada no estática** se sirve como hoy, con nonce nuevo y la CSP en cabecera.
- El `103` de una página estática lleva sus `Link` y la `Content-Security-Policy` de `pageHeaders`
  (la parte que no va en el `<meta>`).
- `staticPage` sigue en `@fudic/transport`; lo llama el prerender.

### 3.5. `fudic.json`: la clave `deploy`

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

Sin `deploy`, `fudic deploy` no publica la app (`FUD1610`). Dos apps con el mismo `group` salen
juntas; en Cloudflare, un grupo es un Worker. `target` y `group` los valida `@fudic/config`;
`deploy.<target>`, el esquema de su adaptador (`Adapter.schema`), con el mismo `FUD0725`.

### 3.6. La CLI

```text
fudic new <name> --target <destino>      # the app ready for that target
fudic add <destino> [--group <name>]     # an app you already have; in a workspace, with --project
fudic build                              # also prepares each group with `deploy` and checks it
fudic preview                            # a group with `deploy` runs as its target would run it
fudic deploy [--project <name>] [--dry-run]
```

- `fudic add <destino>` escribe `deploy` en `fudic.json` y lo que diga el `scaffold` del adaptador.
  `--group` pone el grupo; sin él, el `id` de la app.
- `fudic new --target <destino>` es `new` + `add <destino>`. `AVAILABLE_TARGETS` sale de los
  adaptadores, más `static`.
- `fudic deploy` compila, prepara y publica cada grupo con `deploy`; con `--project`, el grupo de esa
  app entero. `--dry-run` hace todo menos publicar y dice qué publicaría.

### 3.7. El contrato de un adaptador (`@fudic/deploy`)

```ts
/** A group: the apps that go out together (one Worker, on Cloudflare). */
interface DeployUnit {
  readonly name: string;
  readonly apps: readonly BuiltApp[];
}

/** What a file of a unit is: the adapter decides from it who serves it. */
type FileKind = 'immutable' | 'page' | 'dynamic-page' | 'own' | 'other';
// hashed name · static ssg page · ssg page with its nonce marker · worker or manifest · the rest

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

function adapterFor(target: string, projectRoot: string): Promise<Adapter>; // FUD0447, FUD1615
function deployUnits(apps: readonly BuiltApp[]): readonly DeployUnit[];  // by `group`; FUD1614
function assetLayout(unit: DeployUnit): readonly LaidFile[];              // §4.2, each with its FileKind
function headerPlan(unit: DeployUnit): HeaderPlan;                        // §4.4, no host's format
```

`@fudic/deploy` no sabe de ninguna plataforma. Dice qué es cada fichero y qué cabeceras le tocan; qué
sirve el host y qué su función, y en qué formato van las cabeceras, lo decide cada adaptador. El
adaptador se carga del `node_modules` del proyecto (`@fudic/<target>`).

### 3.8. `@fudic/cloudflare`

```ts
// '@fudic/cloudflare': the adapter, in Node.
export const adapter: Adapter;

// '@fudic/cloudflare/worker': what runs in the Worker.
export function createWorker(apps: readonly AppModule[]): ExportedHandler;
export function r2Spool(bucket: R2Bucket): Spool;

// '@fudic/cloudflare/dev': `cloudflare:workers` in Node (dev and tests).
export const env: Record<string, unknown>;
```

Lo que es de la cuenta y no de fudic (dominio y rutas, `vars`, bindings propios, `compatibility_date`,
`observability`) vive en un fichero de Wrangler del desarrollador: `wrangler.jsonc` junto a
`fudic.json` en una app suelta, `wrangler.<group>.jsonc` en la raíz de un workspace. fudic es dueño
de `name` (el `group`), `main`, `assets`, el binding `FUDIC_UPLOADS` y `upload_source_maps`; si el
fichero los escribe con otro valor, `FUD1611`. En `compatibility_flags`, fudic añade
`nodejs_compat` a los que haya, y `enable_request_signal` si la `compatibility_date` es anterior a
2026-11-17 (desde esa fecha viene puesto, y `workerd` avisa de que sobra).

`prepare` escribe:

```text
.fudic/cloudflare/<group>/          # in the app; in a workspace, at the root
├── worker.mjs                      # createWorker([...the apps' server.mjs])
├── wrangler.json                   # the developer's file + what fudic owns
└── assets/                         # what Cloudflare serves
    ├── _headers                    # the header plan, in Cloudflare's format (§4.4)
    ├── _fudic/0.0.1-…/…            # the runtime of every app, fused
    └── <base>/…                    # each app's dist under its base
```

### 3.9. Diagnósticos

| Código | Cuándo | Dónde |
|---|---|---|
| `FUD1610` | `fudic deploy` sin ninguna app con `deploy`, o con `target: "static"` (`dist/` ya se publica en cualquier servidor de ficheros) | CLI |
| `FUD1611` | El fichero de Wrangler escribe una clave de fudic con otro valor | build |
| `FUD1612` | El plan de cabeceras no cabe en `_headers`: más de 100 reglas, una línea de más de 2000 caracteres, o una ruta que Cloudflare serviría con otra cabecera por el orden de sus reglas; dice cuántas y cuál | build |
| `FUD1613` | Un límite de subida (`serve.uploads` o un `max-size`) por encima de `deploy.cloudflare.limits.body`; dice el campo y los dos valores | build |
| `FUD1614` | Dos apps del mismo grupo con el mismo `base` | build |
| `FUD1615` | Falta el adaptador o su herramienta (`wrangler`) en el proyecto; dice el comando que los instala | CLI, build |
| `FUD1616` | El código de servidor importa algo que el Worker no tiene: el error de empaquetado de Wrangler, con fichero y línea de `src/server` | build |
| `FUD1617` | El Worker comprimido pasa de `deploy.cloudflare.limits.workerSize`; dice el tamaño | build |
| `FUD1618` | Los ficheros pasan de `deploy.cloudflare.limits.files`, o uno de 25 MiB; dice cuál | build |
| `FUD1619` | `wrangler` falló al publicar: su mensaje, sin su pila | CLI |
| `FUD1620` | `page.headers` y `assets.headers` escriben la misma cabecera con valores distintos, y el host sirve las páginas como ficheros: no las puede distinguir; dice la cabecera y los dos valores | build |
| `FUD1621` | Dos apps de un grupo encuentran ficheros de Wrangler distintos; dice el grupo y los ficheros | build |

Cada código es un fichero en `@fudic/diagnostics/src/codes/` con su `.md`.

## 4. Comportamiento

### 4.1. Quién sirve qué

| Petición | La sirve |
|---|---|
| Un fichero del build: los que llevan hash, las páginas `ssg` estáticas, `/logo.svg`, `fudic-sw.js`, `fudic-routes.json` | El host, desde su caché, con sus cabeceras (§4.4), su `ETag` y su `304` |
| Una ruta que se pinta en cada petición, `/_fudic/fn`, `/_fudic/rule`, `/_fudic/csrf`, `/_fudic/data`, `_error.fud`, el `404` | El servidor |
| Una página `ssg` no estática (§3.1) | El servidor, con nonce, a partir de su HTML |

En Node, `nodeApp` ya hace ese reparto (primero el servidor, luego los ficheros, luego el `404`); en
Cloudflare lo hace Cloudflare solo: sirve lo que existe como fichero y llama al Worker para lo demás.
Las páginas no estáticas son la única excepción, y van en `run_worker_first` por su ruta exacta.

### 4.2. Los ficheros, colocados

- Cada `dist` bajo su `base`; el runtime (`_fudic/…`) fundido en la raíz, porque es del origen.
- En un workspace, cada grupo lleva la unión del runtime de todas las apps con `deploy` de la
  carpeta donde se juntan los grupos que se publican: dos grupos en un mismo dominio, publicados
  juntos, reciben cada uno las peticiones de `/_fudic/` que les tocan (§8.2).
- Dos apps de un grupo con el mismo `base`: `FUD1614`.

### 4.3. Las páginas `ssg`, en el build

1. El prerender pinta la página como hoy, con el marcador.
2. `staticPage` la deja sin nonce, con sus hashes. Si no puede, se queda como está y su
   `pages[].static` es `false`.
3. La CSP de `page.headers` con sus hashes se parte en dos: lo que vale en `<meta>` va al `<meta>`
   detrás de `<meta charset>`; `frame-ancestors`, `report-uri` y `sandbox` van a `pageHeaders`.
4. El HTML resultante es lo que se escribe en `dist`.

Un script en línea que solo usa una página tiene su hash solo en la CSP de esa página. Un
`<script src>` de otro origen deja la página sin estática, salvo que la CSP de `page.headers` ya
nombre ese origen (SDD-93 §8.2).

### 4.4. Las cabeceras de lo que sirve el host

`headerPlan` resuelve, sin formato de ningún host, qué cabeceras lleva cada fichero:

- **`assets.headers`**, "la más específica gana, cabecera a cabecera", con el `base` delante.
- **`pageHeaders` de cada app**, para todas sus páginas: una regla por app. Si una cabecera de
  `pageHeaders` la escribe también `assets.headers` con otro valor, el host no puede distinguir una
  página de un fichero: `FUD1620`. Con el mismo valor (en la web, `X-Content-Type-Options` y
  `Cross-Origin-Resource-Policy`), no pasa nada.
- **El `Link` de cada página**: el más repetido como regla de la app, y una excepción por cada
  página que lleva otro.
- **`sw.headers`** para el Service Worker, y `no-cache` para él y el manifiesto (SDD-20 §4.11).

Cloudflare lo escribe en `_headers`: `/**` es `/*`; las reglas, en el orden en que Cloudflare las
aplica (sus rutas, byte a byte), y en cada una `! Nombre` antes de una cabecera que ya escribe una
anterior (`_headers` acumula, §1.3); un valor vacío es solo `! Nombre`. La raíz de una app va antes
que su `<base>*`: lo que la raíz también escribe pasa a `<base>:fudic*`, que casa con todo lo de
debajo menos la raíz y va detrás. Lo escrito se comprueba simulando Cloudflare ruta a ruta contra el
plan; una ruta que saldría con otra cabecera, más de 100 reglas o una línea de más de 2000
caracteres, `FUD1612`. En la web de fudic salen 31 reglas.

### 4.5. El Worker

```js
import { createWorker } from '@fudic/cloudflare/worker';
import * as site from '../../web/apps/site/.fudic/edge/server.mjs';
import * as mcp from '../../web/apps/mcp/.fudic/edge/server.mjs';
import * as tutorials from '../../web/apps/tutorials/.fudic/edge/server.mjs';
export default createWorker([{ ...site, base: '/' }, { ...mcp, base: '/mcp/' }, { ...tutorials, base: '/tutorials/' }]);
```

`createWorker`, por cada petición que le llega:

1. Elige la app por el `base` más largo que empieza la ruta.
2. Le pide la respuesta a su servidor; si no es suya, `notFound`.
3. Crea el servidor una vez por isolate, con su `config` y:
   - `prerendered(path)`: el HTML de una página no estática, con `env.ASSETS.fetch`;
   - `secret`: `process.env.FUDIC_SECRET`;
   - `spool`: `r2Spool(env.FUDIC_UPLOADS)` si la app recibe ficheros, la de memoria si no;
   - `onWarning`: todo menos `FUD1604`, porque en un Worker `request.url` ya es la URL pública.

El `103` lo genera Cloudflare (Early Hints) a partir de los `Link` de las respuestas, del Worker y
de los ficheros. La compresión también es suya.

**Los módulos se cargan al arrancar, no en la primera petición.** El plan gratuito da 10 ms de CPU
por petición. Medido en Node (i7-1165G7, media de 200): una página de diagnósticos, 7,4 ms; la
lista, 6,8 ms; el `404`, 7,6 ms. Pero la primera petición de un servidor recién creado gastó 140 ms,
porque evalúa ahí los módulos de sus rutas. `worker.mjs` crea los servidores y carga los módulos de
todas sus rutas en el ámbito global, que Cloudflare cuenta como arranque (con su propio límite) y no
como CPU de una petición.

### 4.6. Las subidas, en R2

Una app que recibe ficheros, en Cloudflare, los espera en R2:

- `r2Spool` escribe cada fichero por partes de 10 MB (subida multiparte): nunca hay más de una parte
  en memoria.
- El handler recibe un `File` cuyos bytes siguen en R2: `size`, `name` y `type` sin leer nada;
  `stream()`, `arrayBuffer()`, `text()` y `slice()` leen al usarse.
- `release()` borra lo que puso la petición, también si se canceló a medias.
- El bucket es `<group>-uploads`, binding `FUDIC_UPLOADS`; `fudic deploy` lo crea si falta, y en
  `fudic preview` Wrangler lo simula.
- Un límite de subida por encima de `deploy.cloudflare.limits.body`: `FUD1613`.

### 4.7. Lo que la app lee del entorno

- `process.env` trae `vars` y secretos, en Cloudflare igual que en Node: es la forma recomendada.
- Los bindings propios de Cloudflare se leen con `import { env } from 'cloudflare:workers'`; el build
  del servidor deja `cloudflare:*` como import (`Adapter.external`).
- En `fudic dev` y en los tests, `cloudflare:workers` es `@fudic/cloudflare/dev`, con el `env` de
  `getPlatformProxy` y el mismo fichero de Wrangler.
- **Lo que el servidor lee del disco al servir no existe en un Worker.** Lo que haga falta, se
  importa y entra en el build. La web de fudic lo hacía con los `.md` de los diagnósticos: pasan a
  importarse (§4.13).

### 4.8. El secreto

`fudic deploy` mira con `wrangler secret list` si el Worker tiene `FUDIC_SECRET`; si no, sube uno de
32 bytes aleatorios con el despliegue (`--secrets-file`, un fichero temporal que se borra). Uno que
ya existe no se toca: cambiarlo invalidaría las sesiones abiertas.

### 4.9. El build, `fudic preview` y `fudic deploy`

- **El build** de cada app escribe sus páginas terminadas (§4.3), `server.mjs` (§3.3) y
  `deploy.json`. Es así con o sin `deploy`, para cualquier host.
- **`fudic build`**, con `deploy`, además prepara cada grupo y, en Cloudflare, lo empaqueta con
  `wrangler deploy --dry-run --outdir`: de ahí `FUD1616` y `FUD1617`. Un error hace fallar el build.
  La preparación es de la CLI porque un grupo puede juntar varias apps.
- **`fudic preview`**, con `deploy`, sirve cada grupo con el `preview` de su adaptador (en Cloudflare,
  `wrangler dev`), detrás del proxy de BUG-50. Sin `deploy`, como hoy.
- **`fudic deploy`**: `fudic build`; por cada grupo, bucket y secreto si hacen falta y
  `wrangler deploy --config .fudic/cloudflare/<group>/wrangler.json`; la URL de cada Worker; si
  Wrangler falla, `FUD1619`. La sesión es de Wrangler (`wrangler login` o `CLOUDFLARE_API_TOKEN`).
- `fudic add cloudflare` deja en el `tsconfig.json` los tipos de `wrangler types`, que el build y
  `fudic dev` regeneran cuando cambia el fichero de Wrangler.

### 4.10. Con `prerender: false`

No hay páginas `ssg`: lo que lo sería se pinta en cada petición, con nonce y la CSP en cabecera, y
`server.mjs` lleva todas esas rutas. Se puede publicar igual; en Cloudflare, el Worker carga con
ellas y `FUD1617` avisa si pasa del límite. La opción no cambia.

### 4.11. Node

`nodeApp` no cambia de forma: el servidor, luego los ficheros, luego el `404`. Lo que cambia es lo
que sirve: las páginas `ssg` ya terminadas (§3.4). El ejemplo `node-server.mjs` sigue valiendo tal
cual.

### 4.12. La web de fudic, primer despliegue

Un grupo, `fudic`, con `site` en `/`, `mcp` en `/mcp/` y `tutorials` en `/tutorials/`. Su Worker
lleva los diagnósticos de `site`, las tres `_error.fud` y nada más.

### 4.13. Los diagnósticos de la web, sin disco

`web/apps/site/src/server/lib/diagnostics.ts` resuelve la carpeta de `@fudic/diagnostics` con
`createRequire` y lee cada `FUDnnnn.md` al servir. Pasa a importarlos en el build: el catálogo de
`.md` entra en el módulo del servidor, y `explain` lo lee de memoria. `@fudic/diagnostics/explain`
acepta, además de una carpeta, el catálogo ya cargado.

### 4.14. Lo que ya se arregló al medir

- **`setSourceMapsEnabled`** (`@fudic/vite`, `api-root.ts`), dentro de un `try`.
- **El módulo en línea de una página estática** (`@fudic/transport`, `static-page.ts`): un cargador
  que lo crea con su texto, por `createScript`; su hash y el del cargador en la CSP; `async = false`
  antes de los atributos. Probado en Chrome, Edge y Firefox. **Sustituido por SDD-93 §8.2:** sin
  cargador; el módulo en línea va por su hash y lo que importa, por `'self'`.
- **Los e2e de `examples/basic`**: cabeceras (el nonce en una página SSR; la estática, con hashes,
  `ETag` y `304`) y `forms` (la cuenta de envíos se espera, por BUG-62).

## 5. Criterios de aceptación

**La página `ssg`, terminada en el build** (para cualquier host)

1. Toda página `ssg` estática de `examples/basic` y de la web sale de `dist` sin nonce, sin
   marcador, con un `<meta http-equiv="Content-Security-Policy">` justo detrás de `<meta charset>` y
   antes de cualquier `<script>`, `<style>` o `<link>`.
2. Ese `<meta>` es la CSP de `page.headers` con los hashes exactos de la página, y sin
   `frame-ancestors`, `report-uri` ni `sandbox`.
3. Dos páginas con scripts distintos tienen CSP distintas: el hash de un script en línea que solo
   usa una página solo aparece en la CSP de esa página.
4. Una página con un `<script src>` de otro origen que la CSP no nombra conserva su marcador, y su
   `pages[].static` es `false`.
5. Chrome, Edge y Firefox cargan páginas `ssg` de la web servidas como ficheros, sin ninguna
   violación de la CSP, con el runtime arrancado y la política `fudic` creada; un script en línea
   añadido y no listado queda bloqueado (contraprueba).
6. `deploy.json` lleva cada página con su `Link` y si es estática, `pageHeaders` y lo demás de §3.2.

**El servidor**

7. `server.mjs` solo importa los módulos de §3.3: en la web, los diagnósticos, `_error.fud` y la raíz
   de funciones; una ruta `ssg` sin pintado en petición va con `renders: false`.
8. En Node (`fudic preview` sin `deploy`), una página `ssg` estática sale tal cual del build, con
   `pageHeaders`, sus `Link`, `ETag` y `304`; su `103` lleva sus `Link` y la CSP de `pageHeaders`.
9. Una página `ssg` no estática sale con nonce nuevo, como hoy.
10. Con `prerender: false`, la app se construye y se sirve en Node y en `wrangler dev` sin páginas
    estáticas.

**El contrato, la configuración y lo preparado**

11. `deploy` se valida: `target` y `group` con `@fudic/config`, `deploy.cloudflare` con el esquema de
    su adaptador (`FUD0725`); `group` por defecto es el `id`.
12. `fudic deploy` sin ninguna app con `deploy`, o con `static`: `FUD1610`, exit 1.
13. Un `target` sin adaptador instalado: `FUD1615` con el comando; uno que no existe: `FUD0447`.
14. Un fichero de Wrangler con `main`, `assets`, `name` distinto o `FUDIC_UPLOADS`: `FUD1611`.
15. `assetLayout` de dos apps (`/` y `/admin/`) en un grupo: cada `dist` bajo su base, el runtime
    fundido; en un workspace con dos grupos, cada uno con el runtime de las dos.
16. Dos apps de un grupo con el mismo `base`: `FUD1614`.
17. `headerPlan`: cada fichero de `examples/basic` y de la web recibe en `wrangler dev` las mismas
    cabeceras que en Node.
18. 101 reglas, o una línea de 2001 caracteres: `FUD1612`. La web entera cabe.
19. `page.headers` y `assets.headers` con la misma cabecera y valores distintos: `FUD1620`.

**El build con Cloudflare**

20. `max-size 300mb` con `cloudflare.limits.body` de `100mb`: `FUD1613`; con `200mb` y `150mb`,
    nada.
21. Un `src/server` que importa un módulo que el Worker no tiene: `FUD1616` con fichero y línea.
22. Un Worker por encima de `cloudflare.limits.workerSize`: `FUD1617`.
23. Más ficheros que `cloudflare.limits.files`, o uno de más de 25 MiB: `FUD1618`.
24. Cambiar el fichero de Wrangler regenera `worker-configuration.d.ts`.

**En `wrangler dev`**

25. La web de fudic en `fudic preview`: cada página `ssg` la sirve Cloudflare (no aparece en el
    registro del Worker), con su CSP en `<meta>`, sus cabeceras, `ETag` y `304`; los diagnósticos y
    el `404` los pinta el Worker; el Worker pesa unos 215 KiB comprimido (las tres apps y el
    catálogo de diagnósticos).
26. La suite `preview` de `examples/basic`, en un proyecto `cloudflare` de su Playwright contra
    `fudic preview`, pasa entera; el test de cancelación de subidas mira el bucket de R2 local.
27. Tres `/sesion/ana` y tres `/sesion/luis` cruzadas: cada respuesta con su usuario.
28. Una subida de 200 MB llega como `File` con su tamaño y su hash, sin error de memoria; al
    terminar y al cancelar, el bucket queda vacío. Tests de `r2Spool` en `workerd`.
29. `cloudflare:workers`: su `env` es el de Wrangler en `fudic preview` y el de `getPlatformProxy`
    en `fudic dev` y en los tests; `process.env.X` de una `var`, en los dos.
30. `FUD1604` no se avisa en el Worker; cualquier otro aviso sí.
31. Un workspace con un grupo para `tienda` y `admin`, y otro con un grupo para cada una: las dos
    formas pasan la suite de `examples/workspace`.

**La CLI y el MCP**

32. `fudic new demo --target cloudflare`: `fudic build` y `fudic preview` sin tocar nada.
33. `fudic add cloudflare` en una app existente, y con `--project` en un workspace.
34. `fudic deploy --dry-run`: todo menos publicar, y dice qué publicaría.
35. El MCP: `fudic_status` con el destino y el grupo de cada app; `fudic_add` y `fudic_new` con los
    destinos; la guía con el capítulo de publicar.

**El despliegue real** (con la cuenta de Pedro)

36. `fudic deploy` de la web de fudic: sus tres apps en una URL pública; cada página `ssg` desde la
    caché de Cloudflare (`CF-Cache-Status`) con su CSP en `<meta>` y `304`; los diagnósticos desde el
    Worker. `examples/basic` se publica solo para medir lo que solo se ve publicado (criterio 37 y lo
    demás de este bloque que lo necesite) y se borra después (Pedro, 2026-12-11). El plan con que se
    publica lo decide Pedro al publicar (pagar uno vale): según el plan, su subida de 200 MB llega
    o recibe el `413` de Cloudflare. Su suite corre contra
    `wrangler dev` (criterio 26).
37. Un cliente que se va a mitad de `/espera`: el Worker ve `request.signal` abortado y el render
    se para.
38. El secreto se crea en el primer despliegue y el segundo no lo cambia.
39. En un dominio propio con Early Hints, la segunda navegación a una página `ssg` y a una de
    diagnósticos recibe su `103` con sus `Link`.
40. Observatory da a la web desplegada A+, como en local.
41. HSTS sale por HTTPS; las cabeceras de proxy de Cloudflare no producen `FUD1604`.
42. La web en el plan gratuito de Workers: el panel de Cloudflare da a las peticiones del Worker
    (diagnósticos y `404`) una CPU por debajo de 10 ms, también la primera de un isolate nuevo, y
    ningún error 1102 (límite de CPU) en una ronda por todos los códigos.

**La documentación**

43. La documentación (la página `ssg` con su CSP en `<meta>`, publicar con `fudic deploy`, Cloudflare)
    y el tutorial `cloudflare`, con cada comando y cada salida de una ejecución real.

## 6. Cobertura

`@fudic/deploy` y `@fudic/cloudflare` nacen con los umbrales al 100 % en las cuatro métricas y
`coverage.include: ['src/**/*.ts']`; la parte de `@fudic/cloudflare/worker` se prueba en `workerd` y
cuenta. Los paquetes que se tocan no bajan, y su código nuevo va al 100 %.

## 7. Fuera de alcance

Nada.

## 8. Decisiones

### 8.1. Tomadas al redactar

- **La CSP de una página `ssg` en su `<meta>`, para todos los hosts** (Pedro). Es la única forma de
  que cada página lleve exactamente la suya en un host que sirve ficheros: la configuración de
  cabeceras de los hosts no escala a una regla por página (Cloudflare, 100 reglas). Lo que el
  `<meta>` no admite es de toda la app y va en cabecera. Medido en tres navegadores y leído en
  Observatory (§1.3).
- **Unir CSP de varias páginas, no.** Pedro lo descartó: una página no tiene por qué permitir lo que
  solo usa otra.
- **Los hashes, en el build y no al servir.** Revierte la primera decisión de SDD-91 §8.1. Allí se
  calculaban al servir para no tocar el manifiesto; aquí la página tiene que bastarse sola.
- **`server.mjs` solo con lo que se pinta en cada petición, para todos.** No es cosa de Cloudflare:
  Node tampoco necesita el código de una página ya escrita.
- **El host sirve primero los ficheros.** Es lo que hace Cloudflare sin configurar nada y lo que
  `nodeApp` ya hacía en Node.
- **`prerender: false` se queda** (§4.10): cambia de dónde salen las páginas, no si se pueden
  publicar.
- **Workers con ficheros estáticos, no Pages**, y **Wrangler empaqueta y publica**: fudic prepara la
  carpeta y llama a la versión exacta del proyecto.
- **El fichero de Wrangler es del desarrollador**, con unas claves de fudic que se comprueban.
- **En un workspace, el runtime de todas las apps en cada grupo**: unos KB repetidos a cambio de que
  dos grupos en un dominio no tengan que saber el uno del otro.
- **`process.env` antes que `env`**, porque vale igual en Node y en Cloudflare.
- **R2 para las subidas siempre que la app recibe ficheros**, sin umbral de memoria que el
  desarrollador no ve hasta que falla.
- **El MCP no publica**: conoce los destinos; publicar es de la persona, con su sesión.
- **Un contrato sin nombres de Cloudflare**: `group`, `deploy.<target>`, `FileKind`, `headerPlan`.
  Un adaptador nuevo es su pegamento. Donde la función acepte poco cuerpo por petición (Vercel y
  Netlify, unos pocos MB según su documentación), las subidas tendrían que ir directas al
  almacenamiento: eso es la SDD de ese adaptador, no un pendiente de esta.

### 8.2. Tomadas al implementar

- **`finishPage(html, headers)` en `@fudic/transport`** hace los pasos 2 y 3 de §4.3 y lo llama el
  prerender; `splitPolicy` parte la CSP y `staticPageHeaders` da `pageHeaders`. `etagOf` es el
  `ETag` de un HTML, el mismo en cualquier host.
- **Una `Content-Security-Policy-Report-Only` que pide nonce deja la página sin estática**: un
  `<meta>` no la admite y por página no cabe en ninguna cabecera. Sin `{nonce}`, va tal cual en
  `pageHeaders`.
- **Dónde va el `<meta>`**: detrás de `<meta charset>`; si no lo hay antes del primer `<script>`,
  `<style>` o `<link>`, detrás de `<head>`, `<html>` o el doctype; y si nada de eso, justo antes
  del primer recurso. Así cualquier página prerenderizada queda estática si puede ir sin nonce.
- **El servidor distingue por el marcador**: una página prerenderizada sin él es estática y sale
  tal cual con `pageHeaders`; con él, con nonce nuevo. No necesita `deploy.json`.
- **`runtimePrefix` es `/_fudic/`**, no el de la versión: bajo él van también las publicaciones de
  las librerías, y el adaptador funde la carpeta entera.
- **`maxUpload` es el fichero más grande que admite una llamada**: el mayor de
  `serve.uploads.maxFileSize` (10 MB por defecto) y cada `max-size`. `maxUploadField` dice dónde
  está escrito, para que `FUD1613` lo nombre. Lo calcula `uploadsOf` de `@fudic/api`, la misma
  lectura que escribe `fileLimits` en el módulo de servidor.
- **Una `ssg` con `layout` cuenta como con `load`** para §3.3: el Service Worker pide sus datos
  igual. Y en el build del workbench `server.mjs` lleva todas las rutas: pinta cada criterio.
- **Las páginas de redirección sin prefijo de idioma** (SDD-58 §4.5) también salen terminadas y
  van en `pages`, sin `Link`.
- **`BuiltApp` vive en `@fudic/deploy`** (`@fudic/vite` lo reexporta como tipo y lo escribe), con
  `ownFiles` (el manifiesto y el worker: `own` en `FileKind` y `no-cache` en el plan) además de
  §3.2; las rutas, con `/`.
- **`adapterFor` devuelve el adaptador o el diagnóstico**, sin lanzar: busca `@fudic/<target>`
  subiendo por los `node_modules` del proyecto. Uno de `KNOWN_TARGETS` que falta es `FUD1615`;
  cualquier otro, `FUD0447`. `fudic add` usa el del proyecto o, si aún no lo tiene, el que lleva
  la CLI.
- **`deployUnits` devuelve `{ units, diagnostics }`**, y cada `DeployUnit` lleva `runtime`: las
  apps cuyo runtime funde (§4.2). Dos apps de un grupo con destinos distintos: `FUD0725`
  (`deploy`), "un grupo, un destino".
- **`FileKind`**: `immutable` es el runtime (`/_fudic/`) y el `assets/` de Vite.
- **`headerPlan`**: `pageHeaders` y el `Link` común van en la regla `<base>**` de cada app, y las
  excepciones de `Link` como regla exacta de la página. Una app dentro del `base` de otra apaga en
  su `<base>**` (valor `''`) lo que la de fuera escribe y ella no.
- **Los módulos de la plataforma en Node**: en dev, por el `resolveId` del plugin; en el
  prerender y en `vite preview`, enseñándoselos al cargador de Node (`module.register`), porque
  ahí se importa `.fudic/edge` tal cual.
- **`fudic add <destino>`** pone los paquetes del adaptador en `devDependencies` y sus tipos en
  `compilerOptions.types`; `fudic new --target` lanza ese mismo `add` tras instalar.
- **`fudic preview`** con grupos: cada grupo arranca una vez y todas sus apps van a su puerto
  detrás del proxy.
- **Con `prerender: false` tampoco se escriben las rutas con `paths()` en `lazy`** (hallazgo de
  la sesión de tests): ninguna página sale del build.
- **`createWorker(apps, env)`** recibe el `env` de `cloudflare:workers` (lo importa `worker.mjs`),
  y devuelve `{ fetch, ready }`: `ready` se cumple con los módulos de todas las rutas que se
  pintan, y `worker.mjs` lo espera en su nivel superior (`await worker.ready`), que es el arranque.
  Cada `AppModule` lleva su `base` y `uploads` de `deploy.json`. Lo que ninguna app responde, un
  `404` de texto.
- **`r2Spool(bucket)`** acepta cualquier objeto con la forma de `R2Bucket` que usa (`put`, `get`,
  `delete`, `createMultipartUpload`). Un fichero de una sola parte va con un `put`; uno mayor, por
  multiparte con partes iguales de 10 MB, como pide R2. El `File` es una subclase de `File` cuyos
  `size`, `stream()`, `arrayBuffer()`, `text()`, `bytes()` y `slice()` leen de R2 por rango.
- **`@fudic/cloudflare/dev`** toma el fichero de Wrangler de la app (`wranglerFileOf`: el suyo o
  `wrangler.<group>.jsonc` subiendo hasta la raíz) y `getPlatformProxy` con `persist`.
- **`DeployIo.start`**: el preview necesita un proceso que siga vivo (`wrangler dev`); devuelve
  `{ exited, stop }` y manda cada línea a quien lo arranca.
- **`_headers`**: cada cabecera que también escribe una regla anterior en el orden de Cloudflare se
  limpia antes con `! Nombre`, haya solape o no (limpiar de más no cambia nada). Cuenta como regla
  solo la que escribe algo.
- **`_headers` en el orden de Cloudflare** (hallado al publicar, tarea 44): Wrangler ordena las
  reglas por su ruta, byte a byte (`orderHeaderRulesForAssetWorker`), sin mirar el orden del
  fichero; cada `!` borra lo de las anteriores y una cabecera repetida se suma. `/` iba antes que
  `/*`, y la portada salía con dos `Link` (dos `fudic-main-…` descargados); en `/tutorials/` el
  `! Link` de `/tutorials/*` borraba el suyo. Lo de §1.3 se midió solo con páginas que no son la
  raíz. Ahora: la regla general de una app cede a `<base>:fudic*` (un segmento, así que no casa con
  la raíz, y `:` va detrás de `*`) lo que su raíz también escribe; y `headersFile` simula Cloudflare
  con cada ruta que sirve contra `headersAt` del plan (`@fudic/deploy`). Lo que no cuadra es
  `FUD1612` (`problem: 'order'`): le pasaría a una ruta que empieza por un dígito, `-` o `.` justo
  detrás de su `base` con un `Link` propio, que va antes de `<base>:fudic*`. En la web, las 247
  páginas en `wrangler dev` con su `Link` exacto, 31 reglas.
- **Los mapas del runtime, como diga la app** (Pedro, tarea 44): se publicaban siempre, con el
  TypeScript del framework dentro (`sourcesContent`), aunque la app no pidiera mapas. Ahora
  `piecesToCopy` sigue el `build.sourcemap` de la app con el mismo `emitPlan` de los builds
  anidados: por defecto (`false`) ni mapa ni `sourceMappingURL`; `true`, al lado y nombrado;
  `'hidden'`, al lado sin nombrar; `'inline'`, dentro. Cada modo publica otros bytes bajo la URL,
  así que el modo entra en su huella (`runtimePieces`): `true` es el paquete tal cual, y cualquier
  otro suma su nombre. Una URL, unos bytes, también entre apps de un origen con modos distintos.
- **El runtime fundido, solo de donde se juntan los grupos que salen** (tarea 44): la web publicó
  el runtime de `examples/basic` y `examples/workspace` (`forms`, `di`, `http`, `ssr`,
  `example-ui`, con sus mapas de un build antiguo), porque desde `web/` el workspace de pnpm es el
  repo entero. Ahora cada grupo lleva el runtime de las apps construidas en la carpeta común de
  los grupos que se publican (`commonDir` en `prepareGroups`). Dos grupos de un mismo origen se
  publican juntos desde su carpeta común (`examples/workspace`). La web pasó de 402 ficheros
  (58 mapas) a 295, ninguno de fuera.
- **La cabecera de las páginas terminadas, estricta por sí misma** (Pedro, tarea 47: «salir de esta
  sesión sin ese mensaje en Lighthouse»). Lighthouse (`csp-xss`, leído en su código 12.8.2) avisa
  de una CSP en `<meta>` si la de la cabecera, sola, no es estricta, y solo llevaba
  `frame-ancestors`. Ahora el build junta los hashes de los scripts en línea de todas las páginas
  que termina y la cabecera lleva además `script-src`, `object-src` y `base-uri` de `page.headers`
  con esos hashes (`staticPageHeaders(headers, scripts)`; `default-src` y `style-src` no, que
  bloquearían lo que cada `<meta>` deja pasar). No es unir las CSP de las páginas (§8.1): el
  navegador aplica las dos y un script corre solo si lo dejan ambas, así que cada página sigue con
  exactamente lo suyo. Viaja como `headers.static` en el manifiesto, `server.mjs` y `deploy.json`
  (el manifiesto se emite tras el prerender: Rolldown no deja cambiar un asset ya emitido). En la
  web, 2 hashes por app; en `wrangler dev`, Lighthouse sin avisos de CSP y sin errores de consola.
- **`'unsafe-inline'` junto al nonce en la plantilla** (Pedro, tarea 47): Lighthouse pedía el
  respaldo para navegadores anteriores al nonce. Quien conoce nonce o hashes lo ignora,
  Observatory 1.7.2 lo descarta si los hay, y `hashPolicy` ya lo quita de una directiva sin hashes.
- **Wrangler, del proyecto y no `peer` de `@fudic/cloudflare`** (hallado escribiendo el tutorial):
  la CLI depende del adaptador, y al instalarse Wrangler el `peer` movía el adaptador y la CLI a otra
  carpeta de pnpm; en Windows `fudic add cloudflare` acababa con «El sistema no puede encontrar la
  ruta especificada» y código 1, por el `fudic.cmd` reescrito bajo `cmd`. `@fudic/cloudflare/dev`
  importa el Wrangler del proyecto (`importFromProject` de `@fudic/deploy`), como el build ya
  ejecutaba su binario. Sustituye a «`wrangler` va como `peerDependency` exacta y opcional».
- **Las salidas, legibles**: `prepared` y `nothing published` dan la ruta relativa a donde se lanza
  el comando (`shownPath`), y `fudic new --target` dice `fudic add cloudflare`, no las rutas de
  Node y de `bin.js` de la máquina (`PlanCommand.shown`).
- **El `ETag` del HTML en `workers.dev`**: al publicar la web por primera vez (tarea 44) el HTML
  salió sin `ETag`, y se achacó a que la zona de `workers.dev` reescribe el HTML, sin comprobarlo.
  Medido el 2026-12-17 por la tarde (Pedro lo vio en el navegador): las páginas llevan `ETag`, débil
  si van comprimidas, en `MISS` y en `HIT`, y responden `304`. Ningún cambio de fudic entre las dos
  publicaciones toca el `ETag` ni el `Cache-Control`, y la documentación de Cloudflare no dice nada
  de `workers.dev`: la causa de aquella vez no está demostrada. Lo que sí documenta Cloudflare: en una
  zona con Email Obfuscation, Automatic HTTPS Rewrites o Rocket Loader quita el `ETag`; en el dominio
  propio se apagan, o "Respect Strong ETags" en una Cache Rule. La página de Cloudflare y la guía del
  MCP decían lo contrario para `workers.dev`; corregidas.
- **`wrangler.json`**: `assets.html_handling` es `drop-trailing-slash` (`/about/index.html`
  responde en `/about`, la URL de fudic) y `not_found_handling` es `none`; `run_worker_first`
  lleva la ruta exacta de cada página no estática. Sin `compatibility_date` en el fichero del
  desarrollador, `2026-12-01`.
- **Dónde se prepara un grupo**: junto a su fichero de Wrangler; sin él, en su única app o donde se
  juntan sus apps.
- **`worker.mjs` importa `@fudic/cloudflare/worker` por su ruta** en el paquete instalado, no por
  nombre: el directorio preparado puede estar fuera de cualquier `node_modules`.
- **El tamaño del Worker** es la suma de lo que Wrangler deja en `--outdir`, comprimido con gzip.
- **El preview** escribe `.dev.vars` junto a lo preparado: el del desarrollador más un
  `FUDIC_SECRET` aleatorio si no trae uno.
- **El secreto**: se mira con `wrangler secret list --name <group>`; si falla (el Worker aún no
  existe) se cuenta como que no hay, y va uno nuevo con `--secrets-file`.
- **`fudic add cloudflare`**: el fichero de Wrangler va como dice §3.8: `wrangler.jsonc` junto a
  `fudic.json` en una app suelta; en un workspace, siempre `wrangler.<group>.jsonc` en su raíz,
  también para un grupo de una sola app (si no, una segunda app que se une al grupo crea otro
  fichero). Si la app ya encuentra el del grupo en una carpeta de encima, se usa ese. Un fichero
  del grupo puede moverse a mano a cualquier carpeta de encima de todas sus apps (`web/`,
  `examples/workspace/`): se busca subiendo. Si dos apps de un grupo encuentran ficheros
  distintos, `FUD1621`. `@fudic/cloudflare` va a la versión de fudic que ya usa el proyecto (`workspace:*` dentro
  del repo) y `wrangler` a 4.172.1. Los tipos de Wrangler entran por el `include` del
  `tsconfig.json`, no por `compilerOptions.types`, que dejaría fuera los demás `@types`; se
  generan con rutas relativas, el mismo fichero en cualquier máquina. La CLI depende de
  `@fudic/cloudflare`: es la que lo instala en una app que aún no lo tiene.
- **`examples/basic` se publica para medir y se borra** (Pedro, 2026-12-11): solo para lo que no se
  ve en local (`request.signal` en `/espera`, criterio 37); medido, Pedro lo borra. Su
  `deploy.cloudflare.limits.body` es `300mb`, el de su `max-size`, para probar en `wrangler dev` la
  subida grande. Con qué plan se publica queda para Pedro (pagar uno vale): con Free o Pro (100 MB)
  esa subida recibe el `413` de Cloudflare; con Business (200 MB), llega.
- **Las páginas en `assets/`, sin redirecciones**: `html_handling` es `auto-trailing-slash`, y cada
  página que no es la raíz de su app va como `<página>.html` (`/docs/cli` → `docs/cli.html`); la
  raíz, como `index.html` bajo su `base` (`/mcp/` → `mcp/index.html`). Así `/docs/cli` y `/mcp/`
  responden `200` sin redirigir; con `drop-trailing-slash`, `/mcp/` redirigía a `/mcp`.
- **El catálogo de diagnósticos, importable**: el script del catálogo genera también
  `explanations.generated.ts`, que `@fudic/diagnostics/explanations` exporta (`EXPLANATIONS`:
  código → texto de su `.md`), y `explain(code, from)` acepta una carpeta o el catálogo. En el
  Worker de la web son unos 58 KiB comprimidos; el Worker entero, unos 215 KiB.
- **El JSONC vive en `@fudic/deploy`** (`parseJsonc`, `stripJsonc`): lo comparten el adaptador y la
  CLI. Las comas finales se quitan en la misma pasada que salta las cadenas.
- **El aviso del Worker, una función propia** (`workerWarning`): calla `FUD1604` y dice cualquier
  otro; se prueba sola, porque hoy el servidor no da otro aviso.
- **El fichero de Wrangler de la web va en `web/`** (`web/wrangler.fudic.jsonc`), donde se juntan
  sus apps: `wranglerFileOf` lo encuentra subiendo desde cada una.
- **Sustituida más abajo («Wrangler, del proyecto»).** **`wrangler` va como `peerDependency` exacta y opcional** de `@fudic/cloudflare` (4.172.1, la
  medida): la CLI depende del adaptador, y con la `peer` obligatoria pnpm instalaba Wrangler en
  todo proyecto nuevo, cuyo `pnpm install` fallaba por sus binarios sin permitir. La instala
  `fudic add cloudflare`; si falta, `FUD1615`.
- **`esbuild` y `workerd`, permitidos por el adaptador**: `ScaffoldPlan.allowBuilds` lista los
  paquetes cuyo script de instalación tiene que correr, y `fudic add` los pone a `true` en el
  `allowBuilds` del `pnpm-workspace.yaml` que lee pnpm (lo crea si no hay; reescribe el
  "set this to true or false" que deja pnpm).
- **Un `pnpm-workspace.yaml` solo con ajustes no es un workspace** para el scaffold: una app
  suelta lleva su `wrangler.jsonc` aunque pnpm le haya escrito ese fichero.
- **Una regla de `assets.headers` que no casa con ninguna página solo cubre ficheros**
  (`/assets/**`, `/fonts/**`): ahí `headerPlan` apaga (valor `''`) lo que solo llevan las páginas
  (`pageHeaders` y el `Link`) y no escribe ninguna regla de `assets.headers`. Un fichero con hash
  sale con las cabeceras que le da Node (criterio 17). Los ficheros sueltos bajo `/**`
  (`/logo.svg`) siguen llevando las de las páginas: una regla por fichero no cabe.
- **Las cookies de `fudic preview` en Cloudflare, sin `Secure`**, como en Node por `http`: el
  `.dev.vars` del preview lleva `FUDIC_SECURE_COOKIES=false` salvo que el del desarrollador diga
  otra cosa, y el Worker con esa variable crea el servidor con `secureCookies: false`. Publicado,
  `Secure`.
- **`fudic preview` arranca los grupos de uno en uno**: dos `wrangler dev` a la vez eligen el
  mismo puerto libre para sus sockets internos y el segundo cae («Address already in use», en
  Linux). Si uno se para antes de responder, la CLI lo dice en stderr con sus 30 últimas líneas.
- **`examples/workspace` en tres formas** (`e2e.mjs`): en un host estático; `--cloudflare=one`, un
  grupo `tienda` (lo commiteado); `--cloudflare=two`, admin en su propio grupo mientras se
  construye y corre la suite, y su `fudic.json` vuelve a como estaba al acabar.
- **Preparar con `fudic preview` en marcha** (2026-12-17, escribiendo el tutorial): en Windows,
  `fudic build` o `fudic deploy` fallaban con un `EBUSY` crudo, porque `wrangler dev` tiene abiertas
  la carpeta preparada y su `.wrangler/`. Ahora se vacía la carpeta en vez de borrarla, sin tocar
  `.wrangler/` (el R2 simulado) ni el `.dev.vars` del preview: sin él, la preview que recarga lo
  nuevo se quedaba sin `FUDIC_SECRET`. `wrangler deploy` no usa ninguno de los dos.
- **Un conector lo puede escribir cualquiera** (Pedro, 2026-12-17: «se diseñó para que cualquiera
  pudiese hacer un conector»). `adapterFor` solo buscaba `@fudic/<target>` y la CLI solo aceptaba
  la lista cerrada, así que nadie de fuera podía. Ahora un destino es uno de fudic (`cloudflare`,
  que es `@fudic/cloudflare`) o el nombre del paquete del conector (`fudic-netlify`,
  `@acme/fudic-netlify`), cuyo `adapter.target` es ese mismo nombre, con sus opciones en
  `deploy.<ese nombre>` (`TARGET_PATTERN` admite nombres de paquete de npm). Se instala con el
  gestor de paquetes y `fudic add <paquete>` lo reconoce porque lo carga del proyecto; `--group`
  vale con cualquier cosa que no sea un módulo ni `agent`, y con una librería es `FUD0448`.
  `fudic new --target` sigue siendo solo para los de fudic: el proyecto aún no tiene el paquete.
  `FUD0447` lo dice. El contrato (`Adapter` y lo que exporta `@fudic/deploy`) se documenta en
  `/docs/deploy/connectors/write`. Un conector da sus problemas con `FUD1622` (error) y `FUD1623`
  (aviso), con su destino y su mensaje: los códigos son de `@fudic/diagnostics` y uno de fuera no
  puede añadir los suyos.
- **El `304` del HTML va por h2 y el resto «por h3»** (Pedro, en `workers.dev`): no es de fudic.
  Los scripts salen de la caché de disco y Chrome les pone el protocolo con el que se bajaron; el
  HTML (`no-cache`) se revalida en la red por la conexión que Chrome tenga abierta, a menudo la TCP
  (h2), que vive más que la QUIC ociosa. El protocolo lo negocian Chrome y Cloudflare.

**El despliegue real (tareas 45 y 46, 2026-12-23, con fudic.dev activo).** La web se publicó desde
la rama con el servidor de SDD-95; `examples/basic`, en `basic.pedrohurt.workers.dev`, solo para
medir. Lo medido:

- *`request.signal` (criterio 37).* `/espera` de `basic` escribe en el log cuando el navegador se va.
  Un cliente que corta a 1 s: el Worker sale `canceled` a los 859 ms y el log tiene las tres esperas
  paradas (2 000, 3 000 y 5 000 ms). Sin cortar, la página tarda los 5 s y sale `ok`.
- *El secreto (criterio 38).* El token CSRF de una cookie es el HMAC del secreto: el mismo cookie
  dio el mismo token antes y después de un segundo `fudic deploy`, que no tocó `FUDIC_SECRET`.
- *El `103` (criterio 39).* En fudic.dev, con Early Hints activo, la segunda navegación a una página
  `ssg`, a una de diagnósticos, a `/mcp/` y a `/tutorials/` recibe su `103`. **Solo lleva la
  fuente**: Cloudflare copia al `103` los `Link` `preload` y `preconnect` y descarta los
  `modulepreload` (Pedro lo vio igual en Chrome y Firefox). No se duplican como `preload` (Pedro: no
  es lo correcto para un módulo); los módulos llegan con el `Link` de la respuesta.
- *Observatory (criterio 40).* fudic.dev: A+, 160 puntos, 12 de 12.
- *HSTS y `FUD1604` (criterio 41).* HSTS sale por HTTPS; en una ronda por los 524 códigos en los dos
  idiomas (1 048 páginas y cinco `404`), el log del Worker no tiene ningún `FUD1604`.
- *La CPU (criterio 42).* La misma ronda: todo `200` o `404`, ningún 1102, CPU mediana 1 ms y p99
  6 ms. La primera petición de un isolate nuevo cuesta más: 8–18 ms. Una sonda (un Worker que no hace
  nada) da 0 ms también en su primera petición, y nuestro mismo Worker, preguntado por algo que no
  pinta, 0–1 ms: el arranque, que carga todo, no se cobra a la petición; lo que cuesta es la primera
  vez que el isolate ejecuta el pintado. No se puede adelantar al arranque: pintar una página que se
  sirve en cada petición genera su nonce, y Cloudflare no deja generar valores aleatorios fuera de
  una petición (rechaza el despliegue). En ninguna medida Cloudflare cortó una petición.

Lo que salió, arreglado:

- *El código de servidor se cargaba en la primera petición.* El Worker cargaba al arrancar los
  módulos de pintado, pero no el código de servidor que su `load` ejecuta (el catálogo de
  diagnósticos, los middlewares), que se cargaba en la primera petición. Un módulo de ruta y
  `functions.mjs` exportan ahora el `ready` de la raíz del servidor y `createWorker` lo espera al
  arrancar; si falla, el Worker arranca igual y las peticiones dan el error de siempre.
- *Un fichero que no es una página anunciaba el `Link` de una.* `headerPlan` daba a todo lo que hay
  bajo una base lo que solo llevan las páginas, el `Link` incluido, salvo lo que cubre una regla de
  `assets.headers`. En Cloudflare, el favicon, `fudic-boot`, `fudic-sw.js` y `fudic-routes.json`
  salían con la precarga de la hoja de una página (la de `/:fudic*`), y cada página de `basic`
  descargaba esa hoja además de la suya. `headerPlan` recibe ahora los ficheros que sirve el grupo y
  lo apaga en cada uno que no es una página: por la carpeta más alta sin páginas, o por el fichero
  cuando hay una página al lado. La web queda en 44 reglas de las 100 que admite Cloudflare.
- *La hoja se pedía dos veces en la segunda visita (Pedro, en incógnito).* En la primera visita el
  worker se instala mientras la página carga, y lo que una regla `cache-first` de `sw.json` guarda
  le pasaba por delante: en la segunda, la página se lo pedía al worker y el worker volvía a pedirlo.
  El script de arranque avisa ahora de todo lo que la página cargó de su origen, y el worker guarda,
  además del runtime, lo que una regla `cache-first` reclama.
- *Con Service Worker, lo que él guarda llevaba caché HTTP (Pedro).* La plantilla de
  `assets.headers` daba un año a `/assets/**` y `/_fudic/**` también con worker, que guarda los dos:
  el navegador los guardaba dos veces y los servía de su caché sin pasar por el worker. Revierte
  SDD-84 §3.4: con worker, la plantilla los deja en `no-cache` (`fudic new` y un fichero que falta),
  y `FUD1551` se da la vuelta: es una caché larga en lo que el worker guarda, el runtime incluido.
  `examples/basic`, los cuatro tutoriales con worker, la guía del MCP y la página de cachés, al día.
- *La web, solo en fudic.dev (Pedro).* `web/wrangler.fudic.jsonc` declara fudic.dev como dominio
  propio y apaga `workers.dev` y las URLs de preview (staging las conserva). Wrangler escribe un
  dominio propio como `fudic.dev (custom domain)`, sin `https://`, y `fudic deploy` no daba entonces
  ninguna URL: `urlsOf` las lee también.

Visto y no es de fudic: `www.fudic.dev` da `522` (un registro DNS que apunta a un origen que no
responde; se arregla en Cloudflare); dos builds de `basic` difieren en `/vista`, cuya señal guarda
`now()` y el prerender hornea la hora del build; y la página que pinta el worker sale sin
`Cache-Control` ni HSTS, que no significan nada en una respuesta que no viene de la red.
