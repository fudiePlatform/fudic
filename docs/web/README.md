# La web pública de fudic

Plan de la web pública de fudic: qué secciones tiene, cómo se escribe su documentación, en qué
orden y dónde vive el código. Rama de trabajo: `web-publica`.

## 1. Qué es

La web pública de fudic, **hecha con fudic**. Es a la vez la presentación del framework y su
primer cliente real: si algo no se puede hacer bien con fudic, la web lo descubre antes que un
usuario.

El aspecto lo marca la portada (`web/apps/site/src/routes/index.fud`): fondo marfil, texto pizarra
y un único acento arcilla. Una sola fuente web, Inter Tight, para titulares y texto; el código va
en la mono del sistema, sobre fondo pizarra. (El boceto original usaba Newsreader y JetBrains Mono:
se quitaron por rendimiento, ver [notas-lanzamiento.md](notas-lanzamiento.md) §4.)

Cómo se cuenta Fudic, dónde está el riesgo y qué falta antes de lanzar:
[notas-lanzamiento.md](notas-lanzamiento.md). Lo que la web descubre del framework y de la CLI:
[hallazgos-fudic.md](hallazgos-fudic.md) y [hallazgos-cli.md](hallazgos-cli.md).

## 2. Secciones

| Sección | Qué contiene | Cuándo |
|---|---|---|
| **Hero** | La portada, `/`: `web/apps/site/src/routes/index.fud`, con el layout `home` de `@web/ui`. | Hecha. |
| **Documentación** | La guía completa del framework (§5). La escribimos entre los dos. | **Ahora.** |
| **Tutoriales** | 74 tutoriales en 16 categorías, en su propia app (`/tutorials`), cada uno con su solución en `tutorials/<slug>/`: [tutorial/README.md](tutorial/README.md). | **En pausa**: portada y primer tutorial hechos; falta decidir cómo se prueba su código (tutorial/README.md §6.1). |
| **MCP** | Toda la documentación del MCP, en su propia app: [mcp/README.md](mcp/README.md). | **Ahora**: plan en revisión. |
| **Vienes de…** | Un grupo dentro de Docs (`/docs/coming-from`) para quien llega de React, Angular, Vue o Web Components (nativos y Lit): [vienes-de.md](vienes-de.md). | En revisión: las cinco páginas, hechas. |

### Diseño de la Documentación

- **Izquierda:** el nav de capítulos y páginas. Marca la página en la que estás.
- **Centro:** la página.
- **Derecha:** el scroll spy, con un enlace a cada encabezado de la página que marca el que se
  está leyendo.

En móvil, el nav se pliega en un menú y el scroll spy se convierte en un «En esta página»
desplegable al principio.

## 3. Requisitos que no se negocian

- **SEO impecable.** Cada página con su `<title>`, `description`, URL canónica y Open Graph.
  Además, `sitemap.xml`, `llms.txt` y el catálogo ARD (los genera la build: `web/discovery/`), `robots.txt`
  (`web/apps/site/public/`) y datos estructurados (`TechArticle`, `BreadcrumbList`). El
  HTML sale ya pintado del servidor, que es justo lo que fudic hace por defecto.
- **Accesibilidad impecable.** WCAG 2.2 AA como suelo:
  - landmarks (`header`, `nav`, `main`, `aside`) y un enlace «Saltar al contenido»;
  - orden de encabezados sin saltos, foco visible y todo navegable con teclado;
  - `aria-current` en el nav y en el scroll spy, y contraste comprobado en los dos temas;
  - respeto a `prefers-reduced-motion`.
- **Modo claro y modo oscuro.** Por defecto se sigue `prefers-color-scheme`, y hay un
  conmutador que recuerda la elección. Los colores son tokens: el modo oscuro solo los redefine.
  El código va sobre pizarra en los dos temas.

## 4. Idioma

1. Las páginas se escriben **en español**, para que Pedro las valide.
2. Cuando todo está validado, se aplica `@fudic/i18n` y se traduce al inglés.
3. El **inglés pasa a ser el idioma principal** de la web (el primero de `locales`) y el español
   queda como segundo idioma, con su `hreflang`.

Hasta el paso 2 no se mete inglés ni i18n en ninguna página.

## 5. La Documentación

### 5.1 Cómo se trabaja

**Desde el capítulo 3** (Pedro, 2026-11-19): Claude propone el contenido en notas breves en el
chat, Pedro añade lo que falta, y Claude escribe directamente el HTML (la página `.fud`), que Pedro
revisa. Ya no se escribe Markdown. Los capítulos 1 y 2 siguieron el flujo anterior:

Cada tema pasa por tres pasos, en orden:

1. **Se escribe en Markdown**, en `docs/web/docs/NN-tema.md`, uno por capítulo; un capítulo con
   varias páginas es una carpeta, `docs/web/docs/NN-tema/`, con un fichero por página.
2. **Pedro lo revisa** y se corrige hasta que lo da por bueno.
3. **Se pasa a HTML**: la página `.fud` de la web, con el texto validado.

Un tema no pasa a HTML sin estar validado. El orden de trabajo es el del índice, salvo que Pedro
diga otro.

### 5.2 Índice

| # | Capítulo | Contenido | Estado |
|---|---|---|---|
| 1 | **Empezar** | Qué es fudic. Crear un proyecto (`npx @fudic/cli new`). Estructura de carpetas. Tu primer componente. | **Hecho** |
| 1b | **Vienes de otro framework** | Cinco páginas bajo `/docs/coming-from`: la portada (las cuatro ideas que cambian para todos) y una por React, Angular, Vue y Web Components (nativos y Lit). Cada una: equivalencias enlazadas a su capítulo, lo que hay que desaprender (en Web Components, lo que no cambia y lo que dejas de escribir), el mismo contador en los dos y cuándo no elegir Fudic. Plan en [vienes-de.md](vienes-de.md). | En revisión |
| 1c | **Arquitectura** | Tres páginas bajo `/docs/architecture` que explican con escenas por qué Fudic es como es: Dónde se pinta (el compilador y sus cuatro salidas, `ssg` y `ssr` con su `103`, cómo elige el modo la ruta, una petición en el tiempo y el Service Worker como opción), Cuándo despierta un componente (N1 y N3, el estado en el HTML, los cuatro momentos) y La frontera con el servidor (el contrato, un contenedor por petición y otro por página, una llamada y el viaje de un formulario). Las escenas son SVG a mano en `src/snippets/architecture.fud`, con las clases `.scene` de `docs.css`. | En revisión |
| 2 | **El lenguaje `.fud`** | Nueve páginas bajo `/docs/template-syntax`: Sintaxis de plantillas (por qué Razor adaptado a TypeScript, las cuatro piezas, vistas políglotas), Componentes, Rutas y layouts, Snippets, Expresiones y control de flujo, `@await`, Atributos y propiedades, Eventos (delegación y bus), `ref` y `@raw`. | **Hecho** |
| 3 | **Reactividad y ciclo de vida** | Signals, derivados y efectos. Ciclo de vida del componente. Hidratación en la primera interacción, sin perder ningún clic. | En revisión |
| 4 | **Estilos** | Seis páginas bajo `/docs/styles`: El CSS de un componente (shadow DOM, lo que cruza su frontera, una copia por documento, `style` en el markup), Hojas compartidas (documento, `globalStyles`, `styles`, tokens en `:root`), La guía de estilos (`@fudic/guide`, una pieza por elemento, `:where()`, `fudic guide list` y `eject`, quién gana, las acciones del editor, `@sheet`), Los iconos (un `.svg` por icono, la máscara, el tipo `Icon`, los que lleva cada página), La marca (`src/brand/` y `libs/brand`, el favicon, quitar la fuente, recortar otra con fontTools) y Cómo llega el CSS (poda, `fudic:css` y `?inline`, una hoja por página, `css: inline \| link`, las early hints de la fuente; Baseline, citado). | En revisión |
| 5 | **Servidor y datos** | Nueve páginas bajo `/docs/server`: El contrato `.fudapi`, Tipos, Funciones de servidor, `task`, Middlewares y cadena, Reglas y patrones, Pipes (cada uno con el catálogo de lo que Fudic trae de serie), Sesión y cookies y El servidor (`@fudic/server`). | En revisión |
| 6 | **Páginas y rutas** | Cinco páginas bajo `/docs/routing`: Rutas por carpetas, Los datos de la página (`load`, `paths`, `layout`), Cuándo se pinta (`ssg`, `ssr`, `sw`, y sin Service Worker), La página de error y Early hints. | En revisión |
| 7 | **Formularios** | Siete páginas bajo `/docs/forms`: El formulario (una declaración, los dos extremos; `$set` y `$patch`), Enlazar la vista (`control`, `error`, `summary`, `fields`, `validate-on`), Validación y validez (`require`, `when`, `messages`, `runs remote`, `$valid()`), Enviar al servidor (`form:=`, cómo lo recibe y valida el servidor, `catches`), Resultado y error (`fudic:result` y `fudic:error`, que cruzan el shadow DOM), Ficheros y Controles form-associated (`ElementInternals`, `shadowrootreferencetarget`). | En revisión |
| 8 | **Service Worker** | Cuatro páginas bajo `/docs/service-worker`, reescritas con la forma nueva: Qué hace (una navegación, primera visita y siguientes, un despliegue, tenerlo o no), Datos y páginas en caché (`ttl`, políticas, lo privado, invalidación, `page persist`), Render isomórfico (lo que se ejecuta al pintar, dónde va cada cosa) y Las cabeceras del Service Worker (`sw.headers` y `'unsafe-eval'`). `sw.json` campo a campo vive en Configuración. | En revisión |
| 9 | **Internacionalización** | Cuatro páginas bajo `/docs/i18n`: Traducir una app (se traduce al compilar, `locales`, lo que se traduce solo, la frase como unidad), Textos en el código (`t()`, los textos del `.fudapi`, `locale` para el contenido), Los catálogos (`fudic translate`, ICU y plurales, lo que falta, `review`) e Idiomas y URLs (prefijos, `Accept-Language`, enlaces y selector, `lang`/`dir`, `hreflang`, probarlo con `locale`). Los pipes se enlazan a Servidor. | En revisión |
| 10 | **Inyección de dependencias** | Tres páginas bajo `/docs/di`: Servicios (`Service`, `inject`, un servicio que usa otro, tokens, `optional` y `transient`), Dueños y subárboles (`provide` en un componente, cómo se resuelve, el dueño no se hidrata, quién puede pedir qué) y Servidor y navegador (un contenedor por petición, `publish`, servicios falsos en un `.fudspec`). | En revisión |
| 11 | **Rendimiento** | Tres páginas bajo `/docs/performance`: Qué la hace rápida (lo que descarga esta documentación, el primer byte en stream en `ssg`, `ssr` y `sw` con `@await`, HTML primero, JS solo donde se toca, CSS justo, Early hints, runtime en piezas), Las cachés del navegador (caché HTTP y `assets.headers`, el runtime versionado y compartido, Service Worker, bfcache) y Medir con Lighthouse (100/100/100/100 en móvil y escritorio, TTFB 2,47 ms en local, LCP 0,13 s en escritorio, INP 16 ms; cómo se mide y qué movió la nota). | En revisión |
| 12 | **Seguridad** | Cuatro páginas bajo `/docs/security`: Lo que trae de serie (XSS, CSRF, sesión, clickjacking, HSTS, proxy y subidas, cada una con su enlace), Las cabeceras (los tres `.headers`, formato, Referrer-Policy, COOP, HSTS, `Permissions-Policy`, las que pone Fudic, el 103), La CSP (la de la plantilla, el nonce en cada respuesta y en los scripts del `<head>`, añadir un origen, lo que falta y lo que sobra, sin CSP en `fudic dev`) y HTML seguro (texto por defecto, `@raw` con `trustedHtml`, Trusted Types y `FUD1555`). | En revisión |
| 13 | **Pruebas** | Seis páginas bajo `/docs/testing`: Criterios (`.fudspec`, `given`/`when`/`then`, referencias por rol y nombre accesible, fixture de props, `fudic g spec`, `fudic spec` en CI), El workbench (Ctrl+K V, leer un fallo con su captura, Live, Pin y Pause, marcas en el editor), Páginas y flujos (`page`: lo que el fixture nombra es falso; `data`, `answers`, `sent`, `called`; `flow` contra el servidor real, `services`, `as`), Tus propios pasos (`fudic g term`, `meta` y `run`, `ctx`), Tests unitarios (`mount`, `visit`, la cadena real, `clientGraphOf`, `fudic test`, cuándo cada uno) e Historial y aprobación (`.fudlog`, `fudic approve`, `accept` e `history`). | En revisión |
| 13b | **Términos propios** | Cinco páginas bajo `/docs/terms`, reordenadas el 2026-11-26 para que primero funcione y la referencia vaya al final: Tus propios pasos (el mismo criterio dos veces y un `then cart-has` de la CLI al verde), Preparar y actuar (un `given` y un `when`, y cuando no pueden hacer su trabajo), Lo que comparten tus términos (`fudic/bench.js`, `negative`, `setup`), Sustituir y compartir, y Referencia de un término (`meta`, `run`, `selfTest`, el `ctx` entero, cada bloque y sus códigos). | En revisión |
| 14 | **Configuración** | Seis páginas bajo `/docs/configuration`: `fudic.json` (un fichero por proyecto, el más cercano manda, el schema en el editor, `id`, `kind`, `prefix` y las carpetas), Estilos, idiomas y servidor (`globalStyles`, `styles`, `css`, `guide`, `locales`, `site`, `earlyHints`, `serve`), Diagnósticos (`diagnostics`, `warnings`, `fud-disable` con su motivo, un error no se rebaja), Baseline (`target`, `allow`, `FUD1524`, el `build.target` de Vite, librerías, lo que necesita Fudic), `sw.json` campo a campo y Lo que genera Fudic (`.fudic`, `dist`, `fudic-globals.d.ts`, `fudic-env.d.ts`, `.fudlog`). | En revisión |
| 15 | **Plugin de Vite** | Tres páginas bajo `/docs/vite`: El plugin (Vite sirve y Fudic compila, lo que lee de la config de Vite, `routesDir`, `prerender`, `paramFallback`, `defaults`; en Detalles `manifestUrl`, `sw` y `edgeDir`), En desarrollo (cada página en cada petición, los tipos en vivo, qué pasa al guardar, lo que no hay en dev) y El build y la preview (los tipos primero, los pasos del build, `fudic preview` con `server.mjs`, source maps y cómo se configuran con `build.sourcemap`, Node hoy). | En revisión |
| 15b | **Publicar** | Cuatro páginas bajo `/docs/deploy`: Publicar una app (ficheros y servidor, `dist/` en un host estático, `deploy` y `fudic deploy`, grupos, source maps), Conectores (qué hace uno, los que hay, `fudic add` y `--target`) y, dentro de Conectores, Cloudflare (ficheros y Worker, el fichero de Wrangler, `process.env` y `cloudflare:workers`, R2, la preview con `wrangler dev`, publicar, tu dominio y su `ETag`, los límites del plan) y Escribir un conector (un conector entero, `fudic-connector-folder`, fichero a fichero, con su test y las salidas de una app que lo usa), más `@fudic/deploy` en la Referencia (el contrato `Connector`, export a export). Entornos, deshacer, `--json`, publicar desde CI y lo que puede hacer un conector (SDD-94). El apartado de conectores crece con cada uno nuevo. | En revisión |
| 16 | **Editores** | Cuatro páginas bajo `/docs/editors`: VS Code y compatibles (qué da en cada fichero, instalar, Open VSX, el TypeScript del proyecto, la barra de estado), Escribir con el editor (un solo lenguaje, componentes, CSS y tokens, `.fudapi`, `.fudspec`, `.headers` y `fudic.json`, la bombilla, formato), Snippets, órdenes y ajustes (la referencia entera) y Otros editores (LSP, `fudic-language-server --stdio`, Neovim, lo que solo tiene VS Code). Sin StackBlitz; el MCP va aparte. | En revisión |
| 17 | **Herramientas** | Dos páginas en el menú: La CLI (`/docs/cli`: arrancar, las cuatro palabras, todos los comandos agrupados, opciones de todos, errores y códigos de salida) y El formateador (`/docs/tools/format`: lo que formatea, terminal, `--check` en CI, opciones). Fuera del menú, una página por comando bajo `/docs/cli/…` (29: `new`, `generate` y sus 17 tipos, `add`, `dev`, `preview`, `test`, `spec`, `fmt`, `translate`, `approve`, `accept`, `history`), con cada opción explicada y la salida real de `--dry-run`. El typecheck y Baseline se enlazan a Vite y Configuración. Sin MCP. | En revisión |
| 18 | **Referencia** | Doce páginas bajo `/docs/reference`: La referencia (qué hay y qué no), `@fudic/core` (estado, efectos, `task` y sus miembros, `now`, pipes, `locale`, `format`, hooks), `@fudic/dom` (`emit`, `trustedHtml`, `trustedUrl`, la guarda de URLs), `@fudic/forms` (cada `$` del formulario, cada miembro de un campo, los tipos, los atributos de la vista), `@fudic/di`, `@fudic/i18n` (`t`, los mensajes ICU, los enlaces), `@fudic/http` (los `handle`, el `ctx`, los middlewares, las llamadas, los errores, las cookies), `@fudic/server` (`createServer`, sus opciones, Node), `@fudic/testing` (`fudicTest`, `mount`, `visit`, consultas y gestos, las fixtures de `@fudic/spec`), El lenguaje `.fudapi` y El lenguaje `.fudspec` (gramática entera y todos los términos), y Diagnósticos (`ssr`, con buscador). | En revisión |

### 5.3 Seguridad: lo que cubre

Parte de los tres ficheros de `examples/basic`:

- **`page.headers`**, las cabeceras de toda página. Es lo que envía el servidor y lo que pinta el
  Service Worker. Cubre:
  - la CSP con `{nonce}` y `'strict-dynamic'`, y Trusted Types (`trusted-types fudic`);
  - Referrer-Policy, Cross-Origin-Opener-Policy y HSTS;
  - qué cabeceras viajan en el 103 Early Hints;
  - cómo se añade un origen externo a una directiva.
- **`assets.headers`**, las cabeceras de los ficheros estáticos, por ruta. Gana la ruta más
  específica, cabecera a cabecera, y un valor vacío no envía nada. Se usa sobre todo para la caché
  (inmutables con hash, fuentes sin hash).
- **`sw.headers`**, las cabeceras de `/fudic-sw.js`. El Service Worker no hereda la política de la
  página y necesita su `'unsafe-eval'`.

### 5.4 Configuración: lo que cubre

El schema vive en `packages/config/src/schema.ts`. La tabla de referencia se **genera desde el
schema**, para que la documentación no se desfase del código. Las páginas explicativas lo agrupan
así:

- **Identidad:** `id`, `kind` (`app` | `lib`), `prefix`.
- **Estilos:** `globalStyles`, `styles`, `css` (`inline` | `link`), `guide` (`pieces`, `sheet`).
- **Idiomas y publicación:** `locales`, `site`.
- **Carpetas:** `server`, `browser`, `pipes`, `api`.
- **Servir:** `serve` (`trustProxy`…) y `earlyHints`.
- **Compatibilidad:** `baseline` (`target`, `allow`).
- **Diagnósticos:** `diagnostics` (`warnings`, nivel por código `FUDnnnn`).
- **`sw.json`:** `shell`, `resources` (`pattern`, `policy`, `ttl`, `maxEntries`) y `dev`.

### 5.5 Entregable aparte: el README de la extensión

El README de `packages/vscode` se rehace para que luzca en el **VS Code Marketplace** y en
**Open VSX** (de donde instalan Antigravity, Cursor, Windsurf y VSCodium). Se verifica qué admite
StackBlitz.

Lo que hay que hacer:

- añadir al `package.json` lo que hoy falta: icono de la extensión, `galleryBanner`, keywords,
  repositorio y homepage;
- capturas o GIF de la extensión funcionando;
- un README que venda: titular, escenas visuales y lo que hace, sin muros de texto.

Se hace junto con el capítulo 16, porque comparten contenido.

## 6. Dónde vive el código

La web es un **workspace de fudic** en `web/`, creado con la propia CLI. Todo lo que se le añade
(páginas, componentes, layouts, librerías, módulos) se crea también con la CLI, nunca escribiendo
los ficheros a mano: así la web prueba la CLI a la vez que el framework. Si algo no se puede crear
con ella, es un hallazgo de la CLI (§6.1).

```sh
fudic new web --workspace --app site --uses ui --no-git --no-install
```

```
web/
├── package.json   dev y preview de todo el workspace
├── apps/site/     la app: Hero y Documentación (prefijo site)
├── apps/mcp/      la sección MCP, en /mcp
├── apps/tutorials/ los tutoriales, en /tutorials
└── libs/
    ├── ui/        lo compartido: layouts, página de error, componentes, tokens (prefijo ui)
    └── guide/     la guía de estilos, que la CLI crea siempre
```

- **Por qué en `web/` y no en `examples/`:** no es un ejemplo, es un producto que se publica.
- **Por qué dentro del workspace del monorepo:** como `examples/basic`, la web consume los
  paquetes del repo (`workspace:*`), así que crece al mismo ritmo que el framework y
  `pnpm build` / `pnpm test` la vigilan.
- **Por qué una librería aparte:** el layout, la página de error, los estilos y los componentes
  compartidos quedan en un sitio. Si mañana la documentación del MCP, o un playground, es otra
  app, la reutiliza sin copiar nada.
- **Dominio:** `fudic.dev`.

### 6.1 Lo que hubo que ajustar a mano al meterlo en el monorepo

La CLI genera un workspace pensado para vivir solo. Para integrarlo en el del repo:

- `web`, `web/apps/*` y `web/libs/*` se añaden al `pnpm-workspace.yaml` de la raíz, y se borra el
  de `web/`, que pnpm no lee dentro de otro workspace.
- Las dependencias `@fudic/*` pasan de `0.0.1` a `workspace:*`.
- La raíz de `web/` se queda solo con `dev` y `preview`. Su `build` (`pnpm -r build`) relanzaría
  el build de todo el monorepo, y `build`, `test` y `spec` duplicarían lo que ya hace el fan-out
  de la raíz.
- La web **no usa Service Worker**: se borraron `sw.json` y `sw.headers`.

Todo lo que la CLI no resuelve sola se anota en [hallazgos-cli.md](hallazgos-cli.md).

## 7. Orden de trabajo

1. ~~Este documento, validado por Pedro.~~
2. ~~Decidir la ubicación de la app y la librería (§6).~~
3. Escribir los capítulos de la Documentación en Markdown, uno a uno, y validarlos (§5.1).
4. Montar el esqueleto: app, librería, layouts, nav, scroll spy, temas y la Hero portada a `.fud`.
5. Pasar a HTML los capítulos validados.
6. ~~Aplicar i18n y traducir al inglés como idioma principal (§4).~~ Hecho: [traduccion.md](traduccion.md).
7. MCP y Tutorial, en sus propios procesos.

Los pasos 3 y 4 pueden ir en paralelo si Pedro lo prefiere: el esqueleto no depende del texto.

## 8. Registro

| Fecha | Qué |
|---|---|
| 2026-11-18 | Worktree `web-publica` creado. Boceto movido a `docs/web/hero.html`. Este documento. |
| 2026-11-18 | Plan validado. Workspace `web/` creado con la CLI e integrado en el monorepo (§6). |
| 2026-11-18 | Fuera el Service Worker. Notas de la CLI en `hallazgos-cli.md`. |
| 2026-11-18 | Capítulo 1, **Empezar**, validado en Markdown (`docs/01-empezar.md`). |
| 2026-11-18 | Guía con los colores del boceto. Layout `docs`, snippets `site`, `ui-code`, `ui-note`, `ui-toc` y la página `/docs/getting-started`. Lighthouse: escritorio 100/100/100/100, móvil 92/100/100/100. Hallazgos del framework en `hallazgos-fudic.md`. |
| 2026-11-19 | Lighthouse en móvil, de 92 a 99 (100 con compresión): una sola fuente recortada y precargada. Notas de lanzamiento en `notas-lanzamiento.md`. |
| 2026-11-19 | Capítulo 2, **El lenguaje `.fud`**, escrito en Markdown (ocho páginas en `docs/02-lenguaje-fud/`), pendiente de revisión. Sus ejemplos, compilados en la web: tres hallazgos del framework (6–8). |
| 2026-11-19 | Capítulo 2 ampliado (desestructuración, spread y resto, con React al lado; el host con sus atributos y eventos, con Angular al lado) y pasado a HTML a petición de Pedro, antes de su revisión: ocho páginas bajo `/docs/template-syntax`, creadas con `fudic g page` y rellenadas desde el Markdown. El nav de capítulos las lista. Hallazgo 9 del framework (booleanos en `aria-*`). |
| 2026-11-19 | Capítulo 2 en HTML: `@while` con `@empty` en Expresiones, y `@await` como página propia (`/docs/template-syntax/await`), con `<template for>` del HTML Living Standard como lo que emitirá en el futuro. Pedro pidió estos cambios directamente en el HTML: el Markdown ya no se mantiene al día. |
| 2026-11-19 | Capítulos 1 y 2, **hechos**. Desde el capítulo 3, notas en el chat y HTML directo, sin Markdown. |
| 2026-11-19 | Capítulo 3, **Reactividad y ciclo de vida**, en HTML para revisión: Signals (`/docs/reactivity`, con el patrón store y lo que admite un `computed`), Ciclo de vida (hooks de componente y de página) e Hidratación. `task` va al capítulo 5; el Service Worker y el render isomórfico, a un capítulo propio. |
| 2026-11-19 | Capítulo 4, **Estilos**, adelantado y en HTML para revisión: cuatro páginas bajo `/docs/styles`, creadas con `fudic g page`. El índice se renumera: Estilos es el 4 y el antiguo 9 queda en Rendimiento; Baseline se desarrolla en Herramientas. Hallazgos: el 6 del framework, vuelto a comprobar; el 11 nuevo (una `@` en un atributo del `<head>`); y el 10 de la CLI (sin generador para `styles`). Lighthouse en las cuatro páginas: móvil 99/100/100/100, escritorio 100/100/100/91 (el 91, por el enlace «Empezar» del nav, que ya pasaba en el capítulo 3). |
| 2026-11-20 | Se adelanta Servidor y datos al 5 y nace el capítulo 7, Service Worker, donde va el incremental: así nadie lee una página que use el `.fudapi` antes de verlo. El índice se renumera y los números de capítulo desfasados de las páginas escritas apuntan al bueno, con enlace donde la página existe. |
| 2026-11-20 | Capítulos 5, **Servidor y datos**, 6, **Páginas y rutas**, y 7, **Service Worker**, en HTML para revisión: dieciocho páginas creadas con `fudic g page`. Los fragmentos de `.fudapi` que no salen de `examples/basic` se comprobaron con el validador real. Hallazgos 12 a 24 del framework (entre ellos, el arranque en Node del ejemplo sirve la página de error en vez de un fichero estático) y 11 a 13 de la CLI. Lighthouse, una página de cada capítulo: móvil 99/100/100/100, escritorio 100/100/100/91 (el mismo 91 del enlace «Empezar»). |
| 2026-11-20 | El 91 de SEO en escritorio era la auditoría `link-text`: «empezar» está en la lista de textos no descriptivos de Lighthouse, y el enlace solo cuenta donde se ve (en escritorio, la lista de capítulos siempre abierta) y cuando no apunta a la página medida. El nav dice ahora «Empezar con Fudic»; ningún otro enlace del sitio está en la lista, de ningún idioma. Escritorio: 100/100/100/100. Hallazgos 25 a 27 del framework, de la revisión de `@fudic/forms` para el capítulo 8. |
| 2026-11-20 | Capítulo 8, **Formularios**, en HTML para revisión: siete páginas creadas con `fudic g page`. Los fragmentos de `.fudapi` que no salen de `examples/basic` se comprobaron con el validador real, y las URLs externas, una a una. «El servidor» (capítulo 5) decía que `maxArgs` es «cuántos argumentos», con un `100` de ejemplo: son los bytes de la parte `$args`, 1 MB por defecto. Hallazgos 25 a 27 del framework y el 6 de la CLI, otra vez. Lighthouse en las siete: móvil 99/100/100/100 (el 99, la preview sin compresión), escritorio 100/100/100/100. |
| 2026-11-20 | Todos los enlaces externos de la documentación abren en otra pestaña (`target="_blank" rel="noopener"`, 255 enlaces en 41 ficheros), para no perder la página que se está leyendo. `docs.css` lo avisa con una flecha ↗ y, para un lector de pantalla, con el texto «(se abre en otra pestaña)» como texto alternativo del contenido generado. Lighthouse sin cambios: móvil 99/100/100/100, escritorio 100/100/100/100. |
| 2026-11-20 | Reescritura para leer mejor de Estilos, Reactividad, El lenguaje `.fud`, Servidor y datos, Páginas y rutas y Formularios: cada página abre con su idea, un ejemplo corto por concepto y los detalles al final. Formularios pasa al 7, justo detrás de Páginas y rutas, y el Service Worker, al 8: el `.fudapi` es el mapa de todo lo que declara, y las rutas y los formularios lo desarrollan seguidos. |
| 2026-11-21 | Capítulo 9, **Internacionalización**, en HTML para revisión: cuatro páginas creadas con `fudic g page` (otra vez el hallazgo 6 de la CLI: layout relativo y título «I18n»). Sale del código de `@fudic/i18n`, `fudic translate`, `@fudic/server` y `examples/i18n`; los pipes no se repiten. URLs externas, una a una. |
| 2026-11-21 | Capítulo 10, **Inyección de dependencias**, en HTML para revisión: tres páginas creadas con `fudic g page`. Sale del código de `@fudic/di`, `@fudic/testing` y `examples/basic`; `@Service` se cuenta como decorador estándar que hoy se escribe `Service(C)`, porque la cadena de build aún no lo transforma. |
| 2026-11-21 | Capítulo 11, **Rendimiento**, en HTML para revisión: tres páginas creadas con `fudic g page`. Lo que descarga una página de la documentación, medido sobre el build (comprimido: HTML 8 KB, CSS 3 KB, fuente 23 KB, JS 12 KB, todo del índice lateral). Lighthouse 100/100/100/100 en las dos plataformas, LCP 0,13 s en escritorio e INP 16 ms (8–32), medidos por Pedro. |
| 2026-11-21 | Rendimiento gana el TTFB (la página en stream en `ssg`, `ssr` y `sw`, y `@await`) y el de la preview en local, 2,47 ms. Hallazgo 28 del framework: `FUD1552` sobre el runtime versionado. |
| 2026-11-23 | Capítulo 12, **Seguridad**, en HTML para revisión: cuatro páginas creadas con `fudic g page` (otra vez el hallazgo 6 de la CLI). Sale del código de `@fudic/config` (los `.headers` y la CSP), `@fudic/transport` (el nonce), `@fudic/dom` (la política `fudic`), `@fudic/typecheck` (`FUD1555`) y `@fudic/http`; sesión, `csrf` y `trustProxy` se enlazan sin repetirse. Configuración del Service Worker enlaza ya a Las cabeceras. URLs externas, una a una. |
| 2026-11-23 | Capítulo 13, **Pruebas**, en HTML para revisión: seis páginas creadas con `fudic g page` (otra vez el hallazgo 6 de la CLI). Sale del código de `@fudic/spec`, `@fudic/terms`, `@fudic/workbench`, `@fudic/testing`, `@fudic/history` y la CLI. Primera imagen de la web: una captura real del workbench sobre `app-tabs` con un criterio que falla (WebP de 89 KB, con hash y `loading="lazy"`), y su arreglo comprobado en verde. Hallazgos 30 y 31 del framework: las ejecuciones solo las apunta el MCP en el `.fudlog`, y el workbench se queda con un `.fudspec` a medio escribir. El booleano en `aria-*` resultó ser el nº 9, ya apuntado. |
| 2026-11-23 | Revisión entera de `hallazgos-fudic.md`: el 28 repetía el punto 3 del 5 y el 29 repetía el 9; quedan tachados como duplicados (como el 2), con lo nuevo pasado al original. El 11 cita al 3, que comparte raíz. Los números de capítulo de antes de reordenar pasan a nombres. «Sesión y cookies» corregida: sin HTTPS, `Secure` se quita en `fudic dev` y en la preview para entrar desde otro dispositivo, no por `localhost`. |
| 2026-11-23 | Capítulo 14, **Configuración**, en HTML para revisión: seis páginas creadas con `fudic g page` (otra vez el hallazgo 6 de la CLI). Sale del código de `@fudic/config` (lector, schema, `serve`, `diagnostics`, `baseline`), `@fudic/baseline`, `@fudic/diagnostics` (`fud-disable`), `@fudic/vite` (`sw.json` y lo que escribe en `.fudic` y `dist`) y `@fudic/conventions`. Pedro pidió cerrarlo aquí, campo a campo, sin esperar a Referencia, y añadir los ficheros generados; Baseline pasa de Herramientas a este capítulo, sin la bombilla. URLs externas, una a una. |
| 2026-11-23 | Capítulo 8, **Service Worker**, reescrito con la forma nueva (era el único con la antigua): cada página abre con su idea, sin tablas largas y los códigos en Detalles. «Configuración» se sustituye por Las cabeceras del Service Worker (`/docs/service-worker/headers`, creada con `fudic g page`), porque `sw.json` campo a campo pasó a Configuración; los enlaces de Seguridad apuntan a la página nueva. |
| 2026-11-23 | Lo que genera Fudic suma `src/fudic-env.d.ts`, que faltaba (lo vio Pedro): lo escriben `fudic new` y `fudic g spec`, y deja que un `.ts` importe un `.fud` donde responde el TypeScript de VS Code. |
| 2026-11-23 | Chrome avisaba de la captura del workbench (`LazyLoadImageIssue`) aunque lleva `width` y `height`: lo provoca `height: auto` de la guía. La imagen lleva ya su `aspect-ratio` en línea, comprobado sin aviso por el protocolo de DevTools. Hallazgo 32 del framework; el nº 8 de la CLI se repite con `fudic dev`. |
| 2026-11-23 | Capítulo 15, **Plugin de Vite**, en HTML para revisión: tres páginas creadas con `fudic g page` (otra vez el hallazgo 6 de la CLI). Sale del código de `@fudic/vite` y de `fudic dev`/`preview`. `prerender` y `paramFallback` se documentan como deben funcionar (hallazgos 16 y 19 del framework). El README de `@fudic/vite` se pone al día: modos en la línea de `load`, datos en el `.fudapi`, `defaults` en vez de `routes`, todas las opciones, dev/build/preview y los dos bootstraps como son hoy. |
| 2026-11-23 | Capítulo 16, **Editores**, en HTML para revisión: cuatro páginas creadas con `fudic g page` (otra vez el hallazgo 6 de la CLI), con una de referencia para todos los snippets, órdenes y ajustes. Sale del código de `packages/vscode` y `@fudic/language-server`. El README de la extensión se rehace (IntelliSense por fichero, bombillas, todos los snippets, órdenes y ajustes, Open VSX) y lleva ya su `LICENSE`, que `vsce package` pedía; el del language server se pone al día (sin `@server`/`@client`, el TypeScript incluido como respaldo, los otros ficheros, Neovim). Faltan el icono PNG y las capturas para el Marketplace. Hallazgo 33 del framework: el snippet `load` ofrece `isr`. |
| 2026-11-23 | Editores lleva cinco capturas reales de VS Code (las hizo Pedro): la tarjeta de un componente, los tokens tras `var(`, las lenses del `.fudapi` y del `.fudspec`, y la bombilla. Recortadas a lo que importa (fuera la barra de tareas y la de estado), WebP sin pérdida de 9 a 30 KB, con `width`/`height`, `aspect-ratio` en línea y `loading="lazy"`; sin precarga, porque lo primero que pinta la página es texto. Comprobado en Chrome por el protocolo de DevTools: sin avisos. El texto suma las lenses Run all · Run failing · Run y «Explain FUDnnnn». Las mismas imágenes van al README de la extensión, fuera del `.vsix`, y `vsce package` lleva `--baseImagesUrl` para que el Marketplace las encuentre en `packages/vscode`. |
| 2026-11-23 | Capítulo 17, **Herramientas**, en HTML para revisión: 31 páginas creadas con `fudic g page` (otra vez el hallazgo 6 de la CLI). Las 29 de comandos no están en el menú: se llega desde La CLI, y marcan «La CLI» en el menú. Salen de la ayuda de la CLI (`help/commands.ts`) y de su código; cada salida citada es de una ejecución real con `--dry-run` en un proyecto de prueba. Hallazgos 14 a 18 de la CLI (el enlace `localhost:8080` de los diagnósticos, `--version`, `g api` sobre un fichero que no existe, `--force --dry-run` con cambios vacíos, `(in )` en `accept`); el 13 y el 5, vueltos a comprobar. |
| 2026-11-23 | Capítulo 18, **Referencia**, empieza por Diagnósticos: una página `ssr` creada con `fudic g page` y `fudic g api` (hallazgos 6 y 19 de la CLI), con un buscador sin JavaScript. `docsUrl()` pasa de `#FUD0010` a `?code=FUD0010`, porque un ancla no llega al servidor, y `fudic.docs` a `https://fudic.dev/docs/reference/diagnostics` (cierra el hallazgo 14 de la CLI; SDD-50 al día). Hallazgo 37 del framework, `load` no veía la query, arreglado en `@fudic/server` y `@fudic/testing` con el visto bueno de Pedro. Los tests del sitio pasan a 30 s cada uno: el primer `visit` ya rozaba los 5 s. |
| 2026-11-23 | Capítulo 18, **Referencia**, entero para revisión: once páginas más creadas con `fudic g page` (hallazgo 6 de la CLI). Solo lo que importa una app, sacado del código export a export; lo interno se nombra en una línea. Los fragmentos de `.fudapi` y `.fudspec` pasaron por los validadores reales. Al contrastar, se corrigió la guía donde no decía lo que hace el código: `createApp` sin `prerendered` en Ponerlo en marcha, `get search-json` en Funciones, el modo deducido sin `load` en Los modos, `.fudspec` en `fud-disable`, los ficheros en Tipos, el tercer resultado de `run` en La tarea, el foco tras un rechazo, y `@raw` con HTML del servidor (en `ref` y `@raw`, Trusted Types y Tipos). Hallazgos 38 a 44 del framework, y otra vez el 22. |
| 2026-11-23 | Diagnósticos, tras la revisión de Pedro: cada código tiene su página, `/docs/reference/diagnostics/FUD0010` (`ssr`, creada con `fudic g page` y `fudic g api`), y `docsUrl()` apunta a ella; el buscador redirige con un `302`, y `/diagnostics/10` con un `301` a la forma canónica. La tarjeta lleva el color de su severidad y el arreglo, aparte, en verde. SDD-50 al día. |
| 2026-11-23 | Capítulo **Términos propios**, nuevo, a petición de Pedro: cinco páginas creadas con `fudic g page` (hallazgo 6 de la CLI). Sale del código de `@fudic/terms`, `@fudic/spec` y del motor del workbench. La página de `selfTest` que se propuso no se escribió: nadie lo ejecuta (hallazgo 45 del framework); va dentro de Cómo funciona un término. «Tus propios pasos» se quita de Pruebas y sus enlaces van al capítulo nuevo. Criterios decía que un texto que nunca llega da `FUD1202`: falla con su evidencia. Hallazgos 45 y 46. |
| 2026-11-24 | Portada: el boceto `hero.html` pasa a `index.fud`, con el layout `home` y `<ui-command>` en `@web/ui`. Lighthouse 100/100/100/100 en móvil y escritorio. Boceto borrado. |
| 2026-11-25 | **Tutoriales**: plan en [tutorial/README.md](tutorial/README.md), app `web/apps/tutorials` en `/tutorials/`, «Tutoriales» en la cabecera y el pie, la portada con las 16 categorías y el primer tutorial (`first-app`), con su solución en `tutorials/first-app/`. |
| 2026-11-26 | **Vienes de otro framework**, según [vienes-de.md](vienes-de.md): cinco páginas bajo `/docs/coming-from`, creadas con `fudic g page` (hallazgo 6 de la CLI), un grupo en el menú tras «Empezar con Fudic», una nota en la portada y el enlace en la nota de «Empezar con Fudic». El contador de ejemplo se compiló en el build. Un componente de Fudic no puede convivir en una página con un custom element ajeno: hallazgo 91 del framework, y la página de Web Components no lo promete. |
| 2026-11-26 | **Términos propios**, rehecho a petición de Pedro («si alguien lee docs/terms sale corriendo»): la anatomía, el `ctx` y los códigos pasan a una página de referencia al final, y el capítulo abre con un término de la CLI al verde. Cada término, salida y acción del editor, ejecutados en una tienda de prueba con `fudic spec` y el language server: `cart-has`, `signed-in-as`, `add-to-cart`, `cart-is-empty` con `bench.js` y `negative`, `setup` con el tema oscuro y un `text` que sustituye al de Fudic. Títulos nuevos en el menú y en los enlaces que llegaban. Hallazgo 65, vuelto a comprobar. |
| 2026-12-02 | **Estilos** al día con la guía abierta: La guía de estilos reescrita (`@fudic/guide` sin marca, `fudic guide list` y `eject`, quién gana, las tres acciones del editor), La marca nueva (`src/brand/`, `libs/brand`, favicon, quitar la fuente, recortarla con fontTools) y Cómo llega el CSS con `fudic:css`, una hoja por página y las early hints de la fuente. En la CLI, la página nueva de `fudic guide`, y `new`, `generate guide`, `generate style`, la portada de la CLI y `generate` al día; `guide.pieces` en los campos de `fudic.json`; fuera `/logo.svg` de `sw.json` y El servidor. Cada salida, de una ejecución real. Hallazgos de la CLI: el 6 y el 17, vueltos a comprobar, y el 36 nuevo (la ayuda de `guide`). |
| 2026-12-09 | **HTTPS en local (SDD-90)**: página nueva `fudic cert` en la CLI; `--https` en `fudic dev` y `fudic preview`; «Las cabeceras», «Early hints» y «El servidor» dicen cómo ver HSTS y el `103` en local y qué avisa `FUD1604`. Los tutoriales `early-hints`, `security-headers` y `observatory` quedan para cuando se retomen. |
| 2026-12-09 | **Arquitectura**, capítulo nuevo tras «Vienes de otro framework», según la propuesta que aprobó Pedro: tres páginas creadas con `fudic g page`, siete escenas SVG en un snippet propio (`architectureArt`), un grupo en el menú, y el paginador de «Empezar con Fudic» y de «Sintaxis de plantillas» pasa por el capítulo. El Service Worker se cita como opción, porque solo existe con `sw.json`. Se retira `docs/arquitecture/stream/fudic-arquitectura-3-hilos.svg`, del transporte de tres hilos que ya no existe. |
| 2026-12-10 | **Lo que carga una página (SDD-93)**: «Hidratación» cuenta cuándo empieza el runtime (al quedar libre el navegador, y antes si llega un gesto) y que un envío de formulario espera a sus controles; «Cuándo despierta un componente», qué despierta al cargar (el componente más externo y lo que pinta) y las dos prioridades del `<head>`; «Las cachés del navegador» y «Qué la hace rápida», la librería de componentes publicada una vez bajo `/_fudic/` y compartida entre apps. |
| 2026-12-17 | **Publicar (SDD-92)**, capítulo nuevo tras el Plugin de Vite, con el apartado Conectores que pidió Pedro y Cloudflare dentro: tres páginas creadas con `fudic g page` (el `href` del layout ya sale bien), con las salidas de una app real (`fudic add cloudflare`, `fudic build`, `fudic preview` con `wrangler dev`, `fudic deploy --dry-run`). «La CSP» cuenta la página terminada en el build con su política en un `<meta>` y `'unsafe-inline'` de respaldo; «El build y la preview», cómo se configuran los source maps, también los del runtime; página nueva `fudic deploy`; `add`, `new`, `build`, `preview`, «Las cabeceras», «El servidor» y «Lo que genera Fudic», al día. Al escribirlo salieron y se arreglaron: `fudic add cloudflare` acababa en Windows con «El sistema no puede encontrar la ruta especificada» y código 1, y las salidas de la CLI daban rutas absolutas. |
| 2026-12-17 | **Escribir un conector**, página nueva dentro de Conectores (Pedro: «se diseñó todo para que cualquiera pudiese hacer un conector»): el paquete que exporta `adapter`, `fudic add <paquete>`, lo que recibe (`DeployUnit`, `BuiltApp`, `assetLayout`, `headerPlan`, cada `FileKind`), `prepare`, cómo se monta `server.mjs` con `createServer`, la preview y la publicación, `scaffold`, `external` y `devAliases`, y las reglas. Antes de escribirla hubo que abrir el código, que solo cargaba `@fudic/<destino>`: un destino es ahora uno de Fudic o el nombre del paquete del conector, y `FUD1622` y `FUD1623` dan los errores y avisos de un conector (SDD-92 §8.2). Probado con un conector de prueba instalado en una app: `fudic add` y `fudic deploy --dry-run`. Conectores, `fudic add` y la herramienta `fudic_add` lo cuentan. Y en Cloudflare, «Tu dominio» decía que `workers.dev` quita el `ETag`; medido hoy, lo lleva y da `304`: corregida, y también la guía del MCP. |
| 2026-12-17 | **Escribir un conector, rehecha, y `@fudic/deploy` en la Referencia (SDD-94).** Pedro: la página no se podía seguir; su código no compilaba y no había referencia. Ahora la página es un conector entero, `fudic-connector-folder` (`examples/connector-folder`), copiado fichero a fichero del repo (un test lo compara), con su test de `deploy` y un `DeployIo` falso, y las salidas reales de su app de prueba: `fudic add` con la línea de conector de terceros, `build`, `preview` con `curl` y el `304`, dos `deploy`, deshacer y `--env`. Página nueva `/docs/reference/deploy`, con cada export y todos sus campos (su test la compara con el paquete). Conectores cuenta entornos, deshacer, `--json` y lo que puede hacer un conector; Cloudflare, sus entornos, `wrangler rollback` y un workflow de CI; `fudic deploy`, `--env` y `--json` con salidas reales. «Adapter» pasa a «connector» en todo. Lighthouse 100/100/100/100 en móvil y escritorio en las cinco páginas. |
| 2026-12-18 | **Internacionalización, al día con los hallazgos 163–166.** «Traducir una app»: `i18nMeta` en `fudic.json` y las `<meta>` entre lo que se traduce solo. «Textos en el código»: `t` sin import en un `.fud`, `@t("…")` en cualquier sitio de la vista y en un argumento de `@render`, la `t` propia de un fichero y `FUD1020` para una `t` que no se llama. «Idiomas y URLs»: un enlace absoluto al `site` recibe el idioma, la página no escribe su `canonical`, y `og:url` con `i18nMeta.url`. La referencia de `@fudic/i18n` y los campos de `fudic.json`, igual. La guía de estilo de los capítulos deja de pedir `canonical`. |
| 2026-12-19 | **La web en inglés, cerrada** ([traduccion.md](traduccion.md)). El inglés, primer idioma, va en la raíz (`/docs/x`) y el español en `/es/docs/x`, sin redirección ni `307` (hallazgos 170 y 171, `prefixFirstLocale` para volver a prefijar). Las tres apps traducidas: 0 sin traducir, 0 por revisar. Portada nueva, selector de idioma en el idioma de la página y `translate="yes"` dentro de `translate="no"`. `close` en verde sobre `main` y la web publicada desde `main`. |
