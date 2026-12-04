# `@fudic/example-basic`

El banco de pruebas de fudic: una app con una ruta por cosa que enseña. Routing por sistema
de ficheros, los tres modos de render y el render dentro del **Service Worker** (SDD-20);
componentes con CSS con scope; hidratación guiada por el gesto; formularios, funciones de
servidor, DI y sesión por cookie; y, en `tests/`, los e2e que lo comprueban todo en un
navegador de verdad.

## Arrancar

Desde la raíz del repo, con los paquetes construidos:

```sh
pnpm install
pnpm build                                    # construye packages/* (y este ejemplo)
pnpm --filter @fudic/example-basic dev        # http://localhost:5173
```

Y el sitio de producción:

```sh
pnpm --filter @fudic/example-basic build      # escribe dist/
pnpm --filter @fudic/example-basic preview    # sirve dist/ como lo haría un host estático
```

> Los paquetes se consumen desde su `dist`, igual que haría un usuario tras `npm install`.
> Si tocas `packages/*`, vuelve a lanzar `pnpm build` antes de `dev`.

## Qué hay dentro

```
src/                    # el fuente; la raíz es del tooling
  routes/               # el routing ES el árbol de ficheros: una ruta por tema (abajo)
    index.fud           # /                    estática   → dist/index.html
    blog/               # /blog y /blog/:slug, cada una con su .fudapi
  components/           # componentes compartidos, FUERA de routes/
  layouts/              # el shell de todas las páginas
  forms/  rules/        # los formularios y las reglas, declarados en .fudapi
  server/  browser/     # las implementaciones de lo que declaran los .fudapi
  http.fudapi           # la cadena de middlewares de las funciones
  data/                 # la "base de datos"; solo la ve el servidor
sw.json                 # shell + políticas de cache. Sin este fichero NO hay Service Worker
page.headers  sw.headers  assets.headers   # las cabeceras de cada respuesta
nosw/                   # la misma app construida sin Service Worker
h2/                     # preview por HTTPS y HTTP/2 (`pnpm cert:h2` antes)
node-server.mjs         # el build servido con node:http, sin Vite
playwright.config.ts    # arnés E2E sobre el build real (`pnpm test:e2e`)
tests/                  # un .spec.ts por tema, medidos en Chrome
vite.config.ts          # plugins: [fudic()] — y nada más
```

## Qué demuestra cada ruta

| Ruta | Modo | Por qué | Cómo se sirve |
|---|---|---|---|
| `/` | estática | Sin params y sin `load`: el dato es build-known | Fichero `index.html` |
| `/about` | estática | Igual | Fichero `about/index.html` |
| `/blog` | `sw` | Su `.fudapi` declara `load sw ttl 5m cache-first` | Lo renderiza el Service Worker; el dato sale de `/_fudic/data/blog` |
| `/blog/:slug` | `sw` enumerada | `paths()` enumera los slugs → un `.html` por artículo | El fichero prerenderizado cuando existe; un slug no enumerado lo renderiza el SW (`paramFallback: 'lazy'`) |

El resto de rutas enseña una cosa cada una, y la nav de arriba las lista todas:

- **Componentes y vista:** `/signal-prop` y `/value-prop` (lo que cruza a un hijo), `/vista`,
  `/ref`, `/raw`, `/spread`, `/resto`, `/clases`, `/snippets`, `/marco`, `/reactividad`.
- **Hidratación y eventos:** `/hidratacion`, `/mapas`, `/delegacion`, `/ciclo`, `/vivo`,
  `/ruta-evento`, `/ruta-reactiva`, `/ruta-reloj`.
- **Servidor y datos:** `/formularios`, `/usuarios`, `/espera`, `/lento`, `/di`, `/entrar`,
  `/cuenta`, `/sesion/:user`.
- **Navegadores:** `/baseline`.

Después de `vite build`, `dist/fudic-routes.json` es el manifest —build id, cabeceras y rutas—
que leen el servidor y el Service Worker. Los chunks enlazables viven en `dist/sw/c/`, en
formato `exports`/`require`: es lo único que el SW puede evaluar, porque su scope prohíbe
`import()`.

## El render en el Service Worker

Cada página incluye en su `<head>`:

```html
<script type="module" src="/fudic-main.js"></script>
```

Ese bootstrap (lo emite el plugin) hace dos cosas: registra el Service Worker y le dice en
qué URL está el usuario. Ese aviso es el **único** disparador de calentado: el SW se trae
el chunk de esa plantilla y sus dependencias por detrás de la navegación que ya se está
sirviendo. A partir de la siguiente, la pinta él.

No hay Web Worker. Medido en Chromium 151 y WebKit 26.5: un WW pertenece a su documento y
muere con él, así que un render pedido durante una navegación no termina nunca — el stream
se queda abierto. El Service Worker no pertenece a ningún documento.

La primera navegación siempre la sirve el servidor (o el fichero prerenderizado): mientras
la plantilla no esté caliente, el SW **no intercepta**, que es justo lo que evita duplicar
la petición del documento.

Para comprobarlo en un navegador de verdad, el arnés de `tests/` construye, levanta el
preview y mide el tráfico real de Chrome —quién sirve cada respuesta en las cargas 1, 2 y
3, y qué hay dentro de Cache Storage con sus claves:

```sh
pnpm --filter @fudic/example-basic test:e2e   # vite build + playwright test
```

Es lo que hizo visible [BUG-04](../../docs/sdd/bugs/BUG-04-clave-de-cache.md): un fallo que
por inspección del código no se veía.

## Lo que no hidrata

Las rutas del render (`/`, `/about`, `/blog`) no emiten ningún `customElements.define` ni
runtime de cliente: lo que se ve está pintado por el navegador desde el HTML con Declarative
Shadow DOM, con cero JavaScript de framework. Una página solo descarga el código de los
componentes que hidrata, y solo cuando hace falta.
