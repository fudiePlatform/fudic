# SDD-91 — Las páginas estáticas, con hashes en la CSP y un `304`

> **Estado:** `Hecho` (2026-12-09) — [tareas](./SDD-91-Task.md).
> **Paquetes:** `@fudic/transport` · `@fudic/server` · `@fudic/compiler` · `@fudic/config` · `@fudic/cli` ·
> documentación
> **Depende de:** SDD-20 (el nonce por respuesta), SDD-73 (el `103 Early Hints`), SDD-81 (el
> servidor), SDD-84 (las cabeceras de la app) — todas en `Hecho`.
> **Rango de diagnósticos:** ninguno.
> **Decisiones de gramática:** ninguna.
> **Origen:** conversación con Pedro del 2026-12-09.
> **Cierra:** el hallazgo 107 de `docs/web/hallazgos-fudic.md`: ninguna página estática da un `304`.
>
> **Qué cambia en una frase.** Una página prerenderizada sale igual en cada visita: sus scripts y
> estilos van probados por su hash en la CSP en vez de por un nonce, lleva un `ETag`, y a un
> navegador que ya la tiene se le contesta `304`. Una página que se pinta en cada petición (SSR)
> sigue con su nonce y su `200`.

## 1. Contexto y objetivo

### 1.1. Lo que hay hoy

Cada página lleva el nonce de la CSP, nuevo en cada respuesta: también las prerenderizadas, a las que
el servidor les cambia el marcador `__FUDIC_NONCE__` por el nonce al servirlas. Así cada respuesta es
distinta, y ni `@fudic/server` ni la preview escriben un `ETag` ni contestan `304`. Una página
estática se vuelve a bajar entera en cada visita. Los ficheros que salen con `no-cache` (el
manifiesto, el Service Worker y lo que cae en la regla `/**` de `assets.headers`) tampoco llevan
validador en el servidor de Node, así que `no-cache` equivale a bajarlos siempre.

### 1.2. Lo que decidió la conversación

- Las páginas SSG dan `304`; las SSR, `200`. Una página SSR sale en streaming y cambia en cada
  visita: un `ETag` no tiene sentido ahí.
- En las SSG se deja de emitir el nonce y la CSP lleva los hashes de lo que fudic pone en la página;
  el navegador los comprueba.
- Se cierra entero: el servidor, la preview, la CLI, los ficheros estáticos y la documentación.

### 1.3. El objetivo

Que una página que no cambió no se vuelva a mandar, sin aflojar la CSP: lo que antes dejaba pasar
el nonce lo deja pasar ahora su hash, y nada más.

## 2. Dependencias

- **SDD-20 §4.9** — `NONCE_TOKEN`, `applyNonce` y `newNonce` en `@fudic/transport/csp.ts`. Se
  mantienen: son el camino de las páginas SSR y de las que pinta el Service Worker.
- **SDD-84** — `page.headers` con `'nonce-{nonce}'`, `pageHeadersFor` y `wantsNonce` en
  `@fudic/transport/headers.ts`; el diagnóstico de la CSP en `@fudic/config/headers/csp.ts`.
- **SDD-73** — el `103`, que lleva la CSP de la página.
- **SDD-81** — `createServer`, `prerenderedPage` y `staticFiles` en `@fudic/server`.
- **`@fudic/dom/trusted.ts`** — la política `fudic` de Trusted Types vive en
  `globalThis[Symbol.for('fudic.trusted-types')]`, y quien llega primero la crea.

## 3. Interfaz pública

### 3.1. `page.headers` no cambia

El usuario sigue escribiendo `'nonce-{nonce}'`. Lo que cambia es con qué se rellena:

| Página | `'nonce-{nonce}'` se rellena con |
|---|---|
| SSR, `_error`, la que pinta el Service Worker | `'nonce-<nuevo en cada respuesta>'`, como hoy |
| Prerenderizada | los hashes de sus scripts (en `script-src`) y de sus `<style>` (en `style-src`) |

`default-src` recibe los dos; `script-src-elem` y `style-src-elem`, los suyos. Una directiva que se
queda sin hashes pierde también su `'unsafe-inline'`: el nonce lo dejaba sin efecto, y sin él dejaría
pasar cualquier script en línea.

### 3.2. `@fudic/transport`

```ts
interface StaticPage {
  readonly html: string;                 // the page without any nonce
  readonly scripts: readonly string[];   // 'sha256-…', no repeats
  readonly styles: readonly string[];
  readonly imports: boolean;             // an external module script became a loader
  readonly etag: string;                 // strong, quoted
}
function staticPage(html: string): Promise<StaticPage | null>;
function hashSource(text: string): Promise<string>;
interface PageHashes { scripts; styles; imports }
function hashPolicy(csp: string, page: PageHashes): string;
function staticPageHeadersFor(headers: ManifestHeaders, page: PageHashes): Headers | null;
```

`staticPage` devuelve `null` cuando la página no se puede probar con hashes; `staticPageHeadersFor`,
cuando la página carga un script y la CSP no tiene `'strict-dynamic'`. En los dos casos la página
sale con nonce, como hoy, y sin `ETag`.

### 3.3. `@fudic/server`

- Una página prerenderizada sale con su HTML sin nonce, su CSP con hashes y `ETag`. Con un
  `If-None-Match` que coincide (comparación débil: `W/"x"` vale por `"x"`), sale `304` sin cuerpo,
  con las mismas cabeceras y sin `103`.
- `staticFiles` escribe `ETag` débil (`W/"<tamaño>-<mtime>"`) y `Last-Modified`, y contesta `304`
  a `If-None-Match` o, sin él, a `If-Modified-Since`.

## 4. Comportamiento

### 4.1. Qué se hace con cada elemento que lleva el marcador

| Elemento | En la página estática |
|---|---|
| `<script>` en línea (el tema, el polyfill, el import map) | sin `nonce`; su hash en `script-src` |
| `<style>` (la hoja en línea, los de cada componente) | sin `nonce`; su hash en `style-src` |
| `<link rel="modulepreload">` | sin `nonce`; `'strict-dynamic'` deja pasar la precarga |
| `<script type="module" src>` (el runtime, uno del usuario) | un cargador en línea que lo crea (§4.2) |
| `<script src>` clásico | no se puede: la página sale con nonce |

El hash es el de los bytes UTF-8 del texto del elemento con los saltos de línea como `\n`, que es
como lo deja el parser del navegador.

### 4.2. Por qué un cargador, y cómo es

Probado en Chrome y Edge: con `'strict-dynamic'`, un script que escribe el parser solo carga sus
`import` (estáticos o `import()`) si lleva nonce. Con hash, el `import` del runtime se bloquea. El
hash del fichero externo a través de `integrity` (CSP3) tampoco basta: sus imports heredan la misma
marca de «escrito por el parser». Lo único que `'strict-dynamic'` deja pasar sin nonce es un script
creado con `createElement` por un script de confianza.

Así que el `<script type="module" src="…" integrity="…">` se cambia por un `<script>` en línea, con
su hash en la CSP, que:

1. crea la política `fudic` de Trusted Types si no está, y la deja en
   `globalThis[Symbol.for('fudic.trusted-types')]`, donde el runtime la busca (si no, el runtime
   fallaría al crearla por segunda vez);
2. crea el `<script>` con los mismos atributos (`type`, `integrity`, `crossorigin`…) y su `src` por
   esa política (`TrustedScriptURL`), o como texto si el navegador no tiene Trusted Types;
3. lo inserta justo detrás de sí mismo.

Si la política no se puede crear (la CSP no deja `fudic`), el runtime tampoco podría: el cargador
no lo tapa.

### 4.3. Probado

Con la web de fudic (`web/apps/site`) en `vite preview`:

- `curl`: la portada sale con la CSP con hashes y `ETag`; con `If-None-Match`, `304`; con
  `Accept-Encoding: br`, el `ETag` sale débil y el `304` también llega.
- Chrome y Edge (Playwright con los navegadores instalados): `/` y `/docs/security/csp`, cargadas y
  recargadas, sin ninguna violación de la CSP, el runtime arrancado (`ui-theme` definido) y la
  política `fudic` creada.
- Firefox (headless, con un proxy que añade `report-uri`): las dos páginas sin informes de
  violación y con el runtime arrancado. Contraprueba: quitando el hash de un script, Firefox sí
  informa.

### 4.4. Lo que no cambia

- Las páginas SSR, `_error` y las que pinta el Service Worker siguen con nonce. El Service Worker no
  sirve páginas prerenderizadas descargadas: solo las que pinta él.
- `fudic dev` sigue sin mandar la CSP.
- Un backend en otro lenguaje que sirva el HTML prerenderizado cambiando el marcador por un nonce
  sigue funcionando, sin `304`.

## 5. Criterios de aceptación

1. Una página prerenderizada sale sin ningún atributo `nonce`, con `ETag`, y su CSP nombra el hash
   de cada script y cada `<style>` que llevaba el marcador, y ningún nonce.
2. Con `If-None-Match` igual al `ETag` (débil o fuerte), `304` sin cuerpo, con las cabeceras de la
   página y sin `103`.
3. Dos peticiones a la misma página dan el mismo cuerpo y el mismo `ETag`.
4. Un `<script type="module" src>` sale como cargador; su hash va en `script-src`; los atributos
   pasan al script creado.
5. Un `<script src>` clásico, o una CSP sin `'strict-dynamic'` con un cargador, deja la página con
   nonce y sin `ETag`.
6. Una directiva que se queda sin hashes pierde `'unsafe-inline'`; las que no tenían
   `'nonce-{nonce}'` no cambian.
7. Una página SSR sigue con nonce, `200` y sin `ETag`.
8. Un fichero estático sale con `ETag` y `Last-Modified`, y da `304` con cualquiera de los dos.
9. `fudic preview` pasa el `If-None-Match` y el `304` por su proxy.
10. Chrome, Edge y Firefox cargan una página estática de la web sin violaciones de la CSP y con el
    runtime arrancado.
11. La documentación cuenta los dos caminos (nonce y hashes) y el `304`.

## 6. Cobertura

`@fudic/server` sigue al 100 %. En `@fudic/transport` (deuda heredada) el código nuevo,
`static-page.ts` y lo nuevo de `headers.ts`, al 100 %, y el paquete no baja.

## 7. Fuera de alcance

Nada.

## 8. Decisiones

### 8.1. Tomadas al implementar

- **Los hashes se calculan al servir, no en el build.** El servidor los calcula la primera vez que
  sirve cada página y los guarda por ruta, junto al HTML del que salieron: si el fichero cambia, se
  recalculan. Así no hace falta un formato nuevo en el manifiesto, y un backend que no sepa de
  hashes sigue sirviendo el HTML de siempre con nonce.
- **`'nonce-{nonce}'` sigue siendo la única marca.** No se añade `{hashes}`: el usuario escribe lo
  mismo y fudic decide con qué lo rellena según la página.
- **El `ETag` es fuerte** (es el hash del HTML). La compresión de la preview lo debilita al
  comprimir, como ya hacía, y la comparación es débil.
- **Sin `Cache-Control` por defecto en las páginas.** Sin él y sin `Last-Modified`, el navegador
  revalida en cada visita, que es lo que da el `304`. Quien quiera otra cosa la pone en
  `page.headers`.
- **El script del cuerpo declara su necesidad.** Un `<script>` del cuerpo lleva nonce desde el
  hallazgo 97, pero no estaba entre lo que el build compara con la política. Ahora sí (`a <script
  src> of the body`), y sin `'nonce-{nonce}'` el build y el editor dan `FUD1545`, como con uno del
  `<head>`. Salió al rehacer el tutorial `csp`.
