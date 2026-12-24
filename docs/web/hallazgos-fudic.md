# Hallazgos del framework

Lo que la web encuentra en Fudic y no es de la CLI (esos van en
[hallazgos-cli.md](hallazgos-cli.md)): el compilador, el runtime, el servidor o la guía de
estilos. Mismo formato: qué pasó, cómo se resolvió en la web y qué debería hacer Fudic.

## 1. La preview no comprime — Resuelto el 2026-11-27

- **Qué pasó.** Lighthouse sobre la preview marca `uses-text-compression`: el HTML de
  `/docs/getting-started` sale en 38,7 KB sin comprimir (10,3 KB con gzip, 9 KB con brotli), y
  la CSS y los módulos JS igual. En `packages/server/src` no hay rastro de `gzip`, `brotli` ni
  `content-encoding`. Medido con un proxy brotli delante, la página pasa de 99 a 100 en móvil
  (FCP de 1,4 a 1,2 s).
- **Cómo se resolvió.** No se ha resuelto todavía. Está en el plan de antes del lanzamiento
  ([notas-lanzamiento.md](notas-lanzamiento.md)).
- **Qué debería hacer.** **Solo la preview**, para que medir en local refleje producción:
  comprimir al vuelo según `Accept-Encoding` con lo que trae Node (brotli y gzip en `zlib`, y
  zstd cuando deje de ser experimental), con `Vary: Accept-Encoding` y sin recomprimir woff2 ni
  imágenes.
- **Qué no debería hacer.** Precomprimir en la build (`.br`, `.gz`). La compresión es del
  transporte, se negocia petición a petición, y la hace el hosting: Cloudflare, Netlify, Vercel
  o un Caddy delante ya sirven brotli y zstd, y adoptan el siguiente formato sin esperar al
  framework. Precomprimir triplica ficheros, alarga la build y congela los formatos. La
  documentación lo dirá en una línea: la compresión la hace tu hosting; la preview comprime para
  que tus mediciones sean reales.
- **Resuelto el 2026-11-27.** `@fudic/vite` comprime en la preview (`src/compress.ts`, un
  middleware que va el primero y envuelve las páginas de `@fudic/server` y los ficheros de Vite):
  brotli o gzip según `Accept-Encoding`, `Vary: Accept-Encoding`, sin tocar fuentes ni imágenes,
  y una página en streaming sigue saliendo por trozos. `fudic preview` lo hereda: su proxy pasa
  las cabeceras y los bytes tal cual. Brotli va a calidad 5: con la 11, la que trae Node por
  defecto, la página de 37 KB tardaba unos 50 ms en el servidor en vez de 8. Medido en
  `web/apps/site`:
  - `/docs/getting-started`: 37.160 B → 9.405 B; la portada, 18.031 B → 4.806 B; la hoja de la
    guía, 4.630 B → 1.292 B.
  - Lighthouse 12.8.2 móvil, tres pasadas: la portada, **100** (FCP 1,3 s);
    `/docs/getting-started`, 99 (FCP 1,4 s), con `uses-text-compression` en verde. Lo que le
    queda a esa página son las dos hojas que bloquean el render (la guía y `docs.css`): es el
    nº 108.
  - **Lo que no se vio al apuntarlo.** La preview de Vite 8 sí comprime, con su propio middleware
    (`@polka/compression`, solo gzip, desde 1 KB), pero va después de los de los plugins: las
    páginas, que contesta `@fudic/server` antes, salían sin comprimir; los ficheros, en gzip. Lo
    vio Pedro en DevTools tras el primer arreglo: los componentes y el CSS seguían en gzip, porque
    el gzip de Vite los envolvía por dentro y comprimía antes. Ahora el middleware de Fudic
    negocia una vez y deja `Accept-Encoding: identity` para lo que va detrás: todo sale en brotli.
    Lo de menos de 1 KB sale sin comprimir, a propósito (Lighthouse no cuenta ahorros tan
    pequeños).
  - **El 99 que quedaba no era el CSS.** Pedro lo atribuyó a `docs.css`. Medido aislando cada
    factor en `/docs/getting-started` (cinco pasadas cada uno): con `docs.css` en línea, 99 y el
    mismo FCP (1,37 s); con la guía también en línea, igual; sin la precarga de la fuente, peor
    (1,61 s); **sin los 18 `modulepreload`, 100 (1,12 s)**. Los `modulepreload` del runtime y de
    los componentes no pintan nada, pero con su prioridad por defecto se reparten las primeras
    idas y vueltas con la fuente, que está en el camino del primer pintado. Ahora el emit los
    escribe con `fetchpriority="low"` (`writeRuntimeTags`): se descubren igual de pronto y ceden
    el paso. Con el build real, `/docs/getting-started`, la portada y
    `/docs/template-syntax/expressions` dan **100** en las tres pasadas, con el FCP en 0,96–1,0 s
    y la página interactiva en el mismo instante que antes (1,52–1,69 s).

## 2. ~~Un componente que se hidrata al cargar entra en la cadena crítica~~ (descartado)

- **Qué pasó.** `ui-toc` usa `onConnect`, así que se hidrata al cargar, y la página lleva un
  `modulepreload` de prioridad alta por cada módulo del runtime que necesita (quince). La sospecha
  era que competían con el primer pintado.
- **Cómo se resolvió.** Medido: con **todo el JS bloqueado**, Lighthouse en móvil da lo mismo
  (92, FCP 2,6 s). Los preloads no pesan. La causa del 92 eran las fuentes (nº 4).
- **Qué debería hacer.** Nada.

## 3. Un `<link href>` no puede nombrar un fichero de otro paquete

- **Qué pasó.** El layout de la documentación precarga la fuente de la guía. Se intentó con
  `<link rel="preload" href="@web/guide/fonts/inter-tight-wght-400-600.woff2" …>`, igual que
  `<link rel="layout" href="@web/ui/…">`:
  - el compilador lee `@web` como una expresión y el prerender falla con `FUD0620` («web is not
    defined»), un mensaje que no apunta a la causa;
  - escapado como `@@web/…`, compila, pero el HTML sale con `@@web/…` literal: ni se desescapa a
    `@` ni se resuelve como fichero.
- **Cómo se resolvió.** Con la ruta relativa `../../../guide/fonts/…` en
  `web/libs/ui/src/layouts/docs.fud`. La build la reescribe al mismo `/assets/…-<hash>.woff2` que
  el `url()` del `@font-face`, pero cruza de `@web/ui` a `@web/guide` por disco y se salta los
  `exports` del paquete (lo mismo que el nº 6 de la CLI).
- **Qué debería hacer.** Resolver un `href` con nombre de paquete (`@scope/pkg/…`) en cualquier
  `<link>` del head, como ya hace con `rel="layout"`, `"snippet"` y `"component"`. Y que `@@`
  en un atributo produzca `@`. Va con la fase de las `@` de la gramática.
- **Vuelto a comprobar** el 2026-11-27, al mover la guía de `web/libs/guide` a `packages/guide`
  (`@fudic/guide`). La ruta relativa de la precarga dejó de existir, y el build **no dijo nada**:
  el HTML salió con `href="../../../guide/fonts/…"` tal cual, una precarga rota en cada página de
  las tres apps. Con `../../node_modules/@fudic/guide/fonts/…` el `@fudic` se lee como expresión
  y el prerender falla con `FUD0620` («fudic is not defined»). Se dejó
  `../../../../../packages/guide/fonts/…`, que cruza del monorepo a otro paquete por disco. **Qué
  debería hacer, además:** avisar de un `href` relativo de un `<link>` que no apunta a ningún
  fichero, en vez de copiarlo tal cual.
- **Resuelto el 2026-11-28.** `@@` en un atributo del `<head>` sale como `@`; un `href` que no
  está junto al `.fud` se resuelve como paquete, por sus `exports` (`@@fudic/guide/fonts/…` en el
  layout de la documentación); y `FUD0363` se dice aunque el fichero sea de una librería.

## 4. La guía no puede pedir que se precargue su fuente — Resuelto el 2026-12-02

- **Qué pasó.** Lighthouse en móvil daba **92** en `/docs/getting-started` (FCP 2,6 s) frente al
  100 de `examples/basic/hidratacion` (`preview:nosw`). Medido factor a factor, la causa eran las
  **cuatro fuentes** de la guía (192 KB): sin ellas, 99–100. Con `font-display: swap` la página
  no se bloquea en un móvil real, pero Lighthouse simula la red lenta con todo lo que llegó antes
  del primer pintado, y en local las fuentes llegan dentro del periodo de bloqueo de `swap`.
  Además, la fuente solo se descubre tras descargar la CSS, y `fudic.json` de una guía declara
  `sheet` e `icon` pero no tiene forma de declarar un `preload`.
- **Cómo se resolvió.** Una sola fuente, Inter Tight, recortada a pesos 400–600 y a Latin-1 más
  puntuación tipográfica (23 KB, con su `unicode-range`); la mono y la cursiva, del sistema.
  El layout la precarga a mano (ver el nº 3). Resultado: **99** en móvil (FCP 1,4 s), **100** con
  compresión. El recorte con fontTools está en `packages/guide/README.md`.
- **Qué debería hacer.** Que la guía declare sus fuentes críticas
  (`"guide": { "preload": ["fonts/…woff2"] }`) y Fudic escriba el
  `<link rel="preload" as="font" type="font/woff2" crossorigin>` y su Early Hint en cada página
  que enlaza la guía. Si la CLI llega a instalar fuentes (algo como `fudic add font`), que
  automatice el recorte: el usuario no debería tocar Python.
- **Resuelto el 2026-12-02.** Con SDD-89 la fuente es de la marca del proyecto (`src/brand/`, o `libs/brand` en un workspace) y la precarga la escribe el layout que crea la CLI. Un `<link rel="preload" as="font">` del `<head>` entra en las early hints de la ruta, detrás de la hoja y con su `type` y su `crossorigin`. No hace falta un campo `guide.preload`.

## 5. `assets.headers` no cubre los ficheros que Fudic emite, y no deja agrupar rutas

- **Qué pasó.** Lighthouse marcaba caché corta en `/docs/getting-started`. La plantilla de
  `assets.headers` solo da caché larga a `/assets/**`, pero la build escribe otros dos tipos de
  fichero con hash **fuera** de `/assets/`, que caen en `/**` (`no-cache`):
  - el runtime compartido, `/_fudic/<versión>-<hash>/core/…`, `/dom/…`, `/transport/…`;
  - el coordinador de cada ruta, `/fudic-main-<hash>-<build>.js`, en la raíz (con Service Worker
    también `/fudic-boot-<build>.js`).

  Al intentar darles la misma caché que a `/assets/**` sin repetir el bloque, aparecieron tres
  problemas, medidos con `parseHeaders` y `assetDecisionsFor` y con `vite preview`:

  1. **Un bloque admite una sola ruta, y equivocarse es silencioso.**
     - `/assets/**,/_fudic/**` se lee como **una** ruta literal con coma: no casa con nada y todo
       sigue en `no-cache`. Solo deja un `FUD1553` de nivel *hint*, que la build no imprime.
     - Dos rutas seguidas en columna 0 (`/assets/**` y debajo `/_fudic/**`) cierran la primera
       como un bloque **vacío**, sin aviso: `/_fudic/**` se lleva la cabecera y `/assets/**` se
       queda sin ella. Es la peor de las dos: rompe lo que ya funcionaba.
  2. **El patrón del main no es evidente.** `/fudic-main-*.js` funciona (`*` no cruza `/`, el main
     está en la raíz), y también `/fudic-main-*`, pero nada en la plantilla ni en la
     documentación dice que ese fichero existe ni dónde vive.
  3. **`FUD1552` da un falso positivo con `/_fudic/**`.** La build avisa «immutable on /_fudic/**
     keeps the old /_fudic/0.0.1-689426ec/core/effect.js in the browser: its name has no hash» y
     propone quitar `immutable`. Es falso: el hash está en el **directorio** (`0.0.1-689426ec`),
     y `isHashedName` (`packages/vite/src/headers.ts`) solo mira el nombre del fichero. El consejo
     del diagnóstico llevaría a servir el runtime sin caché.
- **Cómo se resolvió.** En `web/apps/site/assets.headers`, un bloque por ruta, la misma cabecera
  repetida tres veces: `/assets/**`, `/_fudic/**` y `/fudic-main-*.js`. Medido con `vite preview`:
  los tres salen con `public, max-age=31536000, immutable`; las páginas y `fudic-routes.json`,
  con `no-cache`. El `FUD1552` sigue saliendo en la build y se ignora.
- **Qué debería hacer.**
  - **La plantilla** (`HEADERS_TEMPLATES.assets` en `packages/config/src/headers/templates.ts`,
    que es a la vez lo que escribe `fudic new` y lo que vale un fichero ausente) debe nacer con
    caché larga para todo lo que la build emite con hash, no solo para `assetsDir`. Una app
    recién creada debería sacar el 100 en caché sin que su autor sepa qué es `_fudic`.
    Mejor aún: que esos ficheros sean **de Fudic**, como ya lo son `/fudic-sw.js` y
    `/fudic-routes.json` (`FUDIC_PATHS`): sus nombres los elige Fudic y siempre llevan hash, así
    que Fudic puede darles `immutable` por su cuenta y dejar `assets.headers` para lo del autor.
  - **Varias rutas por bloque**: varias líneas de ruta seguidas en columna 0 comparten las
    cabeceras de debajo. Es la lectura natural y no choca con nada de la sintaxis actual.
  - **Un bloque sin cabeceras es un error** con su span (`FUD1540` u otro código), nunca un
    bloque vacío en silencio. Y una ruta con `,` merece una pista que diga que la coma no separa
    rutas.
  - **`isHashedName`** debe contar como con hash un fichero bajo un directorio con hash
    (`/_fudic/<versión>-<hash>/…`), o `checkAssets` debe saber que `_fudic/` es de Fudic.

- **Vuelto a comprobar (capítulo 11, Rendimiento).** El falso positivo de `FUD1552` del punto 3
  sigue saliendo en cada `pnpm build` de `web/apps/site` (worktree `web-publica`). Pedro no lo ve
  con build y preview en su copia: falta reproducirlo allí para saber qué lo dispara aquí. Se
  apuntó por error como nº 28.
- **Vuelto a comprobar (tutorial `caching`), el 2026-11-26, en una app recién creada fuera del
  repo.** Con `/_fudic/**` en `assets.headers`, `pnpm build` avisa «immutable on /_fudic/** keeps
  the old /_fudic/0.0.1-9f3ea82f/dom/trusted.js in the browser: its name has no hash». Se
  reproduce, pues, fuera de este worktree. La página «Las cachés del navegador» enseñaba el runtime
  en `/_fudic/0.0.1/…`, sin el hash del paquete, y no nombraba `/fudic-boot-*.js`; corregida.
- **Resuelto el 2026-12-01.** La plantilla da un año de caché a todo lo que el build nombra con hash: `/assets/**`, `/_fudic/**`, `/fudic-main-*.js` y `/fudic-boot-*.js`, en un solo bloque, porque varias rutas seguidas en columna 0 comparten las cabeceras de debajo. Una ruta sin cabeceras es `FUD1540`, una ruta con coma da `FUD1557`, `isHashedName` cuenta el hash de una carpeta (el runtime ya no da el `FUD1552` falso) y esas rutas de Fudic no dan `FUD1553` cuando una app no tiene alguna.

## 6. No hay forma de escribir un estilo en línea que cambie

- **Qué pasó.** Al documentar el capítulo 2 (atributos y propiedades), comprobado con un build
  real de la web con componentes de prueba. Las dos vías fallan:
  - **`style=@expr` es un error** (`FUD0915`): la guarda trata un `style` dinámico como un
    atributo que carga recursos (un `url()` puede pedir lo que quiera), y el mensaje propone
    `style:prop`.
  - **`style:prop=@x` se acepta pero no se emite.** La decisión 22 de la gramática lo define
    como hermano de `class:`, y el parser, la proyección del editor, el resaltado y la superficie
    de CSS lo reconocen (`StyleBinding` en `packages/compiler/src/binding/nodes.ts`). Pero
    compilado `<p style:color=@c() @click=@f>x</p>`, ni el módulo de servidor ni el chunk de
    cliente contienen `color` ni `style`: el binding desaparece sin diagnóstico. Ningún ejemplo
    de `examples/basic` lo usa, así que nadie lo había visto.

  El resultado es que una barra de progreso (`width`), un color elegido por el usuario o una
  propiedad personalizada (`--color`) no se pueden escribir desde la plantilla.
- **Cómo se resolvió en la web.** El capítulo 2 no documenta `style:` ni `style=@expr`: para lo
  que cambia con el estado propone `class:`.
- **Qué debería hacer.** Emitir `style:` como `class:`: en el servidor, sumarlo al atributo
  `style`; en el cliente, `el.style.setProperty(prop, v)` al cambiar, y `removeProperty` con
  `null` o `undefined`, conservando lo que otros hayan puesto en `style` (igual que `class:`
  conserva las clases ajenas). Admitir propiedades personalizadas (`style:--color=@x`), que es la
  forma limpia de pasar un dato al CSS. Mientras no se emita, `style:` debería ser un error con
  código, no un silencio, y `FUD0915` no debería proponerlo.

- **Vuelto a comprobar (capítulo 4, Estilos).** Sigue igual: `style:color=@c()` no deja nada en
  el HTML ni en el chunk. Y el mensaje de `FUD0132` (Razor dentro de `<style>`) también propone
  `style:` como salida (`Write what changes in the markup (style=, style:, class:)`), igual que
  `FUD0915`: dos errores que mandan al autor a una sintaxis que se pierde en silencio. El
  `style="…"` **estático** sí funciona, en el light DOM y dentro de un componente, y es lo que
  documenta el capítulo 4, con su nota sobre `style-src-attr`.
- **Vuelto a comprobar (tutorial `attributes-and-classes`, 2026-11-25).** Sigue igual, ya con los
  paquetes instalados desde tarballs en un proyecto nuevo: `style="color: @color"` da `FUD0915`,
  cuya explicación propone `style:prop`, y `<p style:color=@color>` compila limpio y sale
  `<p>Overdue</p>`. El tutorial usa `class:`.
- **Resuelto el 2026-11-30.** `style:prop=@valor` escribe su propiedad: en el servidor, dentro del
  atributo `style`, detrás de lo estático; en el navegador, con `style.setProperty`. `null`,
  `undefined` o `false` la quitan, y un valor con `url(…)`, `;` o llaves no se escribe. Los mensajes
  de `FUD0915` y `FUD0132` ya proponen algo que funciona.
- **Vuelto a comprobar (tutorial `attributes-and-classes`, 2026-12-09).** Funciona, y el tutorial
  ya lo enseña, pero la documentación seguía diciendo que lo que cambia va con `class:`. Resuelto el
  mismo día: «Atributos y propiedades» tiene la sección «Estilos en línea» (`style:`, cuándo se
  quita, qué valores no se escriben y la CSP que pide), y la referencia del DOM la enlaza desde
  `FUD0915`.

## 7. Un handler delegado que llama directamente a una prop función no compila

- **Qué pasó.** En un componente que recibe `onPick: (option: string) => void`, el handler
  `<div @click=@onPick(option)>` con las filas marcadas `delegate:option="click"` rompe el chunk
  de cliente: el emit escribe `return onPick($z0()on);` (sustituye `opti` por la fila y deja
  `on`), y Oxc falla con `PARSE_ERROR`. Huele a un desfase de offsets al reescribir la llamada
  cuando su destino es una prop. Con una función intermedia del `@code`
  (`function pick(option) { onPick(option); }` y `@click=@pick(option)`) compila y funciona.
- **Cómo se resolvió en la web.** El ejemplo del capítulo 2 usa la función intermedia.
- **Qué debería hacer.** Compilar `@onPick(option)` delegado igual que `@pick(option)`. Es la
  forma natural de escribirlo, y `FUD0202` la propone tal cual para un callback.
- **Resuelto el 2026-11-28.** El handler delegado sustituye la fila en los argumentos antes de leer la
  celda de la prop: `@onPick(option)` sale `onPick()($z0())`.

## 8. Una ruta no puede pasar una prop función a un componente

- **Qué pasó.** Una ruta con `function chosen(option: string) { … }` en su `@code` y
  `<site-choice .onPick=@chosen>` en su markup falla al prerenderizar:
  `FUD0620: /probe failed to prerender: chosen is not defined`. El render de servidor nombra la
  función, pero las funciones del `@code` no están en el corte de servidor. El mismo uso dentro de
  un componente padre funciona, y una prop `Signal` (`.value=@quantity`) desde una ruta también.
- **Cómo se resolvió en la web.** El capítulo 2 enseña la prop función desde un componente.
- **Qué debería hacer.** Lo mismo que en un componente: en el servidor una prop función no se
  evalúa (no hay nada que pintar con ella), y en el navegador cruza por referencia.
- **Resuelto el 2026-11-28.** El servidor de una ruta declara la función que pasa por referencia como un
  stub inerte, igual que un componente; en el navegador cruza la de verdad.

## 9. Un booleano en un atributo `aria-*` sale como atributo booleano de HTML

- **Qué pasó.** Al documentar el host en el capítulo 2, con un build real. Un atributo con
  expresión sigue la regla de los atributos booleanos de HTML: `true` escribe el atributo vacío y
  `false` lo quita. En `aria-*` eso está mal: los estados de ARIA son enumerados, `"true"` o
  `"false"`. `<site-toggle role="switch" aria-checked=@on()>` sale sin `aria-checked` mientras está
  apagado (un lector de pantalla no anuncia «desactivado», sino un switch sin estado), y
  `aria-disabled=@disabled` con `true` sale `aria-disabled=""`, que ARIA lee como ausente.
- **Cómo se resolvió en la web.** El capítulo 2 escribe el texto a mano:
  `aria-checked=@(on() ? "true" : "false")`, y lo explica.
- **Qué debería hacer.** Para un atributo `aria-*`, serializar el booleano como `"true"` o
  `"false"`, y quitar el atributo solo con `null` o `undefined`. Mientras tanto, un aviso con código
  al pasar un `boolean` a un `aria-*`, con la bombilla que escribe el ternario.

- **Vuelto a comprobar (capítulo 13, Pruebas).** Sigue igual, y ahora un criterio lo caza: en
  `app-tabs` de `examples/basic`, `aria-selected=@(active() === 1)` pinta `aria-selected=""`, y
  `attribute role:tab/"Tab B" aria-selected "true"` falla con `actual aria-selected=""`. Con el
  ternario pasa en verde, y así lo escribe la página «El workbench». Se apuntó por error como nº 29.
- **Resuelto el 2026-11-28.** Un `aria-*` con expresión escribe `"true"` o `"false"`, y solo `null` o
  `undefined` lo quitan; en el servidor, en el cliente y en un spread.

## 10. Un `@evento` en el tag de un hijo recibe el `CustomEvent` de `emit`, y los tipos no lo ven

- **Qué pasó.** Comprobado con un build real. El hijo hace `emit("picked", option)` y el padre
  escucha en su tag: `<site-choice @picked=@onPicked>`, con `function onPicked(option: string)`.
  Compila sin errores, pero el chunk registra `$dom.event(host, "picked", onPicked)`: `onPicked`
  recibe el `CustomEvent` entero, y `answer.set(e)` guarda un objeto `Event` en un signal de
  `string`. Es lo que dice SDD-72 (el dato llega solo a `bus:`, `@fudic:result` y `@fudic:error`;
  `@mi-evento`, «sin cambios»), pero la proyección no tipa el parámetro: un handler que pide un
  `string` acepta un evento sin que el editor diga nada.
- **Cómo se resolvió en la web.** Pendiente de Pedro. El capítulo 2 no documenta escuchar un
  `emit` con `@evento` en el tag del hijo; enseña `bus:` y la prop función.
- **Qué debería hacer.** Dos piezas, y la segunda no depende de la primera:
  1. Extender la decisión 173 a un `@evento` en el tag de un componente cuyo nombre emite ese
     componente (el contrato de SDD-63 ya sabe qué nombres emite y con qué `detail`): la
     referencia y la lambda reciben el dato, y la llamada sigue con `$event` como vía de escape.
     Así `emit` se escucha igual con `bus:` que en el tag, sin `detail`.
  2. Tipar el handler en la proyección: hoy un `@picked=@f` con `f(option: string)` no da error
     aunque reciba un `CustomEvent`. Con la pieza 1, el tipo es el `detail` del contrato; sin
     ella, `CustomEvent<detail>`.
- **Resuelto el 2026-11-30.** Un `@nombre` en el tag de un hijo que emite `nombre` con un literal
  recibe el dato, como `bus:`: la referencia y la lambda reciben lo que se pasó a `emit`, y la
  llamada sigue con `$event`. El editor lo tipa como un receptor del bus: si el handler pide otro
  tipo, sale en rojo el argumento del `emit` del hijo, y un nombre que el hijo no emite ni es un
  evento del DOM sale en rojo en el tag.

## 11. Una `@` en un atributo del `<head>` de una página: ni se escapa ni se diagnostica

- **Qué pasó.** Al escribir las metas del capítulo 4, comprobado con un build real de la web:
  - `<meta name="description" content="… @import aplanado …">` en el `<head>` de una ruta tumba
    el build con un `PARSE_ERROR` de Oxc sobre el `.fud.ts` sintético (`Unexpected token`): el
    compilador toma `@import` por una expresión implícita y genera `(import)`. No sale ningún
    `FUD`, y el error apunta a una línea del TypeScript generado, no al `.fud`.
  - Con un nombre que no es palabra reservada el diagnóstico sí es bueno: `@sheet` en el mismo
    sitio da `FUD0907` (el nombre no está disponible en la vista), con su línea en el `.fud`.
  - Y el escape no funciona ahí: `content="… @@import …"` llega al navegador como `@@import`, con
    las dos arrobas. En el cuerpo de la página, `href="…/At-rules/@@font-face"` sí sale como
    `@font-face`. En el `<head>` no hay forma de escribir una `@` literal con la sintaxis del
    lenguaje.
- **Cómo se resolvió en la web.** Con la entidad HTML: `&#64;import`, `&#64;sheet`.
- **Qué debería hacer.** Que `@@` sea `@` en cualquier atributo, también en el `<head>` (la misma
  raíz que la segunda parte del nº 3, con un `href` del `<head>` de un layout). Que una
  palabra reservada tras `@` (`@import`, `@class`, `@new`…) sea un diagnóstico con código y span
  en el `.fud`, como ya lo es `@sheet` con `FUD0907`, en vez de un error de Oxc sobre el código
  generado.
- **Resuelto el 2026-11-28.** `@@` sale como `@` en cualquier atributo del `<head>` (con el nº 3), y una
  palabra reservada tras `@` da `FUD0058` en el `.fud`, con la propuesta de escribir `@@`.

## 12. El arranque en Node del ejemplo sirve la página de error en vez de un fichero estático

- **Qué pasó.** Al documentar el capítulo Servidor y datos. Comprobado cargando la app construida.
  - `examples/basic/node-server.mjs` y el ejemplo de `packages/server/README.md` montan
    `nodeMiddleware(…, { notFound: true })` **delante** de `staticFiles`.
  - `notFound` pinta un `404` para todo `GET` cuyo `Accept` incluya `text/html`
    (`packages/server/src/server.ts:311-319`).
  - Por eso una navegación directa a un fichero (`/logo.svg` o `/fudic-routes.json` abiertos en una
    pestaña) recibe la página de error. Un `<img>` o un `<script>` no lo notan, porque no piden HTML.
  - La opción está documentada para «el último middleware de la cadena, después de los ficheros del
    host» (`packages/server/src/node/index.ts:180-184`), y la preview lo hace bien
    (`packages/vite/src/plugin.ts:1268-1272`).
- **Cómo se resolvió en la web.** La página «El servidor» explica las piezas y el orden correcto
  (la app, los ficheros, la página de error), sin copiar el código del ejemplo.
- **Qué debería hacer.** Corregir el orden en el ejemplo y en el README. Mejor aún, una función de
  `@fudic/server/node` que monte las tres piezas en su orden, para que nadie tenga que acertarlo.
- **Resuelto el 2026-12-01.** `nodeApp(server, dir)` de `@fudic/server/node` monta la app, los
  ficheros de `dir` y la página de error en ese orden, como manejador de `node:http` o como
  middleware. El ejemplo, el README, la guía del MCP y la web lo usan.

## 13. Los diagnósticos de `sw.json` no salen nunca

- **Qué pasó.** Leído en el código al documentar el capítulo Service Worker; no reproducido.
  - `packages/vite/src/plugin.ts:926` se queda con `readSwConfig(…).config` y tira sus
    `.diagnostics`, y nadie más llama a `readSwConfig`.
  - Un `sw.json` mal escrito deja la app sin Service Worker sin decir nada (`FUD0390`).
  - Un `ttl` que no se entiende descarta su recurso en silencio (`FUD0392`).
- **Cómo se resolvió en la web.** La página «Configuración» lista los diagnósticos como deberían
  salir.
- **Qué debería hacer.** Reportarlos en el build y en dev, como los del resto de ficheros de la app.
- **Resuelto el 2026-12-02.** Los diagnósticos de `sw.json` (`FUD0390`, `FUD0392`) salen en el build, con los del resto del proyecto: un `ttl` que no se entiende avisa y un fichero que no se lee para el build. En `fudic dev` salen al arrancar, en sus dos líneas, y el servidor arranca sin Service Worker.

## 14. El HTML de `page persist` no caduca nunca

- **Qué pasó.** Leído en el código (capítulo Service Worker); no reproducido.
  - La regla es que una ruta no tiene dos TTL: con `page persist`, el HTML caduca con sus datos
    (`FUD0396`, `packages/vite/src/manifest.ts:99-109`).
  - Pero `servePage` (`packages/transport/src/router.ts:272-280`) sirve desde su índice sin mirar la
    frescura, y nada en `transport/src` lee `page.ttl`.
  - El HTML guardado solo desaparece al invalidar o con un despliegue nuevo.
- **Cómo se resolvió en la web.** La página «Datos y páginas en caché» cuenta la regla como está
  diseñada.
- **Qué debería hacer.** Comprobar la edad del HTML guardado contra `page.ttl` antes de servirlo.
- **Resuelto el 2026-12-01.** `servePage` mira la edad de la página guardada contra `page.ttl`:
  pasada, la borra y la sirve la red; la siguiente visita la vuelve a pintar con datos nuevos.

## 15. `"dev": "preview"` registra el Service Worker, pero nunca pinta

- **Qué pasó.** Leído en el código (capítulo Service Worker); no reproducido.
  - El manifiesto de desarrollo marca todas las rutas como `ssr` y sin `deps`
    (`packages/vite/src/dev.ts:94`), y el middleware de desarrollo no sirve `/sw/c/*`.
  - Con `"dev": "preview"`, el Service Worker se registra y deja pasar todas las navegaciones.
  - Lo mismo para el banco de trabajo, que fuerza `preview` (`plugin.ts:929`).
- **Cómo se resolvió en la web.** La página «Configuración» describe `preview` como lo que promete.
- **Qué debería hacer.** Lo que dice SDD-20 §4.11: en `preview`, rutas `sw` y chunks servidos en dev.
- **Resuelto el 2026-12-02.** Con `"dev": "preview"` (y en el banco de trabajo, que lo fuerza), `fudic dev` hace lo que dice SDD-20 §4.11: el manifiesto da a cada ruta su modo y sus chunks, y el servidor sirve esos chunks enlazables bajo `/sw/c/`, hechos con la misma pasada `link` del build, que se repite tras cada cambio. Comprobado en Chrome con el tutorial `offline`: al recargar `/news` la pinta el Service Worker, y al servidor solo le llega `/_fudic/data/news`. Con `"dev": "off"` todo sigue igual.

## 16. `paramFallback: 'notFound'` solo lo respeta el Service Worker

- **Qué pasó.** Leído en el código (capítulo Páginas y rutas); no reproducido.
  - El pase edge construye toda ruta no excluida (`packages/vite/src/edge.ts:196`).
  - El servidor pinta cualquier valor sin fichero prerenderizado
    (`packages/server/src/server.ts:229-240`).
  - Con `notFound`, un slug que `paths` no dio sigue pintándose bajo demanda en el servidor; solo
    el Service Worker se niega.
- **Cómo se resolvió en la web.** «Los modos» solo cuenta el comportamiento por defecto (`lazy`) y
  remite la opción al capítulo del plugin de Vite.
- **Qué debería hacer.** Que el servidor responda `404` para un valor fuera de `paths` cuando la
  opción lo pide.
- **Resuelto el 2026-12-01.** `server.mjs` marca las rutas `ssg` con `prerenderedOnly`, y el
  servidor solo sirve de ellas lo que el build prerenderizó: otro valor, página o datos, cae en el
  `404`. En la preview y en Node.

## 17. Sin red, unos datos que no llegan marcan la ruta como rota hasta reiniciar

- **Qué pasó.** Leído en el código (capítulo Service Worker); no reproducido.
  - Si `stores.data.get` rechaza (sin conexión, con `network-first` o `network-only` y sin copia),
    no es un `DataUnavailable`.
  - La ruta queda marcada como muerta hasta que el Service Worker se reinicia, y la respuesta sale
    con `x-fudic-fallback: link-error` (`packages/transport/src/router.ts:361-374`).
  - El rescate por la red también falla, porque no hay conexión.
- **Qué debería hacer.** Distinguir un fallo de datos de uno de enlace: el primero no debe matar la
  ruta.
- **Resuelto el 2026-12-01.** Unos datos que no llegan cuentan como los de un `load` que falla: la
  navegación va a la red, sin `link-error`, y la ruta sigue viva. Comprobado en Chrome sin red.

## 18. `network-only` guarda igualmente las respuestas `200`

- **Qué pasó.** Leído en el código (capítulo Service Worker).
  - `fromNetwork` guarda toda respuesta `200` no privada (`packages/transport/src/store.ts:211-213`),
    también la de `network-only`.
  - La copia no se lee nunca, pero ocupa espacio, y la guía del MCP dice «nunca se guarda».
  - SDD-69 §1 lo señaló, y solo se arregló el caso privado.
- **Qué debería hacer.** No escribir en la caché con `network-only`.
- **Resuelto el 2026-12-01.** Con `network-only`, `Store.get` ya no escribe la respuesta en la caché.

## 19. Una opción cualquiera en la línea de `load` anula los `defaults` del plugin

- **Qué pasó.** Leído en el código (capítulo Páginas y rutas).
  - `strategyOfLoad` cuenta cualquier opción como «declarada» (`packages/vite/src/strategy.ts:158`).
  - Un `load ttl 5m`, sin modo, hace que la ruta ignore su entrada de `defaults` y avise con
    `FUD0397`, aunque no declaró ningún modo (`mode.ts:99-110`).
  - Además, la opción `prerender` del plugin se resuelve (`options.ts:105`) y no la lee nadie.
- **Qué debería hacer.** Que solo un modo escrito cuente como declarado. Quitar `prerender` o hacer
  que funcione.
- **Resuelto el 2026-12-02.** Solo un modo escrito en la línea `load` cuenta como declarado: `load ttl 5m` toma el modo de `defaults`, sin `FUD0397`. Y `prerender: false` hace lo que dice la documentación: el build no escribe ninguna página, y las que serían `ssg` se pintan cuando se piden, como una `sw`.

## 20. Los patrones de `sw.json` llevan el `base`, y la plantilla de `g app` no

- **Qué pasó.** Leído en el código (capítulo Service Worker).
  - El router compara el patrón con la ruta entera, con el `base`
    (`packages/transport/src/router.ts:387-394`). Así lo hace
    `examples/workspace/apps/admin/sw.json` (`/admin/assets/**`).
  - La guía del MCP (`packages/mcp/guide/config.md:53`) dice que se escriben sin `base`.
  - `fudic g app`, cuyo `base` por defecto es `/<nombre>/`, escribe `"/assets/**"`
    (`packages/cli/src/plans/scaffold.ts:207`), que en esa app no casa con nada.
- **Cómo se resolvió en la web.** La página «Configuración» cuenta lo que hace el router: con `base`.
- **Qué debería hacer.** Decidir una regla. Sin `base` sería coherente con `assets.headers`, que va
  «by path without the base».
- **Resuelto el 2026-12-01.** Sin `base`: el router compara el patrón con la ruta dentro de la app,
  y lo que queda fuera de ella no es de ninguna clase. Así la plantilla de `g app` y la guía del MCP
  ya estaban bien; cambian `examples/workspace/apps/admin/sw.json` y la página «sw.json» de la web.
  Comprobado en Chrome con una app en `/admin/`.

## 21. `paths` solo admite textos en su tipo, aunque el prerender acepta objetos

- **Qué pasó.** Leído en el código (capítulo Páginas y rutas).
  - El prerender acepta en `paths` un texto para una ruta de un parámetro, o un objeto por nombre
    para varias (`packages/vite/src/prerender.ts:160-186`).
  - El tipo que genera el `.fudapi` es `() => readonly string[]`
    (`packages/api/src/emit/declarations.ts:208`).
  - Una ruta como `[lang]/docs/[page]` no puede enumerar sus valores sin saltarse el tipo.
- **Cómo se resolvió en la web.** «Los datos de la página» enseña `paths` con un solo parámetro.
- **Qué debería hacer.** Generar el tipo según los parámetros de la ruta: `string[]` con uno, y
  objetos con sus nombres con varios.
- **Resuelto el 2026-12-01.** El tipo de `paths` sale de los parámetros de la ruta: `string[]` con uno, y objetos con cada parámetro por nombre con varios (`{ lang, page }`). Lo mismo en el `paths` de las fixtures.

## 22. Textos de diagnósticos desfasados

- **Qué pasó.** Al contrastar los diagnósticos con el código (Servidor y datos, Páginas y rutas, Service Worker):
  - `FUD0397` y `FUD0398` hablan de `strategy()` y `paths()`, que ya no existen: el modo va en la
    línea de `load` y `paths` es una declaración del `.fudapi`. Además, `FUD0398` dice que la ruta
    «se pinta en el Service Worker», cuando sin Service Worker pasa a `ssr`.
  - `FUD1340` pone de ejemplo `on date i64`, y `i64` no es un tipo (da `FUD1080`).
  - `FUD1097` dice que una regla necesita `runs both` o `runs server`, y no cita `runs remote`.
  - El comentario de `packages/transport/src/bootstrap.ts:28` cita `FUD0721`, que hoy es `FUD0726`.
- **Vuelto a comprobar** el 2026-11-23, con el capítulo Plugin de Vite. Todo lo que aún habla de
  `strategy()`, para no tener que buscarlo otra vez:
  - `FUD0397` y `FUD0398` lo dicen también en el mensaje, no solo en el `.md`
    (`FUD0397.ts:6`, `FUD0398.ts:6`), y en el título de `catalog.generated.ts:81`.
  - `FUD0392`, que faltaba: el `.md` habla del `ttl` «in `strategy()`», y el mensaje y su variante
    se llaman `strategy().data.ttl` y `where: 'strategy'` (`FUD0392.ts:8,9,29`). Hoy el `ttl` va en
    la línea de `load`.
  - `FUD0393` y `FUD0394` están retirados y lo explican: esos están bien.
  - Comentarios de `@fudic/vite`: `mode.ts:8`, `options.ts:17` y `swconfig.ts:4`.
  - `@fudic/core` sigue exportando `strategy()` y sus tipos (`packages/core/src/strategy.ts`,
    `index.ts:62`), y el comentario de `element.ts:39` lo cita. Nadie lo lee ya: es API pública
    muerta.
  - El README de `@fudic/vite` contaba `strategy()`, la región `@server` y la opción `routes`.
    Este quedó arreglado en el mismo commit del capítulo.
- **Qué debería hacer.** Actualizar los `.md` y los mensajes. Quitar `strategy()` de
  `@fudic/core` o marcarlo como retirado.
- **Vuelto a comprobar (Referencia), el 2026-11-23.** Sigue igual. Además, el TSDoc de
  `StrategyDecl.page` dice que no tiene `ttl` propio y el tipo lo tiene (`strategy.ts:24`), y
  `RouteMode` y `CachePolicy` están repetidos en `@fudic/transport`, de donde los toma el plugin.
  La referencia de `@fudic/core` no documenta `strategy()`.
- **Resuelto en `@fudic/core` el 2026-12-01.** `strategy()`, `StrategyDecl`, `RouteMode` y `CachePolicy` ya no salen de `@fudic/core`, y los comentarios que lo citaban se han corregido. Quedan los textos de los diagnósticos y los comentarios de `@fudic/vite` y de `bootstrap.ts`.
- **Resuelto el 2026-12-01.** Los textos también: `FUD0392` y `FUD0397` hablan de la línea `load` del `.fudapi`, `FUD0398` de `paths` y de que la ruta pasa al Service Worker o, sin él, al servidor, `FUD1340` pone de ejemplo `on date f64` y `FUD1097` cita `runs remote`. Los comentarios de `@fudic/vite` ya no citan `strategy()`, y el de `bootstrap.ts` ya no existe.

## 23. Nombres de parámetro y palabras clave en el `.fudapi`

- **Qué pasó.** Comprobado con el validador (capítulo Servidor y datos):
  - Un parámetro de middleware en kebab-case (`per-minute  u16`) da en la declaración un `FUD1065`
    («no es válido aquí»), que no dice por qué. En el `use`, el mismo nombre da `FUD1070`, que sí lo
    explica.
  - Un argumento llamado como una cláusula (`use  str`) se lee como la cláusula y da
    `FUD1080 unknown middleware 'str'`, en vez del `FUD1076` que promete SDD-60 §3.1.
- **Cómo se resolvió en la web.** «Middlewares y cadena» dice que los parámetros van en camelCase.
- **Qué debería hacer.** `FUD1070` también en la declaración, y `FUD1076` para un argumento que se
  llama como una cláusula.
- **Resuelto el 2026-12-01.** Un parámetro o un campo en kebab-case da `FUD1070`, que dice la forma que toca. Un argumento llamado como `use` o `skip` (`use  str`) da `FUD1076`.

## 24. SDD con texto superado y sin nota de corrección

- **Qué pasó.** Al documentar Servidor y datos, Páginas y rutas y Service Worker, varios SDD dicen lo contrario que el código y no
  llevan la nota «Corregido por…»:
  - SDD-56 §3.1 y §3.5: la API de builders (`put().use().handle`), y un `data` de `_error.fud` sin
    `path`, `back` ni `home`.
  - SDD-60 §3.2, §3.7, §3.8 y §3.10: no hay `file`, solo `runs both|server`, un middleware sin
    mitades es un error y hay seis reglas de serie. Hoy son ocho, y `csrf` tiene `token`.
  - SDD-68 §3.1, §4.2 y §4.5: `run()` devuelve `R | undefined`; hoy devuelve `TaskResult`.
  - SDD-68 §4.8 da a entender que toda mutación refresca la página. Solo lo hacen las rutas de
    `invalidates`.
  - SDD-69 §4.1: `Secure` se quita en `localhost`. Hoy lo decide `secureCookies`, nunca el `Host`.
  - SDD-20 §3 y §4.2: el manifiesto ya no lleva `chunk`, `data`, `html` ni `csp`, y las cachés
    llevan el id de la app.
- **Qué debería hacer.** Anotar cada uno con la SDD que lo corrige, como ya se hace en otros.
- **Resuelto el 2026-12-04.** Cada pasaje lleva su nota «Corregido por…» con la SDD o el BUG que lo cambió: SDD-60 y SDD-73/87 en el 56; SDD-81, SDD-80 y SDD-67 en el 60; SDD-74 en el 68 (y una aclaración en §4.8); SDD-81 y SDD-90 en el 69; SDD-27, BUG-02, SDD-84 y BUG-33 en el 20.

## 25. Un control-componente entrega a un `<form>` ajeno el valor convertido en texto

- **Qué pasó.** Revisando `FudicControlElement` (capítulo Formularios): `#wire` hace
  `internals.setFormValue(String(value))` con cualquier valor del control
  (`packages/forms/src/element.ts`). Un `<form>` que no es de Fudic, con un `app-input` para un
  campo `file`, recibe en su `FormData` el texto `"[object File]"` en vez del fichero. Un `str[]`
  llega como `"a,b"` en una sola entrada, y un `bool` en `false` envía `"false"`, cuando una casilla
  nativa sin marcar no envía nada.
- **Qué debería hacer.** Lo que admite `setFormValue`: el `File` tal cual, un `FormData` con una
  entrada por elemento para las listas, y `null` para un `bool` en `false`.
- **Resuelto el 2026-12-01.** `setFormValue` recibe lo que enviaría un campo nativo: el `File` tal cual, una lista como un `FormData` con una entrada por elemento bajo el `name` del host, nada para un `false` y una fecha en ISO.

## 26. ~~Un formulario con `form:=` no envía nada sin JavaScript~~ (descartado)

- **Qué pasó.** El `<form>` de `/entrar` sale del servidor como `<form novalidate="">`, y sus
  campos sin `name` (`examples/basic/dist/entrar/index.html`). Sin JavaScript, enviarlo hace un
  `GET` a la misma página sin ningún dato. El formulario se lee y es accesible sin JavaScript, pero
  solo funciona con él.
- **Cómo se resolvió en la web.** La página «Enviar al servidor» lo dice tal cual.
- **Qué debería hacer.** Decidir si `form:=` debe tener un respaldo sin JavaScript (`method`,
  `action` hacia la función y `name` en cada campo) o documentar que no lo tiene.
- **Descartado el 2026-12-01.** `form:=` es el formulario de Fudic, y funciona con JavaScript: para enviarlo sin él, el servidor tendría que entender otro formato. Quien quiera un formulario sin JavaScript escribe un `<form action>` normal y lo envía donde quiera. La web ya lo dice así.

## 27. Textos desfasados en `/formularios` y en el README de `@fudic/forms`

- **Qué pasó.** `examples/basic/src/routes/formularios.fud` dice que el formulario «vive en su
  propio `.ts`» (hoy es un `.fudapi`), cita `Validity.Interacted` y `Validity.Rules` (hoy
  `validity interacted | rules`) y se titula «5 · Formularios». El README de `@fudic/forms` habla de
  las reglas de un grupo como «its second argument», del API de builders que ya no es pública.
- **Qué debería hacer.** Ponerlos al día con el `.fudapi`.
- **Resuelto el 2026-12-04.** `/formularios` se titula «Formularios», dice que el formulario lo declara `forms/user.fudapi` y habla de `validity interacted | rules`. El README de `@fudic/forms` ya no habla del segundo argumento de un grupo sino de su `summary`.

## 28. ~~`FUD1552` sobre el runtime, que lleva la versión en la URL~~ (duplicado del nº 5)

Es el punto 3 del nº 5. Lo que añadía, que en la copia de Pedro no sale, está allí, en «Vuelto a
comprobar». El número se conserva porque el registro de `README.md` lo cita.

## 29. ~~Un booleano en un atributo `aria-*` sale vacío~~ (duplicado del nº 9)

Es el nº 9. La comprobación con un criterio del workbench está allí, en «Vuelto a comprobar».

## 30. `fudic spec`, `fudic test` y el workbench no apuntan nada en el `.fudlog`

- **Qué pasó.** El README de `@fudic/history` dice que el `.fudlog` guarda «every run of its tests
  and criteria», pero solo lo escriben las herramientas `fudic_test` y `fudic_spec_run` del servidor
  MCP (`packages/mcp/src/runs.ts`). Quien trabaja sin agente aprueba con `fudic approve`, pero
  `fudic history` le dirá siempre `tests not run · spec not run`.
- **Cómo se resolvió en la web.** «Historial y aprobación» dice que las ejecuciones las apunta el
  servidor MCP.
- **Qué debería hacer.** Que `fudic spec` y `fudic test` (y quizá el workbench, al ejecutar todos)
  apunten su ejecución, o decir en el README quién la apunta.
- **Vuelto a comprobar** con el tutorial `history` (2026-11-26): tras `fudic approve` y dos
  `fudic spec` en verde, `fudic history` sigue diciendo `spec not run`.
- **Resuelto el 2026-12-02.** `fudic test` y `fudic spec` apuntan cada ejecución en el `.fudlog` de
  cada pieza, con el hash de antes, como el MCP: el runner de Vitest de la CLI dice cómo salió cada
  fichero de test, y de los criterios se lee el informe que deja el workbench. Un script `test`
  propio no se apunta. El README de `@fudic/history`, «Historial y aprobación» y las páginas de
  `fudic test` y `fudic spec` lo cuentan. El workbench del editor sigue sin apuntar.

## 31. El workbench se queda con un `.fudspec` a medio escribir

- **Qué pasó.** Al reescribir `app-tabs.fudspec` con `cat > fichero` (que primero lo vacía y luego
  escribe), el workbench enseñó `FUD0922 the header is missing` y no volvió a ejecutar cuando el
  fichero quedó completo. Un `touch` después lo arregló. Un editor guarda de una vez, así que es raro
  que pase trabajando, pero sí con herramientas o agentes que escriben por partes.
- **Qué debería hacer.** Volver a leer el fichero tras el último evento del watcher, o esperar a que
  deje de cambiar antes de ejecutar.
- **Resuelto el 2026-12-01.** Un cambio en el `.fudspec`, el fixture, un término o `bench.js` se lee
  cuando el fichero lleva 150 ms sin cambiar. Comprobado: `cat > fichero` daba un solo evento, con el
  fichero aún vacío, y ninguno después.

## 32. ~~La regla de `img` de la guía hace que Chrome avise de cada imagen con `loading="lazy"`~~ (descartado)

- **Qué pasó.** Al poner la captura del workbench (capítulo Pruebas), Chrome 157 da en DevTools
  `LazyLoadImageIssue` («specifies loading="lazy" without explicit width and height dimensions or
  aspect ratio styling»), aunque el `<img>` lleva `width="760" height="564"`. Aislado con páginas
  mínimas: lo provoca `height: auto` de `:where(img)` (`img.css` de la guía, la misma regla en la
  plantilla `packages/cli/templates/guide/img.css`). Sin esa línea no avisa, y sin `loading="lazy"`
  tampoco. Es un falso positivo: el navegador sí reserva el hueco (`aspect-ratio` calculado
  `auto 760 / 564`), así que no hay salto de layout. Pero cualquier app hecha con `fudic new` que
  use `loading="lazy"` verá el aviso.
- **Lo que no sirve.** `aspect-ratio: auto attr(width type(<number>)) / …` sigue avisando, y sin
  `auto` lo calla, pero `attr()` con tipo no está en Baseline (`FUD1526` en el build) y deforma una
  imagen cuyos atributos no sean su proporción real.
- **Cómo se resolvió en la web.** La imagen lleva `style="aspect-ratio: 760 / 564"`, además de
  `width` y `height`. Comprobado por el protocolo de DevTools: sin aviso.
- **Qué debería hacer.** Decidir. O el compilador escribe esa `aspect-ratio` en un `<img>` con
  `loading="lazy"` y `width`/`height` literales, o se documenta que Chrome avisa y no hay salto.
  Cuando `attr()` con tipo entre en Baseline, la guía puede ponerlo en `img.css`.
- **Descartado el 2026-11-28.** No es un bug: cómo trata las imágenes una app es cosa de quien
  la escribe, y el compilador no lo decide.

## 33. El snippet `load` del `.fudapi` ofrece un modo que no existe

- **Qué pasó.** Leído en el código (capítulo Editores). El snippet `load` ofrece a elegir
  `ssr`, `ssg` o `isr` (`packages/language-server/src/fudapi/snippets.ts:32`). `isr` no es un modo:
  los tres son `ssg`, `ssr` y `sw`. Elegirlo deja una línea de `load` que el parser rechaza. Es la
  única aparición de `isr` en los paquetes.
- **Qué debería hacer.** Ofrecer `ssg`, `ssr` y `sw`. Mejor aún, que no proponga ninguno por
  defecto, porque sin modo se deduce.
- **Resuelto el 2026-12-01.** El snippet `load` ya no propone modo (`load` y un campo): sin modo se deduce, y la completion tras `load ` ofrece `ssg`, `ssr` y `sw`.

## 34. Quitar la orden «Fudic: Toggle Comment» de la extensión

- **Qué pasó.** La extensión registra `fudic.toggleComment` con `Ctrl+/` (`Cmd+/`) en un `.fud`,
  que escribe `@* … *@`. Comentar es estándar y la gente sabe hacerlo; el capítulo de la sintaxis
  ya explica cómo se comenta HTML, JS y CSS, y que `@* *@` es el comentario que no llega al
  navegador. Una orden propia para eso sobra. Decisión de Pedro, 2026-11-23: se quita.
- **Cómo se resolvió en la web.** Editores no la nombra; el README de la extensión, tampoco.
- **Qué hay que quitar.**
  - `packages/vscode/package.json`: la orden (línea 151) y su atajo (línea 186).
  - `packages/vscode/src/comment.ts` y `src/commands/comment.ts`, y su registro en
    `src/commands/index.ts`, `src/commands/deps.ts`, `src/extension.ts`, `src/ports.ts` y
    `src/vscode-shape.ts` (lo que solo exista para ella).
  - Sus tests: `test/comment.test.ts`, `test/commands/comment.test.ts` y lo que la nombra en
    `test/commands/commands.test.ts`, `test/commands/_deps.ts`, `test/extension.test.ts`,
    `test/manifest.test.ts`, `test/vscode-shape.test.ts` y `test/acceptance/criteria.test.ts`.
  - Comprobar que `language-configuration.json` sigue dando a `Ctrl+/` el comentario de VS Code.
- **Resuelto el 2026-12-01.** La orden, su atajo `Ctrl+/` y su código ya no están en la extensión, ni la petición `fudic/commentSyntax` que solo existía para ella en el language server. `Ctrl+/` vuelve a ser el comentario de VS Code. Falta probarlo en VS Code con la extensión reinstalada.

## 35. Los diez tests end-to-end de `/ciclo` fallan

- **Qué pasó.** Al pasar a inglés `ciclo-demo` de `examples/basic` (2026-11-23), se ejecutó
  `tests/ciclo.spec.ts` tras `vite build` y el build sin Service Worker: fallan los diez, también
  con el código anterior al cambio (comprobado con `git stash`). Todos se paran en `open`
  (`tests/ciclo.spec.ts:36`): la ruta nunca escribe en el registro su `afterHydrate` ni su
  `onConnect`, y el registro sigue vacío a los 5 s. El test unitario de `ciclo-demo` (`mount`) sí
  pasa.
- **Qué debería hacer.** Averiguar por qué la ruta `/ciclo` no hidrata al cargar en la preview
  (su `effect` de nivel superior), o, si cambió a propósito, poner al día el test.
- **Resuelto el 2026-12-04.** Nueve de los diez ya pasaban: la ruta hidrata y escribe sus hooks.
  El décimo («to another page for good») contaba con que un listener de `unload` saca la página
  de la bfcache, y el Chrome de hoy la guarda igual (`pagehide` llega con `persisted: true`), así
  que `onDispose` no corre, y es lo correcto. El test saca ahora la página de la bfcache con una
  ventana que ella abrió y conserva. Los diez pasan, también repetidos tres veces.

## 36. `fudic spec` no ejecuta nada en `examples/basic`

- **Qué pasó.** En `examples/basic`, `fudic spec` responde «no project here has a "spec" script —
  nothing to run» (2026-11-23). El `package.json` del ejemplo no tiene el script `spec`
  (`fudic-workbench run --pass-with-no-specs`) que sí deja `fudic new`. Con
  `pnpm exec fudic-workbench run` los 29 criterios pasan.
- **Qué debería hacer.** Añadir el script `spec` al ejemplo, para que se pruebe como cualquier app.
- **Resuelto el 2026-12-04.** El ejemplo tiene el script `spec` de `fudic new` en lugar de
  `test:spec`, y el README de `@fudic/workbench` lo enseña así. `fudic spec` en `examples/basic`:
  29 criterios, 29 pasan.

## 37. `load` no ve la query string de una página `ssr`

- **Qué pasó.** Al hacer la página de diagnósticos de Referencia (2026-11-23), una página
  `load ssr` que lee `ctx.url.searchParams.get('code')`. Con `/docs/reference/diagnostics?code=FUD0010`,
  `ctx.url` llega como `http://localhost/docs/reference/diagnostics`, sin la query: en la preview
  y en `visit` de `@fudic/testing`. `server.ts` pasa a `renderPage` solo el `pathname`, y
  `withRequest` monta la URL con él (`packages/server/src/render.ts`). Un test lo fija a
  propósito (`packages/server/test/server.test.ts`, «rendered as it comes»), con el comentario
  «`load` reads the query from `ctx.request`»; pero `request` no está en el tipo del `ctx` de
  `load` (`PageContext`, `ServerContext` de `@fudic/http`), así que solo se llega con un cast.
  `visit` también quita la query antes de pintar (`pathnameOf` en `packages/testing/src/visit.ts`).
- **Dónde lo dice la web.** Los datos de la página (`/docs/routing/data#ctx`): «Además de
  `params`, trae `url` (con su query string)».
- **Qué debería hacer.** Que `ctx.url` de `load` lleve la query de la petición, o que `request`
  esté en el tipo de su `ctx`.
- **Resuelto el 2026-11-23**, con el visto bueno de Pedro: `withRequest` toma la query de la
  petición cuando el contexto se hizo solo con la ruta, y `visit` pasa la query a la página. Un
  test en cada paquete; los dos siguen al 100 %. Lo que dice la web pasa a ser verdad.

## 38. TSDoc que no dice lo que hace el código

- **Qué pasó.** Al escribir la Referencia (2026-11-23), contrastando cada export con su código:
  - `date` (`packages/core/src/pipes/date.ts:3-5`) cita `FUD0912` para el `timeZone` obligatorio;
    `FUD0912` es «`now()` outside a signal's initializer». Ningún diagnóstico lo comprueba: solo el
    tipo.
  - `packages/core/src/tracking.ts` aún explica `sig.peek()`, que ya no existe (`signal.ts:8`).
  - `emit` (`packages/dom/src/emit.ts:9`) habla de un «`@client` compilado»; hoy vale en cualquier
    `@code` que lo importe.
  - `Task.progress` dice «`null` when no call is in flight» (`task.ts:77-80`); ver el hallazgo 39.
  - `Control.dirty` (`packages/forms/src/types.ts:63`) dice «differs from the initial one»; compara
    con el valor de partida, que mueven `$set` y `reset(v)` (`control.ts:136-141`).
  - `Validator` (`types.ts:149-157`) dice que lo escribe el autor; desde SDD-60 las reglas se
    declaran en el `.fudapi` y se implementan con `check`.
  - `token()` (`packages/di/src/token.ts:4`) dice que la identidad es el objeto y nunca el nombre;
    lo publicado con `publish` se guarda por nombre (`seed.ts:24`, `resolve.ts:126-130`), y dos
    tokens con el mismo nombre chocan.
  - `CookieOptions.secure` dice «true unless it said otherwise»: es así con `createServer`, pero
    `fudic dev` y `fudic preview` sin HTTPS lo ponen a `false` (`packages/vite/src/plugin.ts:584-591`).
- **Cómo se resolvió en la web.** La Referencia dice lo que hace el código.
- **Qué debería hacer.** Poner al día cada TSDoc.
- **Resuelto el 2026-12-04.** Los ocho TSDoc dicen lo que hace el código: `date` sin `FUD0912`, `tracking` con `untrack` en vez de `peek()`, `emit` en cualquier `@code`, `Control.dirty` contra el valor de referencia que mueven `$set` y `reset(v)`, `Validator` generado desde el `.fudapi`, `token()` con lo que se publica guardado por nombre, y `CookieOptions.secure` con lo que hacen `fudic dev` y `fudic preview`. `Task.progress` ya era cierto desde el 39.

## 39. `Task.progress` no vuelve a `null` al terminar una llamada

- **Qué pasó.** En `packages/core/src/task.ts`, solo `cancel()` o una llamada sustituida ponen
  `progress` a `null`. Al terminar una llamada, se queda con su último valor salvo que la propia
  función mande `onProgress(null)`, como hace la llamada de `@fudic/http` (`client/send.ts`). Una
  función propia que no lo haga deja la barra llena.
- **Cómo se resolvió en la web.** La Referencia dice «o `null`» sin precisar cuándo.
- **Qué debería hacer.** Ponerlo a `null` al terminar cualquier llamada, como dice su TSDoc.
- **Resuelto el 2026-12-01.** Al terminar cualquier llamada, bien o con error, `progress()` vuelve a `null`, la mande o no la propia función.

## 40. El tipo `html` del `.fudapi` no se puede pintar como HTML

- **Qué pasó.** `html` sale en TypeScript como `TrustedHTML`, pero la marca de confianza es un
  símbolo y no viaja en el formato de los datos (`packages/dom/src/html.ts:16-20`): `@raw` lo
  escapa. `examples/basic/src/components/raw-demo.fud` lo enseña a propósito. No hay forma de pintar
  como HTML un contenido que llega del servidor, como un artículo de un CMS o un Markdown ya
  convertido.
- **Cómo se resolvió en la web.** `ref` y `@raw`, Trusted Types y Tipos decían que `@raw` pinta el
  HTML que llega del servidor, con el ejemplo de un CMS. Se corrigieron: la marca se pone en el
  `@code` y no viaja. La página de Diagnósticos parte el texto en trozos en vez de usar `@raw`.
- **Qué debería hacer.** Decidir si un campo `html` del contrato llega marcado, porque el servidor
  responde de él, o quitar el tipo y decir cómo se pinta HTML del servidor.
- **Decidido el 2026-12-01.** Un campo `html` del contrato llega marcado como de confianza y `@raw` lo pinta. Curar ese HTML es responsabilidad de quien lo sirve.
- **Resuelto el 2026-12-01.** Un campo `html` llega marcado a la vista y `@raw` lo pinta como HTML: en el render del servidor, en lo que lee el navegador o el Service Worker del endpoint de datos (`readFrames`) y en lo que devuelve una función. El cable sigue llevando texto. El handler puede devolverlo como texto (`Served<…>` en su tipo).

## 41. Tipos de `@fudic/forms` que se usan y no se exportan

- **Qué pasó.** `Progress`, el tipo de `$progress()`, y `Patch<S>`, el parámetro de `$patch`, no
  salen de `@fudic/forms` (`src/index.ts:34-57`): no se pueden nombrar. `ValidateOn`, `Validity` y
  `setMessages` solo salen de `./contract`, que es interno.
- **Qué debería hacer.** Exportar `Progress` y `Patch` desde la entrada pública.
- **Resuelto el 2026-12-01.** `Progress`, `Patch` y `PatchOf` salen de la entrada pública de `@fudic/forms`.

## 42. `ClientStep` y `ServerStep` se exportan y nadie los usa

- **Qué pasó.** `@fudic/http` exporta `ClientStep` y `ServerStep` (`types.ts:41-47`), sin el
  tercer argumento con los parámetros del `use`. Las mitades de un middleware son `ClientHalf` y
  `ServerHalf` de `./contract`, y el módulo generado exporta `<Name>Client` y `<Name>Server`.
- **Cómo se resolvió en la web.** La Referencia recomienda `<Name>Server` y `<Name>Client`.
- **Qué debería hacer.** Quitarlos, o que sean los tipos de las mitades.
- **Resuelto el 2026-12-01.** Ya no salen de `@fudic/http`; `ClientStep` queda como tipo interno de `error-pages`, y la Referencia ya no los cita.

## 43. Detalles del `.fudapi`

- **Qué pasó.** Comprobado con el validador (Referencia, 2026-11-23):
  - `validate-on` o `validity` sin valor dan `FUD1063` (`packages/api/src/form.ts:53,70`), cuyo
    `.md` solo habla de una declaración sin nombre.
  - Un sufijo de tamaño vale en cualquier número: `max-length 80kb` es válido y vale 81920.
- **Qué debería hacer.** Un código propio, o ampliar el `.md` de `FUD1063`. Aceptar `kb`, `mb` y
  `gb` solo donde se espera un tamaño.
- **Resuelto el 2026-12-01.** `validate-on` y `validity` sin valor dan `FUD1063` con los valores que admiten, y su `.md` lo cuenta. `kb`, `mb` y `gb` solo valen en una regla sobre ficheros; en otra, como `max-length 80kb`, dan el nuevo `FUD1489`.

## 44. `destroy` de `@fudic/di` no alcanza a los hijos

- **Qué pasó.** `destroy(container)` vacía sus instancias y lo marca muerto, pero no a sus hijos.
  `inject()` y `publishIn` no miran si está vivo; solo `injectFrom` lanza
  (`packages/di/src/container.ts:89`, `resolve.ts`).
- **Qué debería hacer.** Que `destroy` llegue a los hijos, y que todas las entradas lo comprueben.
- **Resuelto el 2026-12-01.** Cada contenedor guarda sus hijos y `destroy` los alcanza a todos. `injectFrom`, `inject`, `createChild`, `provideIn` y `publishIn` lanzan «container … is destroyed» sobre uno destruido.

## 45. `selfTest` se exige y nadie lo ejecuta

- **Qué pasó.** Al escribir el capítulo Términos propios (2026-11-23). Un término del proyecto tiene
  que exportar `selfTest` (`FUD0946`, `packages/spec/src/term-module.ts:100`), pero ni el workbench,
  ni `fudic spec`, ni el editor lo ejecutan: solo se busca el nombre. Su forma (`[{ args, expect:
  'pass' }]`) solo sale en el README de `@fudic/terms`, en `examples/basic` y en la guía del MCP;
  ningún código la define. SDD-32 y SDD-59 dejan ejecutarlo fuera de alcance.
- **Cómo se resolvió en la web.** Cómo funciona un término dice que se exige y que hoy solo se
  comprueba que exista. La página propia que se había propuesto no se escribió.
- **Qué debería hacer.** Ejecutarlo (`fudic spec`, o el workbench al guardar el término) o dejar de
  exigirlo.
- **Resuelto el 2026-12-01.** Se deja de exigir: un `selfTest` no se puede ejecutar sin una página, y
  lo que prueba un término son los criterios que lo usan. `FUD0946` queda retirado, `fudic g term` ya
  no lo escribe, y la web, los tutoriales, la guía del MCP y el README de `@fudic/terms` dejan de
  nombrarlo. Los SDD 32, 52, 53 y 59 lo siguen citando (como en el 24).

## 46. Detalles de los términos y del workbench

- **Qué pasó.** Al escribir el capítulo Términos propios (2026-11-23):
  - Guardar `fudic/bench.js` no vuelve a ejecutar nada (`packages/workbench/src/rerun.ts:31-38`):
    se lee en la siguiente recarga. Guardar un término sí, pero ejecuta todos los criterios abiertos,
    no solo los que lo usan.
  - Un `given` o un `when` que devuelve `pass: false` no hace fallar el criterio
    (`packages/workbench/src/engine.ts:466`): para pararlo, el término tiene que lanzar.
  - El comentario de `examples/basic/fudic/terms/given/route.js` dice que el workbench nunca
    navega; desde los criterios de página y de flujo, sí.
  - El README de `@fudic/terms` dice que el `ctx` «tiene cuatro cosas» y lista más.
- **Cómo se resolvió en la web.** Cómo funciona un término y Ampliar el `ctx` dicen lo que hace el
  código.
- **Qué debería hacer.** Volver a ejecutar al guardar `bench.js`; decidir si un `when` con
  `pass: false` debe parar el criterio; poner al día el comentario y el README.
- **Resuelto el 2026-12-01.** Guardar `fudic/bench.js` vuelve a ejecutar los criterios abiertos. Un
  `given` o un `when` que devuelve `pass: false` hace fallar el criterio en ese paso, sin ejecutar el
  resto; `fudic spec` y la tarjeta del workbench enseñan su evidencia. El comentario de `route.js` y
  el README de `@fudic/terms` dicen lo que hace el código. Guardar un término sigue ejecutando todos
  los criterios abiertos, como decide SDD-32.

## 47. Detalles del MCP, de una conversación real

- **Qué pasó.** Para la página «Una conversación de principio a fin» de la sección MCP
  (2026-11-23), un Claude Code nuevo construyó un botón con el MCP en un proyecto de prueba,
  instalado desde el Verdaccio local. La pieza llegó a `done`, pero:
  - **El diff de una aprobación caducada sale vacío** si los ficheros aprobados nunca se
    commitearon. `diffSince` (`packages/mcp/src/status.ts:86-89`) hace `git diff` contra el
    commit de la aprobación, y en ese commit los ficheros no existían. `next` pide igualmente
    «Show the user the diff in "expired"», y el agente tuvo que componer el diff él.
  - **`fudic_spec_run` en verde responde un `next` que habla de criterios.** Con `pass 9/9` y dos
    tests unitarios en rojo, `next` decía «Make the view of … pass these criteria. Do not change
    the .fudspec.» (`packages/mcp/src/runs.ts:270`). La pieza seguía en `view` por los tests, no
    por los criterios.
  - **Una ejecución parcial pasa por el estado de la pieza.** Tras ejecutar un solo criterio,
    `fudic_status` dice `spec: "fail 0/1"` para una pieza que tiene nueve.
  - **El agente no acordó los tokens con la persona**, aunque la guía (`workflow`) lo pide antes
    del primer componente: llamó a `fudic_symbols { kind: "tokens" }`, vio que la guía de estilos
    ya los tenía y los dio por buenos. `next` no lo recordó: su primer `fudic_status` apuntaba a
    los criterios de la ruta `/`, no a los tokens.
- **Cómo se resolvió en la web.** La página cuenta la conversación tal como fue, y «Cuando el
  modelo se desvía» usa el último punto como ejemplo.
- **Qué debería hacer.** Comparar con lo aprobado aunque no esté en git (o decir en `expired` que
  no hay diff y por qué); que el `next` de `fudic_spec_run` nombre lo que falta de verdad; decidir
  si una ejecución parcial cuenta para el estado; y que `next` pida acordar los tokens antes del
  primer componente si nadie los ha aprobado.
- **Vuelto a comprobar (tutorial `mcp`), el 2026-11-26.** Con Claude Code (Sonnet) y un proyecto
  recién creado: tampoco acordó los tokens; la insignia que pidió la persona salió con los de la
  guía (`--my-app-success`, `--my-app-raised`) sin preguntar. Y otra vez, con `pass 2/2` en los
  criterios y los tests en rojo, `next` decía «Make the view of … pass these criteria».
- **Vuelto a comprobar (pruebas de `apptest`), el 2026-12-03.** Las pruebas del 2026-11-05 dieron
  lo mismo: ni `fudic_status` ni `fudic_generate` nombran los tokens. Y con `pass 17/17`, el `next`
  de `fudic_test` decía que todo debía fallar. Hoy `next` se calcula tras guardar la ejecución, pero
  la pieza sigue en `red` mientras los criterios no se vuelvan a ejecutar (118).
- **Resuelto en parte el 2026-12-03 (con el 118).** Antes del primer componente aprobado, el `next` pide acordar los tokens con la persona; el `next` de `fudic_spec_run` nombra lo que no pasa de verdad (los tests, si son ellos). Queda el diff vacío de lo no commiteado y si una ejecución parcial cuenta para el estado.
- **Resuelto el 2026-12-03.** Al aprobar, el MCP guarda una copia del `.fudspec` y del fixture en `.fudic/approved/`; el diff de una aprobación caducada se hace contra esa copia (`git diff --no-index`), estén o no los ficheros en git. Sin copia ni nada que git sepa, `diff` es `null` y el `next` pide enseñar los ficheros como están ahora. Una ejecución de una parte de los criterios (`criteria` o `failing`) ya no se apunta en el historial: el estado de la pieza es el de su última ejecución entera, y si la parte pasa, el `next` pide ejecutarla entera.

## 48. El aspecto aprobado no caduca al cambiar la guía de estilos

- **Qué pasó.** Al escribir «Aprobar, caducar y reabrir» de la sección MCP (2026-11-23), se
  calcularon con `lookFiles` (`packages/mcp/src/look-hash.ts:46-51`) los ficheros del aspecto de
  `<tienda-button>`, en el proyecto de la conversación grabada. Salen el `.fud`, el `.fudapi`, el
  fixture y `src/guide/base.css`, la única hoja de `globalStyles`. No salen `src/guide/tokens.css`
  ni `src/guide/button.css`, la pieza de la guía que el botón adopta. Cambiar un color de los
  tokens o la regla de `button` cambia cómo se ve el botón, y su aspecto aprobado sigue valiendo.
  - De paso: salen también `src/components/tienda-button/@fudic/terms` y `…/@fudic/testing`. Son
    los imports de paquete del fixture resueltos como rutas relativas; no existen y el hash los
    salta.
- **Cómo se resolvió en la web.** La página dice qué entra en el hash (la vista, lo que enlaza e
  importa, las hojas globales) sin prometer nada de los tokens.
- **Qué debería hacer.** Meter en el hash las piezas de la guía que el componente adopta
  (`shadowrootadoptedstylesheets`) y la hoja de tokens, y no resolver como ruta un import de
  paquete.
- **Resuelto el 2026-12-03.** El hash del aspecto lleva también los `tokens.css` de la guía y cada pieza que el componente adopta en `shadowrootadoptedstylesheets`, tal como le llegan por su cadena (una pieza extraída gana a la de la guía base). Cambiar un token o la regla de `button` hace caducar el aspecto aprobado; una pieza que no adopta, no. Solo entran ficheros que existen: los imports de paquete del fixture ya no salen como rutas.

## 49. `fudic-mcp` solo encuentra el proyecto por la carpeta en la que arranca

- **Qué pasó.** Al escribir «Desde un agente» de la sección MCP (2026-11-24). `fudic-mcp` toma
  como proyecto su carpeta de trabajo (`main.ts`, `deps.cwd`) y no tiene una opción para darle
  otra. Codex, Gemini CLI y Antigravity documentan una clave `cwd`, pero en un fichero que se
  commitea obliga a escribir una ruta absoluta de una máquina. Cursor y Windsurf no documentan en
  qué carpeta arrancan un servidor. Claude Code tampoco: lo que garantiza es la variable
  `CLAUDE_PROJECT_DIR`, con la raíz del proyecto, en el entorno del servidor.
- **Cómo se resolvió en la web.** La página pone `cwd` donde existe, con la ruta del proyecto, y
  pide comprobar con `fudic_status` que `project.name` es el del proyecto.
- **Qué debería hacer.** Aceptar la carpeta del proyecto como argumento y, sin él, leer
  `CLAUDE_PROJECT_DIR` antes que la carpeta de trabajo. Y si en la carpeta no hay un proyecto, que
  `fudic_status` lo diga con la ruta que ha mirado.
- **Resuelto el 2026-12-03.** `fudic-mcp --cwd <carpeta>` toma el proyecto de ahí; sin él, `CLAUDE_PROJECT_DIR` antes que la carpeta en la que arrancó. En una carpeta sin proyecto, `fudic_status` responde `folder` con la ruta que ha mirado, y su `next` dice que se arranque con `--cwd` si el proyecto está en otra.

## 50. Un tema elegido por la persona parpadea al cargar cada página

- **Qué pasó.** Al poner el botón de tema de la web (`ui-theme`, 2026-11-24). El botón guarda la
  elección en `localStorage` y pone `color-scheme` en `<html>` desde su `onConnect`. Con el sistema
  en claro y el oscuro elegido, cada página puede pintarse un instante en claro antes de cambiar:
  el componente se hidrata después del primer pintado. Pedro lo ve prácticamente imperceptible.
- **Por qué no se puede evitar hoy.** Lo habitual es un script en línea en el `<head>` que lea la
  elección antes de pintar. La CSP de `page.headers` solo admite scripts con el nonce que escribe
  Fudic (`script-src 'nonce-{nonce}' 'strict-dynamic'`), y un `.fud` no tiene forma de declarar un
  script en línea que Fudic firme con ese nonce.
- **Cómo se resolvió en la web.** Se deja así.
- **Qué podría hacer.** Una forma de declarar en un layout un script en línea pequeño, que Fudic
  emita con el nonce (o con su hash en la CSP de una página estática), para lo que tiene que pasar
  antes del primer pintado. O un soporte de tema de serie: que Fudic lea una cookie en el servidor
  y escriba `color-scheme` en el HTML.
- **Resuelto el 2026-11-30.** Un `<script>` con código en línea vale en una ruta, una página o un
  layout, en el `<head>` o en el cuerpo, fuera de los bloques: sale tal cual, con el nonce de la
  respuesta, y se ejecuta antes del primer pintado. La CSP no cambia. En un componente, un snippet
  o dentro de un `@if`/`@foreach` sigue siendo `FUD0161`, con un mensaje que dice dónde sí vale.
  Queda para cuando haya despliegue estático sin servidor Fudic poner su hash en la CSP en vez del
  nonce.


## 51. Una `@@` en el valor de una propiedad cuenta como concatenación

- **Qué pasó.** En la página de inicio (`web/apps/site/src/routes/index.fud`, 2026-11-24),
  `<ui-command .command="npx @@fudic/cli new mi-app">` no compila: `FUD0091` «property binding
  value must not concatenate parts». El valor es un texto fijo; la `@@` solo escapa la arroba,
  pero el compilador la cuenta como una parte más.
- **Cómo se resolvió.** `.command=@("npx @fudic/cli new mi-app")`.
- **Qué debería hacer.** Tratar `@@` en un valor de propiedad como texto, igual que en el contenido
  y en un atributo: un valor con solo texto y escapes es un único valor.
- **Resuelto el 2026-11-28.** Un valor de propiedad con solo texto y `@@` se junta en un único
  texto; solo una expresión lo convierte en concatenación.

## 52. El build revienta con `window is not defined` si se lanza vite por su ruta

- **Qué pasó.** En `web/apps/site` (2026-11-24), `node node_modules/vite/bin/vite.js build` termina
  siempre en el prerender (`generateBundle` del plugin de Fudic) con `RolldownError: window is not
  defined`, sin decir qué fichero ni qué ruta. El mismo árbol compila con `npx vite build`.
- **Cómo se resolvió.** Compilar con `npx vite build` (o `fudic build`); `node …/vite.js` solo para
  `preview`, que es donde hace falta para no dejar huérfanos.
- **Qué debería hacer.** Dar igual cómo se lance vite; y si el prerender falla, nombrar la ruta y
  el módulo que tocó `window`.
- **Resuelto el 2026-12-02.** Eran dos fallos. El prerender ejecutaba los chunks del servidor desde una carpeta temporal del sistema, y desde ahí un `require.resolve` de `src/server` (el de `@fudic/diagnostics` de la web) no encontraba los paquetes del proyecto; con `npx` sí, por el entorno de npm. Ahora se ejecutan dentro de `.fudic/` del proyecto, como la preview, y la carpeta se borra al acabar. Y el ayudante de precarga que Vite pone en cada `import()` tocaba `window` y tapaba ese error: el build del servidor lo quita, y el build dice el error de verdad (`Cannot find module …`). Comprobado: `web/apps/site` construye con `node node_modules/vite/bin/vite.js build`.

## 53. En el build, los componentes de la página de error no se activan nunca

- **Qué pasó.** Pedro elige con `ui-theme` el tema contrario al del sistema y va a `/pepe`
  (2026-11-24): la página de error de `@web/ui` sale en el tema del sistema. Con `fudic preview`
  el HTML del `404` lleva `<script type="module" nonce="…" src="">`: sin runtime, ningún
  componente se hidrata, `ui-theme` no lee `localStorage` y se queda con el `aria-pressed="false"`
  del servidor. Tampoco el menú (`ui-nav`). Con `fudic dev` sí funciona: el script es
  `/fudic-main.js` y `/pepe` sale en oscuro.
- **Por qué.** `_error.fud` solo se compila en la pasada del servidor (edge); no es entrada del
  bundle del cliente (`packages/vite/src/plugin.ts`, «`_error.fud` is no input of this bundle»),
  así que no tiene coordinador y `fudic:runtime` se resuelve a una cadena vacía. No depende de que
  venga de una librería: lo mismo vale para el `_error.fud` de una app.
- **Cómo se resolvió en la web.** No se puede desde la web.
- **Qué debería hacer.** Que el build dé a cada `_error.fud` su entrada de cliente, como a una
  ruta, para que sus componentes se activen igual que en desarrollo; y que una entrada vacía sea
  un diagnóstico del build y no un `src=""` en producción.
- **Resuelto el 2026-12-02.** El build trata `_error.fud` como una página más para el cliente: tiene su coordinador y los chunks de sus componentes, aunque ninguna ruta los use. El `404` de `fudic preview` lleva `src="/fudic-main-….js"` y los componentes se hidratan. Comprobado con un `_error.fud` que pinta un componente que se hidrata. Un `src=""` ya no puede salir: toda página que se pinta y se hidrata tiene coordinador.

## 54. `renderSnippet` avisa FUD1440 en cada `<a>` de un snippet

- **Qué pasó.** Al probar el snippet `pager` de `@web/ui` (2026-11-25), `pnpm test` de
  `libs/ui` avisa `FUD1440: <a> is styled by the guide's "a", which this component does not
  adopt` en cada enlace de `site.fud`: los de `header`, `docsNav` y `pager`. El build de las
  apps, que usan esos mismos snippets en sus páginas, no avisa nada.
- **Por qué.** Un snippet se pinta en el light DOM de quien lo usa y no adopta hojas: no tiene
  `shadowrootadoptedstylesheets` que completar. `renderSnippet` lo compila como si fuera un
  componente con su shadow root, y la comprobación de FUD1440 se aplica.
- **Cómo se resolvió en la web.** No se puede desde la web; el aviso no rompe los tests.
- **Qué debería hacer.** Que FUD1440 no se aplique al markup de un `@snippet`, ni al probarlo
  solo ni dentro de una página.
- **Y otra vez** en el tutorial `snippets` (2026-11-25), ya en el proyecto de un usuario: el test de
  un `row(label, value)` que pinta `<dt>` y `<dd>` avisa `FUD1440: <dt> is styled by the guide's
  "dl"` (y lo mismo con `<dd>`) en `pnpm test`. `fudic dev`, el build y el editor no avisan.
- **Vuelto a comprobar** (2026-11-26) con las imágenes de la portada de tutoriales: el test de
  `categoryArt` en `apps/tutorials/src/snippets/home.fud` avisa `FUD1440: <svg> is styled by the
  guide's "svg", which this component does not adopt` en cada uno de sus 16 `<svg>` en línea.
- **Resuelto el 2026-11-30.** `FUD1440` no mira el markup que trae un `@render`, igual que el editor,
  que no expande los snippets: `renderSnippet` ya no avisa en sus `<a>`, `<dt>`, `<dd>` ni `<svg>`.

## 55. ~~Los ejemplos de código no se colorean~~ (descartado)

- **Qué pasó.** Lo vio Pedro (2026-11-25): la portada colorea su ejemplo con `<span class="at">`
  y `<span class="str">` escritos a mano, y el resto de la web enseña el código sin color. Son
  460 `<pre><code>` en 117 páginas, y ninguno dice de qué lenguaje es.
- **Lo que ya hay.** La extensión colorea con gramáticas TextMate
  (`packages/vscode/syntaxes/fudic.tmLanguage.json`, `text.html.fudic`, que se apoya en
  `source.ts`, `source.js` y `source.css`; y las de `.fudspec`, `.fudapi` y `.fudheaders`).
  Shiki usa el mismo motor que VS Code (vscode-textmate): con esas gramáticas y un tema de VS Code,
  los colores salen como en el editor, y en el cliente solo llegan `<span>` y CSS, sin JavaScript.
- **Lo que costaría.**
  - Marcar el lenguaje de los 460 bloques (`fud`, `ts`, `sh`, `json`, `fudspec`…). Es lo más
    largo: un script con heurística y una revisión a mano.
  - Deshacer el escape del `.fud` (`&lt;`, `@@`, `&#123;`) antes de colorear y volver a escapar
    los `<span>` después, para que el compilador no lea sus `@` ni sus llaves.
  - Colorear en el build, no por petición: las páginas se pintan en edge (`.fudic/edge/`) y Shiki
    ahí sería caro. Un plugin de Vite con `enforce: 'pre'` antes del de Fudic.
  - Tema claro y oscuro con las variables CSS que genera Shiki.
- **Límites.** Shiki solo aplica la capa TextMate; el coloreado semántico del language server
  (`packages/language-server/src/services/semantic-tokens.ts`) no llega, y algún matiz saldrá
  distinto que en el editor. El HTML de cada bloque crece de 3 a 5 veces: medir con Lighthouse.
  Shiki sería una dependencia nueva, con versión exacta.
- **Cómo se resolvió en la web.** De momento, nada: Pedro lo deja para después de todos los
  hallazgos, y puede que se descarte. Si se hace, primero en una sola página (por ejemplo
  `docs/testing`) para comparar colores, peso y Lighthouse.
- **Qué debería hacer.** Que Fudic coloree los bloques de código al compilar con sus propias
  gramáticas (por ejemplo, un `<pre><code data-lang="fud">` que el plugin de Vite resuelva), para
  que una web hecha con Fudic no tenga que montar el coloreado por su cuenta.
- **Descartado el 2026-12-02.** En el framework, no: colorear el código solo lo necesitan la web y los tutoriales de este repo, y meterlo en `@fudic/vite` daría a todas las apps una dependencia (Shiki) y un `data-lang` que nadie más ha pedido. Si se hace, será una pieza de `web/` (un plugin en su `vite.config.ts` o un script antes del build) con las gramáticas de `packages/vscode/syntaxes/`, y con lo que cuenta «Lo que costaría».

## 56. El typecheck asigna mal los argumentos con nombre de un snippet si se salta uno

- **Qué pasó.** En la portada de Tutoriales (2026-11-25), un snippet
  `category(title: string, summary: string, count: number, href: string = "", beginner: boolean = false, …)`
  llamado como `@render category("Eventos", "…", 4, beginner: true)` hace fallar el build con
  `TS2345: Argument of type 'boolean' is not assignable to parameter of type 'string'`. Con todos
  los argumentos por nombre (`title: …, summary: …, count: 11, beginner: true`) pasa lo mismo:
  `beginner` acaba en el parámetro `href`, el primero que se ha saltado.
- **Por qué no se veía.** `pager(next: …, nextTitle: …)`, que se salta `prev` y `prevTitle` en
  cada primera página de la Documentación, tiene todos sus parámetros `string`: el typecheck los
  asigna mal sin quejarse, y el HTML sí sale bien (el enlace «Siguiente» está a la derecha). El
  fallo está solo en el código que se genera para el typecheck.
- **Cómo se resolvió en la web.** La tarjeta recibe los niveles como booleanos posicionales y el
  `href` al final: `category("Eventos", "…", 4, true, true, false)`. Antes se probó con un texto
  (`"beginner intermediate"`) y `levels.includes(…)`, que la vista no admite (`FUD1140`).
- **Qué debería hacer.** Que el typecheck asigne cada argumento con nombre a su parámetro, como
  hace el render, y que los saltados tomen su valor por defecto.
- **Resuelto el 2026-12-01.** El fichero que declara el snippet proyecta una variante por cada número de argumentos posicionales, con el resto en un objeto, y una llamada con nombres va a la suya: `category("Eventos", "…", 4, beginner: true)` compila, y un valor del tipo equivocado sale sobre su nombre. También a través de un `<link rel="snippet">`.

## 57. `<` sobre un `const` numérico da FUD1152 si su tipo es un literal

- **Qué pasó.** Escribiendo el tutorial `if-and-foreach`, con `const stock = 0;` en el `@code` de
  una página, `@if (stock === 0) { … } else if (stock < 5) { … }` termina en `fudic dev` con
  `error FUD1152: \`<\` does not port for this type: convert the value in \`load()\``. TypeScript da
  a `stock` el tipo literal `0`, y la comprobación de la vista no lo reconoce como número. Con
  `const stock = 3;` sale antes `TS2367` (`=== 0` entre los tipos `3` y `0`), que es lo normal de
  TypeScript.
- **Cómo se resolvió en el tutorial.** Con el tipo explícito: `const stock: number = 3;`. El
  tutorial explica el `TS2367`, no el `FUD1152`.
- **Qué debería hacer.** Que un tipo literal numérico (o de texto) cuente como su tipo base para
  los operadores de la vista, y que el mensaje no mande a `load()` un valor que ya es un número.
- **Resuelto el 2026-12-01.** No era el literal: tras `stock === 0`, TypeScript estrecha `stock` a `never` en el `else`, y el pase tipado lo tomaba por un tipo que no porta. Un `never` ya no se juzga como operando; `const stock = 0` con `@if (stock === 0) … else if (stock < 5)` compila.

## 58. Una prop obligatoria que falta da un error con el tipo interno `$Missing`

- **Qué pasó.** Escribiendo el tutorial `props`, un `<myapp-alert></myapp-alert>` sin su prop
  obligatoria `text` da en `fudic dev` y en el editor un `TS2345` de dos líneas: «Argument of type
  '{}' is not assignable to parameter of type '$Missing<{ text: string; tone?: "info" | "danger";
  }, never>'», y «Property 'text' is missing in type '{}' but required in type '$Missing<…>'». El
  usuario no escribió ninguna llamada ni conoce `$Missing`. La bombilla sí acierta: «Add the
  required props of <myapp-alert>» escribe `.text=""`.
- **Cómo se resolvió en el tutorial.** Se enseña el error tal cual y se dice que la línea que
  importa es la segunda.
- **Qué debería hacer.** Un diagnóstico propio, como el resto de la vista: «<myapp-alert> needs
  the prop `text`», con el span en el tag.
- **Lo mismo con un slot**, en el tutorial `slots`: `<h2 slot="titel">` da «Argument of type
  '"titel"' is not assignable to parameter of type '$Slots'». La bombilla acierta otra vez
  («Change to slot="title"», «Change to slot="footer"»).
- **Y con un signal sin paréntesis**, en el tutorial `signals`: `<output>@count</output>` da
  «Argument of type 'Signal<number>' is not assignable to parameter of type '$Scalar'», sin
  acción en la bombilla.
- **Resuelto el 2026-12-01.** Tres diagnósticos propios, en el build y en el editor, y TypeScript callado debajo: `FUD1154` «<myapp-alert> needs the prop `text`» sobre el tag, `FUD1155` «no slot "titel" in the component it goes into: its slots are "title", "footer"» sobre el nombre, y `FUD1156` «`count` is a signal: write `count()` to read its value», con la bombilla «Call count()». Las bombillas de props y slots siguen.

## 59. Un encabezado dentro de un componente no avisa, y la bombilla lo afianza

- **Qué pasó.** Escribiendo el tutorial `slots`, un `<h2>` dentro del `<template shadowrootmode>`
  de un componente solo da `FUD1440` (que el componente no adopta la hoja `h2` de la guía), y la
  bombilla ofrece «Adopt the guide's sheet for <h2>». La regla de Fudic es la contraria: los
  encabezados van en la página, en light DOM, y el componente les deja un slot. Escrito dentro, un
  encabezado tiene el mismo nivel vaya donde vaya el componente, y rompe el orden `h1`–`h2`–`h3`
  de la página que lo ponga a otra profundidad.
- **Cómo se resolvió en el tutorial.** No se apoya en un aviso: enseña el código fuente y dónde
  queda el `<h2>`.
- **Qué debería hacer.** Un aviso propio para `h1`–`h6` dentro del shadow DOM de un componente,
  con la acción de pasarlo a un slot, y que `FUD1440` no proponga adoptar la hoja de un
  encabezado.
- **Resuelto el 2026-11-30.** `FUD1445` avisa de cada `h1`–`h6` del shadow DOM de un componente, en el
  build, en `fudic dev` y en el editor, con la bombilla que lo cambia por `<slot name="heading">`.
  `FUD1440` y el autocompletado ya no proponen la hoja de un encabezado.
- **Corregido el 2026-12-04.** El motivo que daban `FUD1445`, su `.md`, este hallazgo y la web (los
  buscadores y los lectores de pantalla no ven el encabezado) no era el de Pedro ni es cierto: el
  árbol de accesibilidad es el aplanado. El motivo es la jerarquía de encabezados de la página.
- **Vuelto a comprobar** el 2026-12-04: un encabezado en un `@snippet` del propio componente no
  avisaba, y la guía del MCP lo enseñaba así (`components.md`), junto con otros tres componentes con
  un `<h2>` dentro (`fudspec.md`, `html-css.md`, `overview.md`). Ahora `FUD1445` también sale sobre
  la declaración del snippet, una vez aunque se pinte varias, en el build y en el editor; y la guía
  pasa el título por un slot o lo escribe como texto.

## 60. Una propiedad del DOM en una página estática no se asigna nunca, y no avisa

- **Qué pasó.** Escribiendo el tutorial `attributes-and-classes`, una página sin estado con
  `<input type="checkbox" .indeterminate=@partial>` (`const partial = true;`) compila limpio, el
  HTML sale `<input type="checkbox">` y no llega ningún script: la casilla no se ve nunca a
  medias. La documentación dice que una propiedad se asigna al hidratar, pero aquí no hay nada
  que hidratar.
- **Cómo se resolvió en el tutorial.** Una nota explica que la propiedad solo existe en el
  navegador y que en una página así no se asigna; no se ofrece como paso.
- **Qué debería hacer.** O bien un aviso cuando una propiedad de un nativo nunca se va a asignar
  (página o componente de nivel 1, valor constante), o bien que esa sola propiedad haga
  hidratable la página, con un script mínimo que la asigne.
- **Decidido el 2026-11-28.** La segunda: si quien escribe la página enlaza una propiedad, es que
  la quiere asignada, así que la página se hidrata con lo justo para asignarla.
- **Resuelto el 2026-11-28.** Un `.prop` en un elemento nativo hace hidratable su página o su componente,
  al cargar, y el cliente asigna la propiedad al hidratar y en cada actualización (antes no la
  asignaba nunca, ni en un componente hidratado).

## 61. El spread de un objeto en una página llega vacío al componente, sin diagnóstico

- **Qué pasó.** Escribiendo el tutorial `spread-and-rest`, en `src/routes/index.fud` con
  `const keyboard: Product = { name: "Keyboard", price: 49, sku: "K-01" };` (tipo en
  `index.fudapi`), `<myapp-product ...keyboard></myapp-product>` compila limpio y el servidor pinta
  `<strong></strong> · $0`: ni `name` ni `price` llegan. Sin el tipo del `.fudapi` pasa lo mismo, y
  tampoco sale `FUD1143`. En la misma página, `@keyboard.name` pinta `Keyboard` y
  `<myapp-product .name=@keyboard.name .price=@keyboard.price>` pinta bien. Dentro de un componente
  (`<myapp-shop>` con su `.fudapi`), el mismo spread sí funciona.
- **Cómo se resolvió en el tutorial.** Por decisión de Pedro, el spread se enseña dentro de un
  componente, donde funciona.
- **Qué debería hacer.** Que el spread en una ruta pase las props igual que en un componente, y
  que un objeto literal sin tipo del contrato en el `@code` de una ruta dé `FUD1143`, como dice
  el plan de los tutoriales.
- **Resuelto el 2026-11-28.** El spread de una ruta pasa las props que declara el hijo, como en un
  componente. La segunda parte no se toca: un literal que solo tiene datos es válido por diseño, y
  `FUD1143` es para los que no lo son.

## 62. Un `.fudapi` nuevo no se ve hasta reiniciar `fudic dev`

- **Qué pasó.** En el mismo tutorial, con `fudic dev` en marcha, crear `index.fudapi` (o
  `myapp-shop.fudapi`) y escribir después el `import type { … } from "fudic:routes/index"` da
  `TS2307: Cannot find module 'fudic:routes/index'`. Guardar otra vez no lo arregla; parar y
  arrancar `fudic dev` sí.
- **Cómo se resolvió en el tutorial.** Se pide arrancar `fudic dev` después de crear el `.fudapi`,
  sin explicar por qué.
- **Qué debería hacer.** Que el watcher detecte un `.fudapi` nuevo y regenere sus tipos, como hace
  al cambiar uno que ya existe.
- **Resuelto el 2026-12-02.** Con `fudic dev` en marcha, crear `index.fudapi`, su handler con `import { load } from "fudic:routes/index"` y enlazarlo desde la página da cero errores y la página con sus datos, sin reiniciar. Y si el `.fudapi` se escribe en dos veces (vacío primero), el typecheck vuelve a mirarlo al completarse (lo del 67).
- **Vuelto a comprobar (tutorial `spread-and-rest`, 2026-12-09).** Sigue pasando con el `.fudapi`
  de un componente. Con `fudic dev` en marcha, `fudic g component shop --in src/routes/index.fud`,
  escribir `myapp-shop.fudapi` y después `myapp-shop.fud` con su `<link rel="server">` y
  `import type { Product } from "fudic:components/myapp-shop/myapp-shop"`: `TS2307: Cannot find
  module 'fudic:components/myapp-shop/myapp-shop'` y `FUD1153` sobre `products`, y la página
  responde 500 con el mismo `TS2307`. `.fudic/api/components/myapp-shop/myapp-shop.d.ts` sí está
  escrito. Volver a guardar el `.fud` no lo arregla; reiniciar `fudic dev` sí. Reproducido otra vez
  con un componente mínimo (`myapp-cart`, un `type Item` y un `<p>@item.id</p>`). El tutorial
  sigue pidiendo parar `fudic dev` en ese paso, ahora diciendo por qué.
- **Resuelto otra vez el 2026-12-09.** Los tipos que `fudic dev` escribe en `.fudic/api/` para un
  `.fudapi` nuevo no llegaban a la comprobación: el watcher los avisaba, pero la comprobación solo
  atiende a lo que ya leyó, y esos no los había leído nunca. Ahora todo lo de `.fudic/api/` cuenta.
  Comprobado en `fudic dev` con un componente nuevo y su `.fudapi`: un tipo mal usado da su
  `TS2322`, no `TS2307`, sin reiniciar. El tutorial `spread-and-rest` ya no tiene que parar
  `fudic dev`.

## 63. Componentes generados con `fudic dev` en marcha dan errores falsos hasta reiniciarlo

- **Qué pasó.** Escribiendo el tutorial `spread-and-rest`, con `fudic dev` en marcha:
  `fudic g component product`, `fudic g component shop --in src/routes/index.fud`, escribir los dos
  (el `shop` usa `<myapp-product>` y tiene su `.fudapi`) y poner `<myapp-shop>` en la página. La
  terminal da ocho errores, casi todos falsos: `FUD0949 no component <myapp-product> in the
  workspace` y `FUD0953 no myapp-product.fixture.ts beside the spec` en los `.fudspec` de los dos
  componentes (los fixtures existen), `FUD0191` en `myapp-shop.fud` y en la página (los dos tienen
  su `<link rel="component">`), y el `TS2307` y el `FUD1153` del `.fudapi` nuevo (nº 62). Al parar
  y arrancar `fudic dev`, cero errores y la página bien. En un primer intento, los mismos
  `FUD0949`, `FUD0953` y `FUD0191` desaparecieron al volver a guardar el componente, sin reiniciar.
- **Cómo se resolvió en el tutorial.** El tutorial pide arrancar `fudic dev` después de crear los
  componentes y el `.fudapi` del paso del spread, sin explicar por qué.
- **Qué debería hacer.** Que el watcher añada al índice del workspace los componentes, fixtures y
  `.fudspec` nuevos en cuanto aparecen, como hace con los que ya conocía.
- **De paso.** `<strong>@name</strong> · $@price` deja `price` sin leer (la `@` detrás de un
  carácter se toma como texto, como en un email), y solo el editor lo insinúa, con
  `TS6133 'price' is declared but its value is never read`. `fudic dev` no dice nada.
- **Resuelto el 2026-12-02.** El typecheck de `fudic dev` vuelve a mirar cualquier `.fud`, `.fudapi` o `.fudspec` que cambia, aunque el programa aún no lo hubiera leído: un componente que nace con la plantilla de `fudic g component` (o vacío) y se reescribe después entra en el índice con lo que dice ahora, y desaparecen los `FUD0191`, `FUD0949` y `FUD0953` falsos. Comprobado con los componentes de `spread-and-rest` creados con el servidor en marcha.

## 64. Leer un `ref` en la plantilla da un error que manda al `.fudapi`

- **Qué pasó.** Escribiendo el tutorial `ref`, un componente con `let dialog: HTMLDialogElement |
  null = null;` y `<dialog ref="@dialog">` que además escribe `<p>@dialog</p>` da dos errores:
  `FUD1153: this type does not port: declare it in the .fudapi` sobre la declaración de
  `dialog`, y un `TS2345` con el tipo interno `$Scalar`. Ninguno dice lo que pasa: un elemento
  solo existe en el navegador, y el servidor que pinta la plantilla no lo tiene. Declarar
  `HTMLDialogElement` en un `.fudapi` no tiene sentido.
- **Cómo se resolvió en el tutorial.** No se enseña el error; una frase explica que una referencia
  solo se usa en manejadores y efectos. El paso del error usa el `ref` dentro de un bucle, cuyo
  `FUD0192` sí es claro.
- **Qué debería hacer.** Un diagnóstico propio cuando la plantilla lee una variable que es
  destino de un `ref`: «`dialog` is an element, set by `ref` in the browser: read it in a handler
  or an effect».
- **Resuelto el 2026-12-01.** `<p>@dialog</p>` da `FUD1157` «`dialog` is an element, set by `ref` in the browser: read it in a handler or an effect» sobre la lectura, sin el `TS2345` de `$Scalar`, y la declaración ya no da `FUD1153`.

## 65. `FUD1440` pide para un `<li>` la hoja de la otra lista

- **Qué pasó.** Escribiendo el tutorial `delegation`, un componente con
  `shadowrootadoptedstylesheets="button ul"` y una `<ul>` con sus `<li>` da en `fudic dev`
  `FUD1440: <li> is styled by the guide's "ol", which this component does not adopt`. Con
  `"button ol"` y una `<ol>`, el editor dice lo mismo al revés: `<li> is styled by the guide's
  "ul"`, con la acción «Adopt the guide's sheet for <li>» que añade ` ul`. Las dos hojas de la guía
  escriben `:where(ul) > :where(li)` y `:where(ol) > :where(li)`: un `<li>` solo usa la de su lista.
  En `pnpm test` de `web/apps/tutorials` el mismo aviso sale como `<li> is styled by the guide's
  "ul", "ol"`.
- **Cómo se resolvió en el tutorial.** El selector de tallas pone sus botones en un `<p>`, sin lista.
- **Qué debería hacer.** Que `FUD1440` mire el padre: una hoja cuyo selector exige un padre que el
  elemento no tiene no lo estiliza.
- **Vuelto a comprobar** el 2026-11-26, con una tienda de prueba para el capítulo Términos propios:
  con `"button p ul"`, `FUD1440` pide `ol` para el `<li>`; con `"button ol p ul"`, `FUD1441` dice
  que `"ol"` no estiliza nada.
- **Resuelto el 2026-11-30.** `FUD1440` lee el padre o el ancestro que pide el selector (`ul > li`):
  un `<li>` de una `<ol>` pide solo `ol`, y la bombilla y el autocompletado añaden la hoja de su lista.

## 66. Un `bus:` que nadie anuncia no avisa

- **Qué pasó.** En el tutorial `event-bus`, con `emit("cart-add", …)` en `<myapp-product>`, escribir
  `bus:cart-ad=@added` en `<myapp-cart>` compila limpio en `fudic dev` y en el editor: el carrito no
  cuenta nada y nadie lo dice. El build ya sabe quién anuncia y quién recibe, porque escribe el mapa
  `fud-bus` (`{"myapp-product":["myapp-cart"]}`), y un tipo de dato distinto sí da `TS2345`.
- **Cómo se resolvió en el tutorial.** No se enseña.
- **Qué debería hacer.** Un aviso cuando un `bus:` escucha un nombre que ningún componente de la app
  anuncia con `emit`, con la acción de cambiarlo por el nombre parecido que sí existe.
- **Resuelto el 2026-11-30.** `FUD0295` avisa en `fudic dev`, el build y el editor cuando ningún `.fud`
  de la app ni de sus librerías emite el nombre, y propone el parecido («did you mean "cart-add"?»),
  con la bombilla que lo cambia. Calla si algún `emit` lleva un nombre que no es un literal.

## 67. `fudic dev` se queda con un `.fud` a medio escribir

- **Qué pasó.** Escribiendo el tutorial `delegation` con `cat > fichero` (que primero lo vacía), la
  terminal dio `FUD0156: A component must have exactly one custom-element host wrapper` y la página,
  un 500. Cuando el fichero quedó completo no volvió a compilar: siguió el 500 hasta un `touch`. Es
  lo mismo que el nº 31 en el workbench. Un editor guarda de una vez, pero un agente o un script
  pueden escribir por partes.
- **Qué debería hacer.** Volver a leer el fichero tras el último evento del watcher.
- **Vuelto a comprobar** con el tutorial `error-page` (2026-11-26): `fudic g page about` seguido de
  `cat > src/routes/about.fud` dio el mismo `FUD0156` a una página, hasta un `touch`. Y en
  `page-maps`, con un componente reescrito entero: además de `FUD0156`, `FUD0949` («no component
  <myapp-panel> in the workspace»), `FUD0953` (sin fixture, que sí estaba) y `FUD0191` en la página.
- **Y con un `.fudapi`** (tutoriales `task` y `middlewares`, 2026-11-26): reescribir el contrato con
  `cat >` y `fudic dev` en marcha deja el módulo sin sus exportaciones (`TS2305: Module
  '"fudic:routes/index"' has no exported member 'rename'`, y lo mismo con `login` y `secret`)
  hasta un `touch`. Parecía un error del contrato (un `fails` sin `catches`, un `chain` con `skip`),
  y no lo era: con el mismo fichero guardado otra vez, el typecheck queda limpio.
- **Vuelto a comprobar** con el tutorial `isomorphic` (2026-11-26): un componente reescrito con
  `cat >` y un `FUD0907` de verdad dio además `FUD0949`, `FUD0953` y `FUD0191` en su `.fudspec` y
  en la página («4 errors in 3 files»). Tras un `touch`, solo el `FUD0907` («1 error in 1 file»).
- **Resuelto el 2026-12-02.** Un `.fud`, un `.fudapi` o un `.fudspec` escrito en dos veces (vacío y luego completo) se vuelve a comprobar en cuanto se completa: el `FUD0156` del primer guardado se va solo, el typecheck dice «clean again» y la página sale, sin `touch`. Antes, un cambio de un fichero que el programa no había leído se ignoraba.
- **Vuelto a comprobar (tutorial `slow-pages` rehecho), el 2026-12-09: falla otra vez con un
  `.fudapi`.** Con `fudic dev` en marcha, `cat nuevo.fudapi > src/routes/report.fudapi` (añadir
  `later` a `sales`) da siempre, tres de tres, `TS2305: Module '"fudic:routes/report"' has no
  exported member 'load'` en `report.ts`, y la página pinta un `<h1>` vacío y el overlay con
  `Cannot use 'in' operator to search for 'ok' in undefined`: el módulo `fudic:routes/report` y
  su `.d.ts` se quedan con el contrato vacío. No se va guardando `report.ts` ni `report.fud`; sí
  con un `touch` del `.fudapi` o al reiniciar. El mismo texto escrito de una vez
  (`fs.writeFileSync`, como un editor) da bien su `TS2322`, tres de tres. Un `.fud` reescrito con
  `cat >` (`page-maps`) ya no lo provoca. Por qué, probablemente: `onApiFile`
  (`packages/vite/src/plugin.ts`) lee el contrato en el primer evento del watcher, con el fichero
  aún vacío, como hacía con `fudic.json` el nº 141; el arreglo de ese (esperar 150 ms sin
  cambios) no llegó a los `.fudapi`. El tutorial no lo nota: pide editar en el editor.
- **Resuelto otra vez el 2026-12-10.** `fudic dev` vuelve a leer los `.fudapi` cuando llevan 150 ms
  sin cambiar, como `fudic.json` y las hojas (nº 141): uno escrito en dos veces se lee entero.

## 68. Un componente que solo lee un store no se actualiza nunca

- **Qué pasó.** Escribiendo el tutorial `signal-store`, con `src/stores/cart.ts`
  (`items = signal([])`, `count = computed(…)`, `add(name)`), un `<myapp-badge>` que solo pinta
  `Cart (@count())` y un `<myapp-product>` que llama a `add`. El badge sale del servidor sin
  `data-fud-id`: no se hidrata, y pulsar Add to cart no lo mueve de 0. Con un `@click` propio sí
  lleva `data-fud-id`, pero sigue en 0 hasta que se le pulsa a él; desde ese clic, sigue al store.
  El bus sí despierta a sus receptores (`event-bus`); un store no despierta a quien lo lee. Dos
  instancias de un mismo tag sí comparten el store, porque hidratar una define el tag de todas.
  Es justo el ejemplo de la Documentación (`/docs/reactivity#store`, `myapp-cart-badge`).
- **Cómo se resolvió en el tutorial.** Dos productos (el mismo tag) que escriben y leen el mismo
  store.
- **Qué debería hacer.** Que leer un signal importado de un módulo marque al componente como
  hidratable, y que una escritura en el store despierte a los componentes que lo leen, como hace
  el bus con sus receptores.
- **Resuelto el 2026-11-30.** Un componente cuya vista lee un store importado se hidrata, y al
  levantarse cualquier componente que importa ese módulo (el que escribe, también a través de una
  función como `add`) se levantan antes los que lo leen, con el mismo mapa que el bus. El
  compilador lee el módulo: una función, una constante literal o un objeto de literales no tienen
  estado, y un componente que solo muestra eso sigue sin hidratarse. El runtime de `core` ya
  levantaba los receptores del subárbol (nº 109): no hizo falta tocarlo.

## 69. En `fudic dev`, un componente creado en el navegador no adopta su propio `<style>`

- **Qué pasó.** Escribiendo el tutorial `lifecycle`, un `<myapp-width>` con
  `<style> :host { display: block; } </style>` dentro de un `@if`. El que pinta el servidor lleva
  `data-fud-adopt="base output p myapp-width"` y `display: block`. Al cerrar y abrir el `@if`, el
  que crea el navegador lleva `data-fud-adopt="base output p"`, sin la hoja del componente, y queda
  `display: inline`, con ancho 0. Con `pnpm build` y `fudic preview`, el creado sí lleva
  `myapp-width` y sale bien.
- **Cómo se resolvió en el tutorial.** El componente mide un `<p>` interior con `ref` y no
  necesita CSS propio. `client-components` tampoco lo usa.
- **Qué debería hacer.** Que en desarrollo el componente creado adopte su hoja, como en el build.
- **Resuelto el 2026-12-02.** Con `fudic dev` en marcha, al guardar un `.fud` se compilan otra vez todos los módulos hechos desde un `.fud`, no solo el suyo: cada uno lleva dentro su árbol, y el de la página escribe el `data-fud-adopt` de los hijos que crea el navegador. Un componente que gana su `<style>` lo adopta enseguida, también el que nace dentro de un `@if`. Comprobado con `lifecycle`: el módulo de cliente de la página pasa a `base output p myapp-width` sin reiniciar.

## 70. `mount` no puede montar un componente con una prop `Signal` obligatoria

- **Qué pasó.** En el tutorial `signal-props`, el hijo declara `props<{ value: Signal<number> }>()`.
  El test que generó `fudic g component` (`mount(MyappDisplay)`) falla con `TypeError: value is not
  a function`. Con `mount(MyappDisplay, { props: { value: signal(2) } })`: «prop "value" is not
  JSON, and via 'ssr' renders it on the server — mount it with via: 'client'». Con
  `via: 'client'`, otra vez `value is not a function`: el render pasa por el servidor igualmente.
  El fixture generado (`base: {}`) tampoco lleva la prop, y el typecheck no lo señala.
- **Cómo se resolvió en el tutorial.** La solución quita el test del hijo; el del padre lo monta
  con su signal.
- **Qué debería hacer.** Que `via: 'client'` monte de verdad en el cliente con la prop tal cual, y
  que el fixture que no da una prop obligatoria sea un error.
- **Resuelto en testing el 2026-12-01.** `mount` con `via: 'client'` monta el componente con la
  `Signal` tal cual, y con una prop función como la pasa un padre (también en `t.props()`). Queda la
  otra mitad, del typecheck: en un `.ts`, `$Props` de un `.fud` es `any` (`fudic-env.d.ts`), así que
  ni el build ni `tsc` ven que un fixture no da una prop obligatoria; y `fudic g component` lo deja
  en `base: {}` porque una `Signal` no se escribe como literal.
- **Resuelto el 2026-12-01.** El typecheck revisa también el `<tag>.fixture.ts` de cada componente,
  con el `$Props` real del `.fud`: una prop obligatoria que falta es un `TS2322` en el fixture, en el
  build, en `fudic dev` y en el editor. `Fixtures<never>` acepta `{}` para un componente sin props.
  `fudic g component` sigue escribiendo `base: {}`, que es lo correcto al nacer sin props; al añadir
  una obligatoria, el error dice cuál falta. Corregidos los seis fixtures de los tutoriales
  `page-maps`, `props`, `signal-props` y `spread-and-rest`, con el paso en sus páginas.

## 71. Las hojas de `fudic.json` no se ven en `fudic dev` hasta reiniciarlo

- **Qué pasó.** Escribiendo el tutorial `global-styles`, con `fudic dev` en marcha:
  `fudic g style theme` añade `theme` a `globalStyles`, y una regla `.muted` en `theme.css` no
  llega a la tarjeta (`data-fud-adopt="base p myapp-card"`, sin `theme`), ni al guardar el
  componente ni la página. Tras reiniciar, sí. Peor: con `theme` ya cargada, cambiar `gray` por
  `slategray` en `theme.css` tampoco se ve, ni tocando el componente; sigue sirviendo la versión
  del arranque. Lo mismo al declarar `panel` en `styles`. La hoja de la página
  (`<link rel="stylesheet">` del layout) sí se recarga sola.
- **Cómo se resolvió en el tutorial.** Se pide parar `fudic dev` antes de crear o cambiar esas
  hojas y arrancarlo después, sin explicar por qué.
- **Vuelto a comprobar (tutorial `style-guide`), el 2026-11-25.** Lo mismo con la guía: cambiar
  `--my-app-accent` en `src/guide/tokens.css` da `page reload src/guide/tokens.css`, pero
  `/@fudic/sheet/guide-….css` sigue sirviendo el color del arranque. El tutorial pide parar y
  arrancar `fudic dev` en cada paso que toca la guía.
- **Vuelto a comprobar (tutorial `baseline`), el 2026-11-26.** Lo mismo con `baseline`: añadir
  `"allow": ["starting-style"]` a `fudic.json` con `fudic dev` en marcha no hace nada en la
  terminal, y quitarlo tampoco: el `FUD1524` de `@starting-style` solo vuelve a salir, o deja de
  salir, al guardar el componente. El editor sí lo ve al momento. El tutorial comprueba el
  `allow` con `pnpm build`.
- **Vuelto a comprobar (tutorial `style-guide` rehecho), el 2026-12-02.** Con la guía por piezas
  pasa lo mismo: tras `fudic guide eject tokens input`, el color nuevo de `src/guide/tokens.css`
  solo se ve al reiniciar, y con `fudic dev` ya arrancado con las piezas, cambiar el
  `border-radius` de `src/guide/input.css` da `page reload src/guide/input.css` pero el `<style>`
  de `fudic:css?inline` sigue con el valor del arranque. También el favicon de la marca: cambiar el
  `fill` de `src/brand/favicon.svg` deja `/assets/favicon-APNkgbql.svg` sirviendo el icono viejo
  hasta reiniciar (entonces pasa a `favicon-Jk4LFoxt.svg`). Borrar `fonts.css` y sus líneas del
  layout sí se ve al momento. El tutorial pide parar y arrancar `fudic dev` en cada paso.
- **Qué debería hacer.** Vigilar `fudic.json`, la guía y las hojas de `globalStyles` y `styles`, y
  recargar las páginas y los componentes que las usan, como hace con su `<style>`.
- **Resuelto el 2026-12-02.** `fudic dev` vigila `fudic.json`, toda hoja `.css` (de `globalStyles`, de `styles`, de la guía y de sus piezas) y los ficheros que enlaza un `.fud` (el favicon, una fuente): al cambiar uno, lee otra vez las hojas, compila de nuevo cada `.fud` y recarga la página. Comprobado con `style-guide` (tokens, `input.css` con `fudic:css?inline`, el favicon) y con `global-styles` (añadir `theme`, cambiar su color, declarar `panel`). Y el typecheck vuelve a comprobar al cambiar `fudic.json`: el `FUD1524` se va al añadir un `allow` y vuelve al quitarlo.
- **Vuelto a comprobar (tanda de Estilos rehecha), el 2026-12-09.** `global-styles` y `style-guide`
  ya no piden reiniciar `fudic dev`: `g style theme`, su regla, `panel` en `styles`, el `:root`
  de `theme.css` (el `FUD0743` sale al guardar), el favicon, los tokens de la marca y `input.css`
  se ven al guardar. Salvo un `fudic.json` escrito en dos veces, que es el nº 141.

## 72. `FUD0744` en `fudic dev` solo sale al pedir la página, y con la pila de Vite

- **Qué pasó.** En el mismo tutorial, `shadowrootadoptedstylesheets="p panle"` (una errata de
  `panel`): el editor lo subraya al momento con un `FUD0744` claro, pero `fudic dev` solo dice
  `page reload` y `the typecheck is clean`. Al abrir la página, un 500, y la terminal escribe
  `Error when evaluating SSR module fudic-wrapper:/: … error FUD0744: "panle" is not a stylesheet
  of this project…` seguido de una pila de una docena de líneas de `@fudic/vite` y Vite.
- **Cómo se resolvió en el tutorial.** No se enseña; el paso del error usa `FUD0743`, que sale bien
  al arrancar.
- **Qué debería hacer.** Que el typecheck de `fudic dev` lo cuente como los demás errores, al
  guardar, y sin pila: es un error del usuario, no del compilador.
- **Y otra vez** con `FUD0890`, en el tutorial `alternate-layouts` (2026-11-26): una página sin la
  sección que su layout marca `required: true`. El editor lo subraya al momento, `fudic dev` solo
  dice `page reload`, y al abrir la página da un 500 con `Error when evaluating SSR module` y la
  pila de `@fudic/vite` y Vite.
- **Resuelto el 2026-12-02.** El typecheck de `fudic dev` y del build da `FUD0744` al guardar, una vez y sin pila, y la página muestra el overlay. Lo que un componente puede adoptar (los `styles` y las piezas de la guía de su cadena) lo calcula una sola función de `@fudic/typecheck`, la misma que usa el editor. El `FUD0890` ya salía así (comprobado con `alternate-layouts`).
- **Vuelto a comprobar (tutorial `alternate-layouts` rehecho), el 2026-12-09.** `FUD0890` sale en
  la terminal de `fudic dev` al guardar la página, sin pila y con «the typecheck failed: 1 error in
  1 file»; la página responde 500 con el overlay. El tutorial lo enseña así.

## 73. Un `summary` en una página da un 500 sin mensaje

- **Qué pasó.** Escribiendo el tutorial `validation` (2026-11-25), con
  `<div summary=@signupForm fields></div>` dentro del `<form>` de `src/routes/index.fud`.
  `fudic dev` no dice nada, y la página sale cortada justo después del `<head>`: sin `<body>`,
  ni formulario. El test de la página da `500`, sin mensaje. Solo `pnpm build` dice la causa:
  `FUD0620: / failed to prerender: /: summaryEntriesOf is not defined`. Pasa con o sin `fields`,
  y sin ningún `require` en el `.fudapi`. Dentro de un componente funciona (`app-form` de
  `examples/basic`).
- **Por qué.** El emit de la vista llama a `summaryEntriesOf` (`packages/compiler/src/emit/markup.ts:721`)
  y `module.ts:460` añade su `import` solo en el módulo de un componente, no en el de una ruta.
- **Cómo se resolvió en el tutorial.** El error de dos campos se pinta en un campo, con
  `on alias`, y el `summary` se cita con un enlace a la Documentación.
- **Qué debería hacer.** Importar `summaryEntriesOf` también en una ruta. Y que un error del
  render en `fudic dev` salga en la terminal y en la página, no como un HTML cortado.
- **Resuelto en el compilador el 2026-11-28.** El módulo de una ruta importa `summaryEntriesOf`
  cuando la página pinta un `summary`, en el cuerpo o en una sección. Queda la parte de `vite`: que
  el error del render salga en la terminal y en la página (va con el 78).
- **Resuelto en vite el 2026-11-30.** En `fudic dev`, un error del render sale en la terminal, una vez,
  y en la página: el overlay de Vite va dentro del propio HTML, detrás de lo que llegó a enviarse o al
  final de la página de error, y no depende de que el cliente ya esté conectado.

## 74. Un texto de `messages` con `{min}` y `{max}` pinta el nombre del tipo

- **Qué pasó.** En el mismo tutorial, con `age  u8` y en el bloque `messages` del proyecto
  `range  "Between {min} and {max}."`, escribir `300` da «Between u8 and u8.». El mismo texto
  puesto en el campo (`range "Between {min} and {max}."` debajo de `age`) da «Between 0 and 255.».
- **Cómo se resolvió en el tutorial.** El texto de `range` va en el campo.
- **Qué debería hacer.** Rellenar `{min}` y `{max}` con los límites del tipo también en
  `messages`, o rechazar esos huecos ahí con `FUD1085`.
- **Resuelto el 2026-12-01.** En `messages`, `{min}` y `{max}` de un error de rango son los límites del tipo, como en el texto puesto en el campo («Between 0 and 255.»). El arreglo está en `@fudic/forms`.

## 75. Quitar un `required` con `fudic dev` en marcha corta la página

- **Qué pasó.** En el mismo tutorial, con `fudic dev` en marcha, borrar la línea `required` del
  campo `alias` deja la página cortada tras el `<head>`, sin nada en la terminal: `page reload`
  y nada más. Volver a ponerla la arregla, y arrancar `fudic dev` con el fichero sin `required`
  también. Reproducido dos veces. Añadir `range`, cambiar textos, añadir `messages` o un
  `summary` sí se recargan bien. Antes, dos cortes iguales al reescribir el `.fudapi` entero no se
  pudieron repetir.
- **Cómo se resolvió en el tutorial.** Ningún paso quita una regla: el alias opcional se cuenta en
  prosa.
- **Vuelto a comprobar (tutorial `custom-rules`), el 2026-11-25.** Lo mismo al declarar una regla
  `remote` en `src/rules/aliases.fudapi` (que ya tenía un `pattern`), crear `src/server/rules.ts`
  y usarla en el formulario con `fudic dev` en marcha: la página, cortada tras el `<head>`. Tras
  reiniciar, todo funciona. El tutorial pide parar `fudic dev` antes de declararla.
- **Qué debería hacer.** Recargar bien cualquier cambio del `.fudapi`, y que un fallo del render
  salga en la terminal (lo mismo que el nº 73).
- **Resuelto el 2026-12-02.** Ya no se reproduce: quitar el `required` de `alias` en `validation`, o declarar con el servidor en marcha la regla `remote` de `custom-rules` con su `rules.ts` y usarla en el formulario, recarga la página entera, sin reiniciar. Y si un render falla, sale en la terminal y en la página (lo del 73).
- **Con su test, el 2026-12-10.** `packages/vite/test/dev-form-reload.test.ts` levanta `fudic dev`
  con el formulario de `validation`, quita el `required` de `alias`, espera la recarga y pide la
  página: sale entera, hasta `</html>`. Lo mismo al volver a ponerlo.

## 76. `throw redirect()` en una función de un formulario no navega sin `error-pages`

- **Qué pasó.** Escribiendo el tutorial `submitting` (2026-11-25), en una app recién creada: una
  función `post subscribe` con `form`, un handler que termina con `throw redirect('/thanks')` y
  la página con `form:=@subscribe`. El handler se ejecuta y la función responde `303`
  (`application/problem+fud`), pero la página se queda donde estaba, sin error en la consola. Con
  un `src/http.fudapi` que pone `use error-pages` en la cadena, la misma página navega a
  `/thanks`. El comentario de `examples/basic/src/routes/entrar.fudapi` lo dice («`error-pages`
  of src/http.fudapi follows it»); la Documentación no: «Enviar al servidor» y «Funciones de
  servidor» (`/docs/server/functions#redirect`) dicen que `redirect` hace que la página navegue.
  Además, `use error-pages` sin `routes` da `FUD1087`, así que no hay forma de pedir solo eso.
- **Cómo se resolvió en el tutorial.** El handler escribe en la terminal y no redirige. Enseñar la
  respuesta en la página queda para `form-events`.
- **Lo mismo con `fudic:error`**, en el tutorial `form-events`: «Resultado y error» dice que, si
  nadie escucha `fudic:error`, el error lleva a la página de error. Sin `error-pages` en la
  cadena, un `500` de la función no hace nada visible en la página.
- **Qué debería hacer.** Que el cliente de las funciones siga una redirección por su cuenta, sin
  depender de un middleware, o que la Documentación diga que hace falta `error-pages` y que
  `routes` sea opcional.
- **Decidido el 2026-12-01.** El cliente de las funciones sigue la redirección por su cuenta, sin `error-pages`.
- **Resuelto el 2026-12-01.** La llamada sigue un `throw redirect()` por su cuenta, con `error-pages` en la cadena o sin él; solo lo devuelve si la función lo guarda para quien llama (`catches`). `routes` sigue siendo obligatorio: el `.fudapi` no tiene forma de declarar opcional un parámetro `map`, y ya no hace falta para esto.

## 77. `FUD1080` dice «unknown rule `required`» cuando falta `@fudic/forms`

- **Qué pasó.** En el mismo tutorial, tras `fudic g api` (que añade `@fudic/http` pero no
  `@fudic/forms`), un `form` en el contrato da en `fudic dev` «error FUD1080: unknown rule
  `required`», y lo mismo con `pattern`. Son las reglas de serie de Fudic; lo que falta es el
  paquete que las trae.
- **Cómo se resolvió en el tutorial.** `fudic add forms` justo después de `fudic g api`.
- **Qué debería hacer.** Que `FUD1080`, ante una regla de serie con `@fudic/forms` sin instalar,
  diga que falta el paquete y proponga `fudic add forms`.
- **Y otra vez** con un argumento, en el tutorial `json-api` (2026-11-26): un `get products` con
  `q  str` y `max-length 20` debajo da «error FUD1080: unknown rule `max-length`» en `fudic dev`,
  y la llamada con 25 caracteres pasa sin comprobar. La Documentación (Tipos, «Un argumento puede
  llevar además reglas de validación») no dice que haga falta `@fudic/forms`. El tutorial no usa
  reglas: comprueba con los tipos (`argument price is not a valid f64`).
- **Resuelto el 2026-12-01.** Una regla de serie sin `@fudic/forms` da «rule `required` comes with @fudic/forms, which is not installed: run `fudic add forms`», también bajo un argumento.

## 78. Una excepción en el handler de una función no sale en la terminal

- **Qué pasó.** Escribiendo el tutorial `form-events` (2026-11-25), un handler que lanza
  `throw new Error('the mail server is down')` hace que la función responda `500`, pero ni
  `fudic dev` ni `fudic preview` escriben nada en la terminal: ni el mensaje ni la pila. En
  `fudic dev` el mensaje sí llega al navegador, en el `detail` de la respuesta
  (`{"status":500,"title":"Internal Server Error","detail":"the mail server is down"}`); en la
  preview, no. Quien desarrolla solo lo ve en la pestaña Red.
- **Cómo se resolvió en el tutorial.** El fallo es a propósito y el tutorial lo explica; pide no
  enseñar al usuario el mensaje del error.
- **Qué debería hacer.** Escribir en la terminal cada excepción no recogida de un handler, con su
  pila, en desarrollo y en la preview.
- **Y otra vez** con un `load`, en el tutorial `error-page` (2026-11-26): `throw new Error('cannot
  reach db.internal:5432')` da la página de error con un 500, con el mensaje en `fudic dev` y sin él
  en `fudic preview`, que es lo correcto. Pero ninguna de las dos terminales escribe nada.
- **En parte, con el 73 (2026-11-30).** La excepción de un `load` ya sale en la terminal de
  `fudic dev`. Quedan el handler de una función y `fudic preview`.
- **Resuelto el 2026-12-02.** `fudic preview` escribe en la terminal, con su pila, lo que lanza un handler o un `load`, y la página sigue sin enseñar el mensaje. `fudic dev` ya lo hacía (con el 73). Y `@fudic/server` lo escribe por defecto con `console.error` cuando nadie le da un `onError`, así que un servidor en producción tampoco calla un `500`.

## 79. `@fudic/http` publica sus `.map` sin los fuentes, y Vite avisa en cada arranque

- **Qué pasó.** Escribiendo el tutorial `dynamic-routes` (2026-11-26), en una app con
  `@fudic/http` instalado desde su tarball, `fudic dev` escribe al cargar la primera página con
  datos: «Sourcemap for ".../@fudic/http/browser/middlewares.js" points to missing source files», y
  lo mismo con `server/middlewares.js`. Sus `.map` apuntan a `../impl/browser/middlewares.ts`, y
  `impl/` no está en el `files` de `packages/http/package.json`.
- **Cómo se resolvió en el tutorial.** No se enseña: el tutorial muestra solo las líneas del error
  que explica. El aviso le saldrá igual a quien lo siga.
- **Qué debería hacer.** Publicar `impl/` junto a los `.map`, o no publicar los `.map` de esos dos
  módulos.
- **Y peor en `fudic test`** (tutorial `pipes`, 2026-11-26): en una app con `@fudic/http` (que trae
  `@fudic/forms` como dependencia), `fudic test` imprime 98 avisos «Sourcemap
  for … points to missing source files» antes del resultado, de `@fudic/http/dist/contract/` y de
  casi todo `@fudic/forms/dist/`. El tutorial cita solo las líneas del test que falla.
- **Resuelto el 2026-12-01.** Los `.map` de `@fudic/http` y de `@fudic/forms`, los de `dist/` y los de `impl/`, llevan dentro el fuente (`inlineSources`), como ya hacían `history`, `mcp` y `testing`. Ni `vite build` ni `vitest` avisan ya.

## 80. Una URL que no existe, pedida sin `Accept: text/html`, responde el «Cannot GET» de Connect

- **Qué pasó.** Escribiendo el tutorial `error-page` (2026-11-26), `curl localhost:5173/nope` (sin
  cabeceras) responde 404 con el HTML de Connect, `<pre>Cannot GET /nope</pre>`, en `fudic dev` y
  en `fudic preview`, con o sin `_error.fud`. Con `Accept: text/html`, como pide un navegador,
  sale la página de error de la app. Un `load` que lanza `notFound()` sí responde la página de error
  también sin esa cabecera.
- **Cómo se resolvió en el tutorial.** No afecta: el tutorial se sigue en el navegador.
- **Qué debería hacer.** Responder la página de error de la app, o un problema JSON si se pide
  JSON, pero no la página por defecto de Connect, que además dice qué servidor hay detrás.
- **Resuelto el 2026-12-02.** Lo que nadie responde lo responde la app, en `fudic dev` y en `fudic preview`: la página de error a una navegación, y a `*/*` (como `curl`) o sin `Accept` cuando la ruta no tiene extensión; un problema JSON (`application/problem+json`) a quien pide JSON; y un `404` sin cuerpo a lo demás (una imagen, un script que el navegador pide con `*/*`). El «Cannot GET» de Connect ya no sale. Los cambios están en `notFound` de `@fudic/server` y en el último middleware del plugin.

## 81. Una página `sw` pinta cualquier query string con los datos de la primera

- **Qué pasó.** Escribiendo el tutorial `route-data` (2026-11-26), una página `blog` con `load` sin
  modo (y por tanto `sw`, en una app con Service Worker) filtra por `ctx.url.searchParams.get('tag')`.
  En `pnpm build` y `fudic preview`, con Chrome sin cabeza: se visita `/blog`, el Service Worker
  toma el control, y luego `/blog?tag=guides` y `/blog?tag=news` salen del Service Worker con el
  título «Blog» y los tres artículos, sin ninguna petición a `/_fudic/data`. Los datos se guardan
  por ruta y no por URL. En `fudic dev` (sin Service Worker) y con `load ssr`, cada query string da
  su lista.
- **Cómo se resolvió en el tutorial.** `load ssr`, que es además lo que corresponde a datos que
  cambian con cada petición.
- **Qué debería hacer.** Guardar los datos por URL completa, con su query string, o avisar en el
  build (como `FUD1300` con la sesión) de que un `load` `sw` lee `ctx.url.searchParams`.
- **Resuelto el 2026-12-01.** El Service Worker pide los datos con la query string de la página y
  los guarda por URL completa, igual que la página con `page persist`; `invalidate` borra todas las
  variantes. Comprobado en Chrome: `/tags?tag=guides` y `?tag=news` salen del Service Worker cada uno
  con sus datos.

## 82. Los datos de la página no llegan al navegador si solo los lee el `@code`

- **Qué pasó.** Escribiendo el tutorial `live-search` (2026-11-26), una página con `load ssr` y
  `const found = task(search, () => ({ q: query() }), { initial: data.products })`, cuya vista
  pinta `found.value()` pero nunca `data`. El HTML del servidor sale bien (los cuatro productos),
  pero no trae el bloque `fud-data`, y al hidratar (con la primera tecla) el navegador da
  «found.value is not a function or its return value is not iterable»: `data.products` es
  `undefined` en el navegador. Con un `<p>@data.products.length products</p>` en la vista sale
  `fud-data` y todo funciona; un `console.log(JSON.stringify(data))` en el `@code` también lo
  arregla. Es el ejemplo de la Documentación de `task` (`{ initial: data.users }`, «Una búsqueda
  que sigue a un signal»).
- **Cómo se resolvió en el tutorial.** La página pinta «4 products in the shop.» con `data`.
- **Qué debería hacer.** Mandar `fud-data` cuando el `@code` lee `data`, no solo cuando la lee la
  vista.
- **Resuelto el 2026-11-28.** La zona neutra del `@code` cuenta como lectura de `data`, así que la página
  manda `fud-data` aunque la vista no la nombre.

## 83. En una app con `base`, la preview sirve el runtime sin las cabeceras de `assets.headers` — Resuelto el 2026-11-27

- **Qué pasó.** Lo vio Pedro (2026-11-26) en `web/apps/tutorials` (`base: '/tutorials/'`): tras
  `pnpm build` y `pnpm preview`, los ficheros de `/_fudic/…` llegan sin `Cache-Control`, aunque
  `assets.headers` dice `/_fudic/**` con `public, max-age=31536000, immutable`. Medido con `curl`:
  - El HTML los pide en la raíz del origen, sin el `base`: `<link rel="modulepreload"
    href="/_fudic/0.0.1-689426ec/core/hydrate.js">`. Es a propósito: el runtime es del origen y lo
    comparten todas las apps (SDD-45 §4.2, comentario en `plugin.ts:1261`).
  - `/_fudic/0.0.1-689426ec/core/effect.js` responde `200` sin `Cache-Control`. La misma ruta con
    el `base`, `/tutorials/_fudic/…`, sale con `immutable`, pero nadie la pide.
  - `/tutorials/assets/…` y `/tutorials/fudic-main-….js` salen con `immutable`, como dice el
    fichero.
  - Igual con `fudic preview --project tutorials`. En `site` (`base: '/'`) no pasa: es el caso que
    se midió en el nº 5.
- **Las versiones no son el problema.** Que el runtime viva en la raíz del dominio, fuera de
  `/tutorials/`, es lo que pide SDD-45 §4.7 («Dos versiones conviven, y la ruta es el registro»):
  cada versión tiene su carpeta (`/_fudic/0.0.1-689426ec/`), así que una app en la 1 y otra en la 2
  piden carpetas distintas, y dos apps en la misma versión comparten carpeta y caché (§4.9). Eso
  se cumple. Lo que no se decidió es **quién pone las cabeceras de `/_fudic/`**: esa carpeta es del
  dominio y no de una app, y `assets.headers` es de una app y, con `base`, no llega a la raíz.
  Ninguna app puede darle caché.
- **Por qué.** Con un `base` distinto de `/`, la preview monta `originRuntime(outDir)`
  (`packages/vite/src/plugin.ts`, al final del fichero) para responder `/_fudic/…` en la raíz desde
  `dist/_fudic/`. Esa función solo escribe `content-type` y el fichero: no pasa por las cabeceras
  de `assets.headers`, que se aplican por ruta sin el `base`.
- **A qué afecta.** A la preview de toda app con `base` (`tutorials`, `mcp`). Lighthouse de esas
  apps se midió con el runtime sin caché. En producción depende de quién sirva `/_fudic/` en la raíz
  del dominio: en `fudic.dev`, la app `site`, cuyo `assets.headers` sí lo cubre.
- **Qué debería hacer.** Que `originRuntime` aplique a cada pieza las cabeceras que
  `assets.headers` da a `/_fudic/**`, como hace con el resto de ficheros estáticos
  (`server.staticHeaders`). O, mejor (lo que ya pide el nº 5), que el runtime sea de Fudic y salga
  siempre con `immutable` sin depender del fichero. Es seguro: cada ruta de `/_fudic/` lleva la
  versión y la huella, así que su contenido no cambia nunca, haya una versión en el dominio o
  diez.
- **Vuelto a comprobar** el 2026-11-27, a petición de Pedro, con `pnpm preview` de
  `web/apps/tutorials` y `curl -sI` sobre cada fichero que pide `/tutorials/`: los 14 de
  `/_fudic/…` (`core`, `dom`, `transport`) salen sin `Cache-Control`; las hojas, la fuente, el
  componente de `assets/h/` y `fudic-main-….js` salen con `immutable`. Pasa en toda app que no
  esté en `/`.
- **Resuelto el 2026-11-27.** `originRuntime` iba antes que el servidor de la app y contestaba
  el fichero sin pasar por él. Ahora va después: el servidor no contesta `/_fudic/…`, pero le
  pone las cabeceras que `assets.headers` da a su ruta (`staticHeaders`, que ya sabía tratar una
  ruta fuera del `base`), y `originRuntime` sirve el fichero con ellas. Con `pnpm preview` de
  `web/apps/tutorials`, los 14 ficheros de `/_fudic/…` salen con `immutable`, como el resto.
  Queda lo que pide el nº 5: que la plantilla de `fudic new` no tiene el bloque de `/_fudic/**`,
  así que en una app nueva el runtime sale con el `no-cache` de `/**`, igual con `base` que sin él.

## 84. Un signal dentro de un servicio inyectado no repinta la plantilla

- **Qué pasó.** Escribiendo el tutorial `services` (2026-11-26), un `Cart` con `Service(Cart)` y
  `readonly items = signal<string[]>([])`, y un componente con `const cart = inject(Cart)` que pinta
  `@cart.items().length` y llama a `cart.add()` desde un `@click`. El clic hidrata el componente y
  el signal cambia (un `console.log` lo confirma), pero la plantilla sigue en 0, también en el
  componente que se ha pulsado. Lo mismo con `const items = cart.items` y `@items()`, y con un
  `computed(() => cart.items().length)` local.
- **Por qué.** El emit del cliente solo se suscribe a los `signal` que declara el propio `@code` y,
  con `$subIf`, a los nombres importados (`packages/compiler/src/emit/client.ts`, «A `computed` is
  NOT subscribed»). Un signal que llega a través de la instancia que devuelve `inject` no está en
  ninguna de las dos listas. Es peor que el nº 68: allí, una vez hidratado, el componente sí sigue
  al store.
- **Cómo se resolvió en el tutorial.** El servicio es una clase sin signals: `add` devuelve cuántos
  hay y cada producto lo pinta en un signal propio. `examples/basic` hace lo mismo en `di-panel`.
- **Qué debería hacer.** Que la plantilla siga a los signals que lee a través de un servicio, por
  ejemplo envolviendo `$a` en un `effect` que registre lo que lee, o suscribiéndose a los signals
  de la instancia inyectada. Un servicio con estado reactivo es el motivo habitual para tener uno.
- **Resuelto el 2026-11-30.** La plantilla sigue a lo que lee a través de un nombre del `@code`
  cuyo origen el compilador no ve: el servicio (`@cart.items()`), un alias de uno de sus signals
  (`const items = cart.items`) y un `computed` sobre él, también en las condiciones de `@if` y las
  listas de `@foreach`. Un `computed` sobre los signals del propio fichero sigue sin suscribirse
  aparte.

## 85. `FUD0680` no sale en el editor, y en la terminal señala otro sitio

- **Qué pasó.** En el mismo tutorial, sin `Service(Cart)` en el módulo del servicio:
  - El language server no da nada, ni en el componente que inyecta ni en la página. La página
    «Servicios» decía que `FUD0680` sale en el editor: lo calcula `injectionDiagnostics`
    (`packages/compiler/src/emit/di-diagnostics.ts`), que solo llama el emit.
  - `fudic dev` solo lo dice al pedir la página: un 500, y `Error when evaluating SSR module
    fudic-wrapper:/: src/routes/index.fud:9:37 - error FUD0680: …` seguido de la pila de
    `@fudic/vite` y Vite (como el nº 72). `pnpm build` falla con el mismo error.
  - El span cae en la página, en `></m` de `<myapp-product .name="Coffee beans"></myapp-product>`:
    ni en el tag entero ni en el `inject(Cart)` del componente, que es lo que hay que arreglar.
- **Cómo se resolvió en la web.** La página «Servicios» dice que sale al compilar la página, en
  `fudic dev` y en el build. El tutorial enseña la línea del error sin la pila.
- **Qué debería hacer.** Dar `FUD0680` en el editor y en el typecheck de `fudic dev`, sin pila, con
  el span en el `inject(Cart)` del componente.
- **Lo mismo con `FUD0684`**, en el tutorial `providers` (2026-11-26): un `provide(Cart, …)` escrito dos
  veces en el `@code` de un componente. El editor no da nada, `fudic dev` solo dice `page reload`, y al
  pedir la página da un 500 con `Error when evaluating SSR module` y la pila; `pnpm build` falla con el
  mismo error. Aquí el span sí es bueno: el `Cart` del segundo `provide`. «Dueños y subárboles» decía
  que sale en el editor; corregida.
- **Resuelto el 2026-11-30.** `FUD0680` y `FUD0684` salen al guardar, en el editor y en el typecheck
  de `fudic dev`. `FUD0680` señala el `Cart` del `inject(Cart)` en el fichero del componente, también
  en el build; el editor no lo da si algún `.fud` del proyecto provee el servicio. En `fudic dev` cada
  error sale una vez y sin la pila del plugin, y la página que el typecheck rechaza muestra el overlay.

## 86. Un componente que inyecta un servicio provisto no se puede montar solo en un test

- **Qué pasó.** En el tutorial `providers` (2026-11-26), `fudic g service cart --provided` (sin
  `Service`), un `<myapp-shop>` que hace `provide(Cart, …)` y un `<myapp-product>` con
  `inject(Cart)`. El test que generó `fudic g component product` (`mount(MyappProduct)`) falla en
  `fudic test` con `FUD0680: Nothing registers Cart` sobre `node_modules/.fudic-test/mount-….fud`.
  Con `mount(MyappProduct, { providers: [{ provide: Cart, use: () => new Cart() }] })`, que es para
  lo que existe `providers`, falla igual: el `FUD0680` sale al compilar la envoltura del `mount`,
  antes de que el test registre nada.
- **Cómo se resolvió en el tutorial.** Como en el nº 70: la solución quita el test del producto, y
  el de la tienda, que lo provee, lo monta dentro.
- **Y otra vez** en el tutorial `server-di` (2026-11-26), con `<myapp-hello>` dentro de un
  `<myapp-account>` que provee la sesión: su test generado falla con el mismo `FUD0680`, y la
  solución lo quita. Además, el test que genera `fudic g service` (`new Session()`) falla en cuanto
  la clase hace un `inject()` en un campo, porque no hay contenedor: la solución lo prueba con
  `createRoot({ user: 'Ana' })`, `provideIn` e `injectFrom`.
- **Qué debería hacer.** Que `FUD0680` no salte en la envoltura de `mount` cuando el test da
  `providers` (o nunca en ella: quien registra es el test), y que `fudic g component` no deje un
  test que falla en un componente que inyecta un servicio provisto.
- **Resuelto en testing el 2026-12-01.** Las páginas del arnés (`node_modules/.fudic-test`) no dan
  `FUD0680`: `fudicTest()` se lo dice al plugin con su opción `providedByHost`, y el componente se
  monta con los `providers` del test, por el servidor y por el cliente. Queda la parte de la CLI: el
  test que generan `fudic g component` (sin `providers`) y `fudic g service` (`new Session()` con un
  `inject()` en un campo).
- **Resuelto el 2026-12-01.** El test de `fudic g component` ya pasa: el componente se monta aunque
  el test no dé `providers`. El de `fudic g service` construye el servicio con un contenedor de
  `@fudic/di`, como `inject()`: `injectFrom(createRoot(), Cart)`, o con `provideIn` si es
  `--provided`, así que un `inject()` en un campo encuentra uno. Las soluciones de `providers` y
  `services` llevan el test nuevo.
- **Vuelto a comprobar** el 2026-12-10, rehaciendo `providers`: la parte del componente no está
  resuelta. Con `fudic g service cart --provided`, `fudic g component product` y un
  `inject(Cart)` en el producto, el test que genera la CLI (`mount(MyappProduct)`, sin
  `providers`) falla en `fudic test` con `Error: no registration for Cart` (`resolve.ts:78`, en el
  render del `inject`). Ya no es `FUD0680`, pero el componente no se monta solo. Con
  `providers: [{ provide: Cart, use: () => new Cart() }]` sí pasa, clic incluido. Su `.fudspec`
  generado (`present myapp-product`) da error en `fudic spec`: `the page /myapp-product/renders
  answered 500`, y un fixture de componente no admite `services` (solo los de página y flujo).
  El tutorial genera el producto con `--skip-test --skip-spec` y lo dice: el test de la tienda lo
  monta dentro.
- **Resuelto del todo el 2026-12-10.** `mount` sin `providers` sigue fallando, pero dice qué
  componente inyecta el servicio, que lo provee un antecesor y el `mount(X, { providers: […] })`
  que lo da. El fixture de un componente exporta sus grupos aparte de los casos
  (`export const services = { … } satisfies Services`) y el criterio elige uno con `services
  <grupo>`: lo validan `@fudic/spec` y el editor, y el banco lo provee con un host alrededor del
  componente, en el servidor y en el navegador.

## 87. Sin un componente dueño en la página, el navegador tira lo que publicó el servidor

- **Qué pasó.** Escribiendo el tutorial `server-di` (2026-11-26): un `Session` registrado con
  `Service(Session)` que hace `inject(USER, { optional: true }) ?? 'guest'`, un `load ssr` que hace
  `publish(USER, 'Ana')` y un componente que pinta `Hello, @session.name.` con un botón. El servidor
  pinta «Hello, Ana.» y la página trae `<script type="application/json" id="fud-di">{"user":"Ana"}</script>`,
  pero al pulsar el botón el componente se hidrata con un `Session` de nombre `guest`, y repinta
  «Hello, guest.» encima de lo que pintó el servidor. Con cualquier componente de la página que haga
  un `provide` (y por tanto un bloque `fud-ioc`), el mismo código saluda a Ana en el navegador.
- **Por qué.** `readEndBlocks` lee y borra `fud-di` con el resto de bloques, pero el arranque solo
  llama a `inject(maps.ioc, maps.di)` cuando hay mapa de dueños
  (`packages/core/src/hydrate/install.ts:264`, `maps.ioc === null ? undefined : …`): sin `fud-ioc`,
  la semilla no llega nunca a la raíz.
- **Dónde lo dice la web.** «Servidor y navegador» (`/docs/di/server#seed`) enseña justo ese caso:
  un `Cart` de la raíz que nace en el navegador con las tres líneas publicadas, sin ningún dueño.
  `examples/basic` no lo ve porque su `/di` tiene a `di-owner`.
- **Cómo se resolvió en el tutorial.** La sesión la provee un componente, `<myapp-account>`, que da
  a la página su `fud-ioc`. Es un diseño razonable para una sesión, y seguirá funcionando cuando se
  arregle.
- **Qué debería hacer.** Sembrar la raíz con `fud-di` aunque la página no tenga dueños.
- **De paso.** Un token declarado en el `@code` del componente que lo provee
  (`const NOTHING = token<number>("nothing"); provide(NOTHING, () => 0);`) compila limpio, pero el
  módulo IoC del componente no lleva la declaración, y el navegador da `NOTHING is not defined` al
  instalar la página. Con el token en un módulo `.ts` importado, funciona.
- **Resuelto el 2026-12-01.** Una página con `fud-di` y sin dueños monta el árbol con la raíz sola y la siembra: el `Session` del navegador saluda a Ana (comprobado en Chrome). Y el módulo IoC de un componente se lleva las declaraciones de su `@code` que nombra lo que registra, como `const NOTHING = token(…)`.

## 88. En una app con varios idiomas, `visit('/')` dice que no hay ruta

- **Qué pasó.** Escribiendo el tutorial `two-languages` (2026-11-26): `fudic new` y después
  `fudic add i18n --locales en,es`. El test que generó `fudic new` (`visit('/')` y
  `expect(page.status).toBe(200)`) falla con `visit('/'): no route matches /`. En `fudic dev`, `/`
  responde `302` hacia `/es/` o `/en/` según `Accept-Language`, así que la ruta existe; lo que pasa
  es que `visit` busca la ruta sin prefijo (`matchRouteBuild` en `packages/testing/src/visit.ts:72`)
  y no sabe nada de los idiomas. `visit('/en/')` y `visit('/es/')` funcionan, cada una en su idioma.
- **Cómo se resolvió en el tutorial.** El último paso de `two-languages` cambia el test por dos,
  uno por idioma, y lo explica. **Vuelto a comprobar** con `localized-urls` (2026-11-26): el test de
  `fudic g page about` falla igual con `visit('/about')`.
- **Qué debería hacer.** Que `visit('/')` en una app con varios idiomas diga lo mismo que con
  cualquier otra redirección («redirected … to /en/ — visit that URL instead»), o que acepte el
  idioma del navegador como opción. Y que `fudic add i18n` reescriba los tests de las rutas que ya
  existen, o avise de que dejan de pasar.
- **Resuelto en testing el 2026-12-01.** `visit('/')` responde como `fudic dev`, con una redirección
  al primer idioma: `visit('/'): redirected with 302 to /en/ — visit that URL instead`. Queda la
  parte de la CLI: que `fudic add i18n` reescriba los tests que ya existen, o avise.
- **Resuelto el 2026-12-01.** `fudic add i18n`, al pasar de un idioma a dos o más, lleva cada
  `visit('…')` literal sin prefijo al primer idioma (`/` → `/en/`) y lo dice por fichero; y
  `fudic g page` en una app con varios idiomas escribe su test ya con el prefijo
  (`visit('/en/about')`). Actualizados `two-languages`, `localized-urls` y la página de `fudic add`.

## 89. `fudic dev` no ve un catálogo que no existía cuando compiló la página

- **Qué pasó.** Escribiendo los tutoriales `two-languages` y `localized-urls` (2026-11-26). Con
  `fudic dev` en marcha se pide `/es/about` (sale en inglés, aún no hay catálogos), se ejecuta
  `fudic translate` y se rellenan las traducciones: la página sigue en inglés, y la terminal no
  escribe ningún `page reload`. Ni un `touch` del catálogo la cambia. Guardar el `.fud` o
  reiniciar `fudic dev` sí: desde entonces, cada cambio del catálogo recarga la página. Si la
  página se pide por primera vez cuando el catálogo ya existe, todo funciona desde el principio.
- **Por qué, probablemente.** El módulo de la página no registra como dependencia un catálogo
  que no existe al compilarla, así que Vite no lo invalida cuando aparece.
- **Cómo se resolvió en el tutorial.** `two-languages`, `localized-urls` y `plurals-and-formats`
  reinician `fudic dev` después de traducir, y lo explican.
- **Qué debería hacer.** Vigilar `src/locales/` entero, o al menos la ruta del catálogo de cada
  fichero fuente aunque aún no exista, e invalidar la página cuando se cree.
- **Resuelto el 2026-12-02.** `fudic dev` vigila `src/locales/`: un catálogo que aparece (o se borra) compila de nuevo las páginas y recarga, y desde entonces cada página vigila el catálogo que ya tiene. Comprobado con `two-languages`: `/es/` pasa a español al copiar los catálogos, sin reiniciar.

## 90. `fudic translate` no avisa de un `t()` con una variable, y borra su traducción

- **Qué pasó.** Escribiendo el tutorial `plurals-and-formats` (2026-11-26). Una página con
  `.title=@t("Your cart")` y su traducción «Tu carrito» en el catálogo de español. Al cambiarlo por
  `const label = "Your cart";` y `.title=@t(label)`, `fudic dev` da bien el `FUD1020` (en la
  terminal y con la página en `500`), pero `fudic translate` termina sin error ni aviso
  («es 4 messages · 0 new · 0 to review · 0 untranslated») y borra del catálogo el mensaje con su
  traducción. Al volver a `t("Your cart")`, el mensaje sale nuevo y sin traducir.
- **Dónde lo dice la web.** «Textos en el código» (`/docs/i18n/code`) dice que `FUD1020` es el
  error de un `t()` cuyo texto no es un string escrito tal cual; «Los catálogos» cuenta que un
  mensaje que ya no existe se borra. Lo que no se espera es que `fudic translate` dé por bueno el
  `t(label)`.
- **Cómo se resolvió en el tutorial.** El paso de `FUD1020` avisa de que hay que volver a
  `t("Your cart")` antes de ejecutar otra vez `fudic translate`.
- **Qué debería hacer.** Que `fudic translate` informe `FUD1020` como error, con su posición, y no
  toque el catálogo de ese fichero mientras lo haya, igual que hace con un catálogo que no es JSON
  válido (`FUD1023`).
- **Resuelto el 2026-12-02.** `fudic translate` informa `FUD1020` con su posición y termina con error, y deja como está el catálogo del fichero que lo tiene: la traducción sigue ahí cuando se vuelve a `t("Your cart")`.

## 91. Una página no puede usar un custom element que no sea un `.fud`

- **Qué pasó.** Escribiendo «Vienes de Web Components» (`/docs/coming-from/web-components`,
  2026-11-26). La idea era decir que un componente de Fudic convive en la misma página con uno de
  Lit, uno nativo o uno de una librería como Material Web o Web Awesome, y que así se adopta Fudic
  poco a poco. No se puede: todo tag con guion tiene que tener su `<link rel="component">`, y ese
  enlace solo acepta un `.fud` (decisión 41, `component-declared` en
  `packages/compiler/src/semantic/analyzers/component-declared.ts`). Un `<sl-button>` o un
  `<md-filled-button>` en una página da `FUD0191`, y no hay forma de declararlo.
- **Cómo se resolvió en la web.** La página no promete la convivencia. En «Cuándo no elegir Fudic»
  de React, Angular y Vue se dice que habría que escribir los componentes de su librería, sin
  mencionar las de componentes web.
- **Qué debería hacer.** Dejar declarar un custom element ajeno, por ejemplo un
  `<link rel="component" href="…">` que apunte a un módulo JS o al nombre de un paquete, o una
  lista en `fudic.json`. El compilador lo trataría como un elemento opaco: sin props tipadas (o
  con las de su Custom Elements Manifest, si lo trae), sin pintarlo en el servidor y cargando su
  módulo en el navegador. Es el argumento más fuerte ante quien ya usa componentes web, y el
  estándar se lo promete: un custom element funciona en cualquier página.
- **Decidido el 2026-11-28.** Se hace: usar un componente web ajeno es decisión de quien escribe
  la página. La forma de declararlo se fija al implementarlo.

## 92. El id del build no cambia con la línea `load` ni con `sw.headers`, y el navegador se queda con el service worker viejo

- **Qué pasó.** Escribiendo el tutorial `offline` (2026-11-26), con Chrome sin cabeza sobre
  `fudic preview`. Una página con `load sw ttl 10s cache-first`, visitada; luego el `.fudapi`
  pasa a `load sw network-first` y se hace `pnpm build`. El build sale con el mismo id
  (`7eb33ad7`), `fudic-sw.js` es idéntico byte a byte y solo cambia `fudic-routes.json`
  (`"dataPolicy":{"policy":"network-first","ttl":null}`). El navegador no ve un service worker
  nuevo, sigue con el `fudic-routes.json` de su caché `shell-…` y la página sigue en
  `cache-first` tras cinco recargas.
- **Lo mismo con `sw.headers`.** Sin `'unsafe-eval'`, construido y visitado, el service worker no
  pinta (`FUD1548`). Al volver a ponerlo y reconstruir, el id y `fudic-sw.js` no cambian, el
  navegador se queda con el service worker que recibió con la CSP sin `'unsafe-eval'`, y todas
  las páginas siguen yendo al servidor. Quien despliega una vez sin el permiso se queda así en
  cada navegador que la visitó, hasta el siguiente cambio de código.
- **Por qué.** `packages/vite/src/plugin.ts` calcula el id con los nombres de los ficheros del
  bundle y el código del service worker. `fudic-routes.json` tiene un nombre fijo y no entra, y
  las cabeceras del service worker tampoco.
- **Dónde lo dice la web.** «Un despliegue nuevo» (`/docs/service-worker#updates`): «Cada build
  escribe un Service Worker nuevo».
- **Cómo se resolvió en el tutorial.** Las dos políticas van en dos páginas del mismo build, y el
  paso de `'unsafe-eval'` solo enseña el aviso del build, sin abrir el navegador.
- **Qué debería hacer.** Que el id incluya el contenido de `fudic-routes.json` y el de
  `sw.headers` (o cualquier cosa que cambie lo que el service worker hace).
- **Resuelto el 2026-12-02.** El id del build incluye además el modo y la política de cada ruta (lo que dice su línea `load`) y las cabeceras que lleva el manifiesto, `sw.headers` entre ellas: cambiar cualquiera de las dos cosas da un id nuevo y un `fudic-sw.js` nuevo, y el navegador se actualiza.

## 93. `FUD1548` dice que la app sale sin service worker, pero se instala

- **Qué pasó.** En el mismo tutorial: con `script-src 'self'` en `sw.headers`, el build avisa
  «the app is served without its Service Worker», y el comentario de `sw.headers` que escribe
  `fudic new` dice lo mismo («without it the app is served without it»). En el navegador,
  `fudic-sw.js` se registra, se instala y atiende cada navegación pasándola al servidor.
- **Dónde lo dice la web.** «Las cabeceras del Service Worker» (`/docs/service-worker/headers`)
  dice lo que pasa de verdad: «el Service Worker se instala pero no pinta ninguna página».
- **Qué debería hacer.** Que el mensaje y el comentario digan lo mismo que la Documentación: que
  el service worker no podrá pintar ninguna página y todas irán al servidor.
- **Resuelto el 2026-12-04.** `FUD1548` dice «the Service Worker installs but paints no page, and every page goes to the server», y lo mismo el comentario de `sw.headers`, su `.md`, la guía del MCP y las copias de la web y de los tutoriales. El aviso del tutorial `offline` cita la línea nueva (`sw.headers:7:3`).

## 94. `FUD0907` sobre `window` no dice que solo existe en el navegador

- **Qué pasó.** Escribiendo el tutorial `isomorphic` (2026-11-26): un componente con
  `const width = signal(window.innerWidth)` que muestra `@width()` da, en `fudic dev` y en el
  editor, ``FUD0907: this name is not available to the view: the only global is `undefined`;
  declare or import the rest in `@code` ``, con la acción «Explain FUD0907». Su ficha
  (`FUD0907.md`) habla de `Math`, `JSON` o `Date`, y propone declararlo en `@code` o calcularlo en
  `load()`. Ninguno de los dos sirve para `window`: lo que hay que hacer es darle un valor fijo y
  ponerle el de verdad en un `afterHydrate` o un `effect`, como cuenta «Render isomórfico»
  (`/docs/service-worker/isomorphic#rules`).
- **Dónde lo dice la web.** «Render isomórfico» dice que una página que lee `window.innerWidth`
  para mostrarlo «falla en el servidor»; en realidad no llega a él, porque el compilador la para.
- **Qué debería hacer.** Un mensaje propio para `window`, `document`, `navigator` y el resto de
  globales del navegador: «``window`` exists only in the browser: give the signal a fixed value and
  set it in afterHydrate or an effect», y una línea más en la ficha.
- **Resuelto el 2026-11-28.** `FUD0907` tiene un mensaje propio para `window`, `document`, `navigator`,
  `localStorage` y el resto de globales del navegador, y la ficha lo cuenta.

## 95. La plantilla no trae `X-Content-Type-Options`, y HTTP Observatory la echa en falta

- **Qué pasó.** A petición de Pedro, con el tutorial `security-headers` (2026-11-26), se midió una
  app recién creada con `fudic new` con el escáner de
  [HTTP Observatory](https://developer.mozilla.org/en-US/observatory) (`@mdn/mdn-http-observatory`
  1.4.8). Su CLI no admite puertos, así que se llamó a sus tests desde un script, sobre la preview
  de Vite en HTTPS y HTTP/2 con un certificado de una CA local en la que Node confía, y un
  redirector de HTTP a HTTPS delante, como haría el hosting. Con `page.headers` tal cual:
  **105, A+**, con 9 de 10 tests. El que falla es
  `x-content-type-options-not-implemented` (−5). Con `X-Content-Type-Options: nosniff` añadido a
  `page.headers`: **110, A+**, 10 de 10.
- **Lo demás que dio**, sin restar:
  - CSP: `csp-implemented-with-unsafe-inline-in-style-src-only` (0). Sin el `'unsafe-inline'` de
    `style-src` sumaría +5, pero los componentes usan estilos en línea (lo dice «La CSP»).
  - HSTS: `hsts-implemented-max-age-at-least-six-months` (0). El +5 de `hsts-preloaded` solo llega
    con el dominio dado de alta en la lista de precarga.
  - `referrer-policy-private` (+5), `x-frame-options-implemented-via-csp` (+5, por
    `frame-ancestors`), `corp-not-implemented` (0), sin cookies ni CORS.
  - La redirección de HTTP a HTTPS (−20 sin ella) y HSTS (−20 por HTTP) son del hosting: ni
    `fudic preview` ni el servidor de Node redirigen, y `fudic preview` no sirve HTTPS (nº 27 de la
    CLI). Por HTTP, la misma app da 55, C.
- **El editor tampoco la conoce.** `X-Content-Type-Options` no está en `KNOWN` de
  `packages/config/src/headers/known.ts`: de ella solo se comprueba el nombre, y no se completa
  `nosniff`.
- **Qué debería hacer.** Que la plantilla de `page.headers` traiga `X-Content-Type-Options:
  nosniff`, y también `assets.headers` en `/**`: el navegador solo aplica `nosniff` a scripts y
  hojas de estilo, que no son páginas. Y una línea en `KNOWN` con su único valor.
- **Medido también en la web de Observatory** (algoritmo 6, más tests que el paquete), con el
  tutorial `observatory`: `fudic preview` detrás de un túnel rápido de Cloudflare, que pone el
  certificado y la redirección de HTTP a HTTPS. Sin tocar nada, **75, B**: falta HSTS. Con
  `serve.trustProxy`, **115, A+**, 11 de 12 (`coop-implemented-with-same-origin` suma +10). Con
  `nosniff`, **120, A+**, 12 de 12.
- **HSTS detrás de un proxy.** Cloudflare habla HTTP con el origen, y Fudic solo manda
  `Strict-Transport-Security` si la petición le llega por HTTPS (`packages/server/src/server.ts`,
  `protocol === 'https:'`). Detrás de cualquier proxy que termine el TLS (Cloudflare, un PaaS, un
  nginx) la cabecera no sale hasta activar `serve.trustProxy`, y nada lo avisa. «Las cabeceras»
  (`/docs/security/headers#hsts`) dice «Fudic solo la manda en las respuestas por HTTPS», y «Detrás
  de un proxy» (`/docs/security#proxy`) solo hablaba de `csrf`. Corregidas las dos el
  2026-11-26. Queda por decidir si Fudic debería avisar, por ejemplo en `fudic preview` o al
  arrancar el servidor, cuando llegan cabeceras de un proxy y `trustProxy` está apagado.
- **De paso.** Un `page.headers` con un error de valor (`FUD1543`) para `pnpm build` con el
  mensaje bueno, seguido de una docena de líneas de pila de `@fudic/vite`, Rolldown y Vite, igual
  que el `FUD1027` del nº 30 de la CLI.
- **En la web, el 2026-11-27.** `site`, `mcp` y `tutorials` llevan `X-Content-Type-Options: nosniff`
  en `page.headers` y en el bloque `/**` de `assets.headers`. Comprobado con `pnpm preview` desde
  `web/`: las páginas de las tres apps, el runtime de `/_fudic/`, las hojas, la fuente y los
  componentes lo llevan. `fudic-routes.json` no, porque sus cabeceras son de Fudic y no lee
  `assets.headers` (como el service worker); `nosniff` solo cuenta en scripts y hojas. Queda la
  plantilla de `fudic new` y la línea en `KNOWN` (con el resto de la CLI), y volver a medir con
  Observatory cuando Fudic sirva HTTPS en local (SDD-90).
- **Resuelto en config, cli y language-server el 2026-12-01.** `fudic new` escribe `X-Content-Type-Options: nosniff` en `page.headers` y en el `/**` de `assets.headers`; la cabecera está en `KNOWN` (el editor completa `nosniff`, da `FUD1543` con otro valor y su hover enlaza a MDN). Los `page.headers` y `assets.headers` de `tutorials/` la llevan, y el tutorial `observatory` ya no tiene el paso de añadirla: medido de nuevo, B+ (80) de entrada y A+ (120, 12 de 12) con `trustProxy`. Queda en vite la pila del «de paso», y la decisión del aviso de `trustProxy`.
- **La pila del «de paso», 2026-12-02.** No la escribe el plugin: es la de `vite build`, que imprime con `inspect` el error con el que Rolldown envuelve el del plugin, pila incluida. Desde el plugin no se puede quitar sin tocar `Error` de todo el proceso. Se va con un `fudic build` que diga el error él mismo (CLI-11), y se apunta allí. Queda la decisión del aviso de `trustProxy`.
- **El aviso, resuelto el 2026-12-09 (SDD-90).** La primera petición con `Forwarded` o `X-Forwarded-Proto` a un servidor con `trustProxy` apagado escribe `FUD1604`, una vez y en condicional, sin cambiar la respuesta. Detrás de `fudic preview --https` no sale, porque la CLI activa `trustProxy` en las apps. HSTS y el `103` se ven ya en local con `fudic preview --https`.

## 96. `Permissions-Policy` solo se comprueba por su sintaxis

- **Qué pasó.** En el mismo tutorial, `Permissions-Policy: camera=none, geolocation=()` no da
  ningún aviso ni en el editor ni en `fudic dev`, que la manda tal cual. La sintaxis es un
  diccionario estructurado válido, pero el estándar solo admite en la lista `*`, `self`, `src` o
  orígenes entre comillas, así que `none` no apaga la cámara. No se comprobó qué hace el navegador
  con ella. `camera 'none'` (la forma antigua de `Feature-Policy`) sí da `FUD1543`.
- **Por qué.** `permissionsPolicy` en `packages/config/src/headers/checks.ts` solo pasa cada
  miembro por una expresión regular de RFC 8941.
- **Cómo se resolvió en el tutorial.** El paso del error usa `camera 'none'`.
- **Qué debería hacer.** Comprobar también los valores de la lista, y proponer `camera=()` para
  `none`, que es lo que quiere decir quien lo escribe.
- **De paso.** Con un `FUD1543` en `page.headers`, `fudic dev` escribe el error pero sigue mandando
  el valor que no vale; `pnpm build` sí se para.
- **Resuelto en config el 2026-12-01.** Se comprueban también los miembros de la lista: solo `*`, `self`, `src` y orígenes entre comillas. `camera=none` es `FUD1543` con «expected camera=() to allow it nowhere». Queda en vite el «de paso»: con el servidor en marcha, `fudic dev` dice el error y sigue mandando el valor.
- **Resuelto en vite el 2026-12-02.** Mientras un `.headers` tiene un error, `fudic dev` sirve sin la línea del error (en `page.headers`, `sw.headers` y `assets.headers`), al arrancar y al guardar. El build sigue parándose.

## 97. Un `<script src>` en el cuerpo de una página sale sin nonce, y nadie avisa

- **Qué pasó.** Escribiendo el tutorial `csp` (2026-11-26): `<script type="module"
  src="/hello.js"></script>` al final de una página sale en `dist/index.html` sin `nonce`, mientras
  el mismo `<script>` en el `<head>` lo lleva. En `fudic preview`, Chrome lo bloquea: «Loading the
  script … violates the following Content Security Policy directive: "script-src 'nonce-…'
  'strict-dynamic' …"». Ni `pnpm build` ni el language server dicen nada.
- **Dónde lo dice la web.** «La CSP» (`/docs/security/csp#nonce`) solo habla del `<head>`: «Un
  `<script>` que escribas en el `<head>` de una página o de un layout recibe el nonce». Un
  `<script>` con cuerpo en la página sí da error (`FUD0161`).
- **Cómo se resolvió en el tutorial.** Se enseña tal cual, como un script sin nonce que el
  navegador bloquea, y se lleva al `<head>`.
- **Qué debería hacer.** El build «sabe qué mete en la página» y ya avisa de lo que la política
  bloquea (`FUD1545`): que avise también de un `<script src>` fuera del `<head>`, que no llevará
  nonce, con una acción que lo mueva al `<head>`. O que le ponga el nonce, como al del `<head>`.
- **Decidido el 2026-11-28.** Lleva el nonce siempre, esté donde esté: es una válvula de escape y
  cubre muchos casos.
- **Resuelto el 2026-11-28.** Un `<script>` de código en el cuerpo de una página o de un layout lleva el
  nonce de la respuesta, como en el `<head>`.
- **Vuelto a comprobar el 2026-12-09**, rehaciendo el tutorial `csp` para SDD-91. El script del cuerpo
  llevaba el nonce, pero el build no lo contaba entre lo que la política tiene que dejar pasar: sin
  `'nonce-{nonce}'` en `script-src`, `pnpm build` terminaba con solo el aviso `FUD1547`, y el
  navegador lo bloqueaba. Con el script en el `<head>`, `FUD1545` sí salía.
- **Resuelto el 2026-12-09.** Cada `<script>` del cuerpo de una ruta, de sus secciones y de su
  layout declara su necesidad (`a <script src> of the body`, o `a <script> of the body` en línea): el
  build y el editor dan `FUD1545` sin `'nonce-{nonce}'`, con la bombilla «Add 'nonce-{nonce}'».

## 98. `FUD1547` no ofrece quitar lo que debilita la política

- **Qué pasó.** En el mismo tutorial, `'unsafe-eval'` en `script-src` da `FUD1547` en el build y
  en el editor. La bombilla ofrece «Explain FUD1547», «Turn FUD1547 off in the project», «Silence
  FUD1547 in this file» y «Silence FUD1547 on this line», pero no quitar `'unsafe-eval'`. Para lo
  que sobra (`FUD1556`) la bombilla sí lo quita, y para el nonce que falta (`FUD1545`) lo añade.
- **Qué debería hacer.** Una acción «Remove 'unsafe-eval'» (y la de cada valor que da `FUD1547`),
  la primera de la lista, antes de las de silenciar.
- **De paso.** Sin `'nonce-{nonce}'`, el build da un solo `FUD1545` (el del `<script>` del
  `<head>`) y el editor dos (también el del registro del service worker). La Documentación dice que
  nombra lo que dejaría de cargar «como el runtime»; el mensaje no nombra el runtime.
- **Resuelto en language-server el 2026-12-01.** Sobre un valor, la bombilla de `FUD1547` empieza por «Remove 'unsafe-eval'» (o el valor que sea); sobre una directiva que falta no hay nada que quitar. Queda el «de paso» (un `FUD1545` en el build y dos en el editor, y el mensaje que no nombra el runtime).
- **Resuelto el 2026-12-01.** El «de paso» estaba en el build: calculaba un `FUD1545` por pieza, pero el reporter los daba por repetidos al caer todos sobre la misma directiva. Ahora los dice todos, como el editor, y uno de ellos nombra el runtime («script-src blocks the runtime and its preloads»).
- **Vuelto a comprobar (tutorial `csp`, 2026-12-09).** La acción está, pero no la primera. Con
  `'unsafe-eval'` en `script-src`, el language server responde, en este orden, «Explain FUD1547»,
  «Turn FUD1547 off in the project», «Silence FUD1547 in this file», «Silence FUD1547 on this line»
  y «Remove 'unsafe-eval'», sin `isPreferred`. En un `.fud`, «Use textContent» de `FUD1555` sale
  con `isPreferred: true`. Igual con `FUD1545`: «Explain FUD1545» va antes de «Add 'nonce-{nonce}'».
- **Resuelto el 2026-12-09.** Volar invertía la lista de bombillas al quitar los títulos repetidos
  (su `dedupe` la recorre al revés), y lo que cada servicio escribía primero llegaba el último. El
  servidor le entrega cada lista al revés y llega en su orden; además «Add …», «Remove …» y
  «Change to …» de un `.headers` van con `isPreferred`.

## 99. `FUD1555` no ofrece explicarse ni arreglarse

- **Qué pasó.** Escribiendo el tutorial `trusted-types` (2026-11-26): `box.innerHTML = message` en
  el `@code` de un componente da `FUD1555` en el editor y en `pnpm build`, y en `fudic preview`
  Chrome lo bloquea («This document requires 'TrustedHTML' assignment»). La bombilla solo ofrece
  «Turn FUD1555 off in the project», «Silence FUD1555 in this file» y «Silence FUD1555 on this
  line»: ni «Explain FUD1555», que traen los demás códigos del tutorial (`FUD1543`, `FUD1545`,
  `FUD1547`, `FUD1140`), aunque `FUD1555.md` existe, ni una acción que cambie `innerHTML` por
  `textContent`, que es la salida más habitual según «HTML seguro».
- **Qué debería hacer.** Ofrecer «Explain FUD1555» como los demás, y «Use textContent» la
  primera, antes de las de silenciar.
- **De paso.** `signal(trustedHtml(""))` en un componente da `FUD1140` («`trustedHtml(…)` does not
  port»), mientras `const message = trustedHtml("…")` compila. El tutorial usa la constante y un
  signal booleano.
- **Resuelto en language-server el 2026-12-01.** La bombilla de un `FUD1555` en un `.fud` empieza por «Use textContent» (sobre una asignación a `innerHTML`) y trae «Explain FUD1555»; ahora todo código que se ve en un `.fud` ofrece «Explain», también los del pase tipado, Baseline y Trusted Types. Queda en compiler el `FUD1140` de `signal(trustedHtml(""))`.
- **Resuelto en compiler el 2026-12-01.** `signal(trustedHtml("…"))` y `signal(trustedUrl(…))` compilan, como la constante: la marca porta y lo que marca se juzga.

## 100. Un `baseline` mal escrito trae además un `FUD0726` falso

- **Qué pasó.** Escribiendo el tutorial `baseline` (2026-11-26): con
  `"baseline": { "target": "2024", "allow": ["starting-style"] }` (el año entre comillas),
  `pnpm build` da el `FUD0725` que toca («"target": "2024" is not "widely", "newly" or a year from
  2015 to 2026»), pero también `FUD0726`: «sw.json is present, so fudic.json must declare an
  "id"». El `id` está en la primera línea de `fudic.json`. Un campo inválido invalida el fichero
  entero, y la comprobación de `sw.json` lo lee como si no tuviera `id`. Antes de fallar, el build
  pinta además un `FUD1524` con «Baseline (widely available)», el nivel por defecto.
- **Cómo se resolvió en el tutorial.** El tutorial pide escribir el año como número, sin comillas.
- **Qué debería hacer.** Con `fudic.json` inválido, dar solo el error de lo que falla y no seguir
  con comprobaciones que dependen de él. Y aceptar `"2024"` como año, o decir en `FUD0725` que va
  sin comillas.
- **Resuelto el 2026-12-01.** Decidido: el año va sin comillas, y `FUD0725` lo dice («"2024" is a string: write the year without quotes, 2024»). Con `fudic.json` inválido el build da solo ese error: `FUD0726` no sale (el `id` no falta, no se leyó) y el typecheck no arranca, así que no hay `FUD1524` contra el nivel por defecto.

## 101. Con el MCP, un componente puede nacer sin el prefijo y un test cambiar sin que nadie avise

- **Qué pasó.** Escribiendo el tutorial `mcp` (2026-11-26), con Claude Code (Sonnet) en un
  proyecto recién creado con prefijo `myapp`:
  - **Sin prefijo.** El modelo llamó a `fudic_generate { kind: "component", name: "stock-status" }`
    y el componente nació como `<stock-status>`, no `<myapp-stock-status>`: un nombre con guion se
    usa tal cual, como en `fudic g component`. Ni la respuesta ni `fudic_check` lo señalan, y la
    guía (`components`) no le dice al modelo que pase el nombre sin prefijo.
  - **Un test cambiado en la fase de vista.** Con la vista escrita, los dos tests fallaban porque
    leían `t.host.textContent` (el texto del shadow root no está ahí). El modelo cambió el test a
    `t.root` por su cuenta y siguió; solo lo explicó cuando la persona se lo pidió. El `.fudlog`
    apunta los tests con un hash nuevo, pero `fudic_test` y `fudic_status` no dicen que un test
    cambió en `view`, que es justo lo que la fase prohíbe.
- **Cómo se resolvió en el tutorial.** Se cuenta la ejecución como fue: la persona le pide que no
  cambie el test sin preguntar, el modelo explica el fallo y la persona acepta el cambio.
- **Qué debería hacer.** Que `fudic_generate` avise (o pregunte) cuando un nombre con guion no
  empieza por el prefijo del proyecto. Y que, en la fase `view`, una ejecución de tests con los
  ficheros de test cambiados desde el rojo responda un diagnóstico y un `next` que pida enseñar el
  cambio a la persona.
- **Resuelto el 2026-12-03.** `fudic_generate` de un componente con guion y sin el prefijo del proyecto responde `FUD1412` sin escribir nada: el nombre con el prefijo, o `tag: true` si la persona pidió ese tag. Cada línea `tests` del `.fudlog` guarda el hash de su `.test.ts` (`@fudic/history`); una ejecución de una pieza que ya pasó de `red` con el test distinto al de la anterior responde `FUD1413` y un `next` que pide enseñar el cambio a la persona.

## 102. `visit` lanza con una URL que no existe, en vez de pintar el 404

- **Qué pasó.** Escribiendo el tutorial `page-tests` (2026-11-26): en una app de `fudic new`,
  `await visit('/nope')` lanza `visit('/nope'): no route matches /nope`
  (`packages/testing/src/visit.ts:73`). En `fudic dev`, la misma URL responde `404` con la página de
  error. Un `load` que lanza `notFound()` sí sale como `404` en `visit`; una URL sin ruta, no.
- **Cómo se resolvió en el tutorial.** No prueba el 404 de una URL que no existe.
- **Qué debería hacer.** Que `visit` responda como `fudic dev`: `status` 404 y el `_error.fud` del
  proyecto, para que la página de error de «no encontrado» se pueda probar.
- **Resuelto el 2026-12-01.** Una URL sin ruta da `status` 404 con el `_error.fud` del proyecto, o
  con la página mínima de `fudic dev` si no tiene.

## 103. Las búsquedas de un test no traen `getAll…`, y `data` de `visit` no está tipado

- **Qué pasó.** Escribiendo el tutorial `load-tests` (2026-11-26), en una app de `fudic new`:
  - `page.getAllByRole('listitem')` da `TypeError: page.getAllByRole is not a function`. Las
    búsquedas de `mount` y `visit` (`packages/testing/src/queries.ts:18-25`) son `getByRole`,
    `getByLabelText`, `getByText`, `queryByRole` y `query`, todas de un elemento. Quien viene de
    Testing Library espera `getAllByRole` y `queryAll…`.
  - `visit('/books', { data: { bookz: [] } })` pasa `tsc --noEmit` sin error: `data` no tiene el tipo
    de lo que devuelve el `load` de la ruta.
- **Cómo se resolvió en el tutorial.** Cuenta los `<li>` con `page.document.querySelectorAll('li')` y
  no dice nada del tipo de `data`.
- **Qué debería hacer.** Añadir `getAllByRole` (y su `queryAll`), y tipar `data` con el `load` de la
  ruta, como ya se tipan los fixtures.
- **Resuelto el 2026-12-01.** Hay `getAll…` y `queryAll…` de rol, etiqueta y texto, y `queryAll`
  con un selector. El `.d.ts` de cada ruta con `load` añade su patrón a `FudicRouteData`, y `visit`
  tipa `data` con la ruta a la que llega la URL: `{ bookz: [] }` es un error de tipos.

## 104. Una regla `runs remote` no se puede probar con el formulario solo

- **Qué pasó.** Escribiendo el tutorial `form-tests` (2026-11-26), con un formulario de
  `src/forms/signup.fudapi` que usa una regla `alias-taken` declarada `runs remote`:
  - `await signupForm.$validate()` en un test devuelve `true` con un alias ocupado: la regla no se
    ejecuta y no avisa.
  - `await signupForm.$validate({ server: true })` lanza «alias-taken of rules/aliases has
    middlewares and nothing runs them: it runs on the server, through @fudic/http»
    (`packages/forms/src/contract/rule.ts:155`).
  - En una página con `visit`, escribir el alias, salir del campo y enviar el formulario sin función
    de servidor tampoco la ejecuta: el error se queda vacío. En el navegador sí pregunta mientras se
    escribe (comprobado en `custom-rules`).
- **Cómo se resolvió en el tutorial.** El formulario se envía a una función `post signup` con
  `form signupForm`. Al enviarlo con `page.submit()`, el servidor ejecuta la regla y el test lee su
  texto con `page.errorOf('Alias')`.
- **Qué debería hacer.** Que `$validate({ server: true })` en un test pregunte al servidor en memoria,
  como hace el navegador, o que una regla remota que no se puede ejecutar lo diga en vez de pasar.
- **Decidido el 2026-12-01.** En un test, `$validate({ server: true })` pregunta al servidor en memoria, como hace el navegador.
- **Resuelto el 2026-12-01.** El entorno de `@fudic/testing` instala al arrancar el ejecutor de cadenas que el servidor instala antes de validar, y `$validate({ server: true })` ejecuta la regla remota en memoria, con su texto.
- **Vuelto a comprobar (tutorial `custom-rules`), el 2026-12-10.** El tercer punto sigue igual. En
  una página con `visit`, con la regla `alias-taken` (`runs remote`, un `check` que tarda 1 s),
  escribir `ada` en Alias, salir del campo y esperar 1,9 s deja `errorOf('Alias')` en `null`, y
  `page.submit()` tampoco la ejecuta. El servidor sí responde: la misma regla con `use json`,
  pedida con `curl` a `fudic dev`, da `{"ok":false,"fails":"alias-taken"}` al segundo. El tutorial
  no escribe tests, así que no le afecta.
- **Resuelto del todo el 2026-12-10.** En un test, servidor y navegador son un mismo proceso y cada
  módulo es la variante del servidor, donde la regla remota se marcaba «solo servidor» y la
  validación del navegador se la saltaba. `@fudic/testing` enciende ahora `askRemoteRulesHere()`
  de `@fudic/forms` antes de importar los formularios: la regla se ejecuta en memoria al escribir,
  al salir del campo y al enviar, con su texto (`packages/testing/test/app/held.test.ts`).

## 105. El primer `fudic spec` de un proyecto nuevo acaba en error

- **Qué pasó.** Escribiendo el tutorial `custom-terms` (2026-11-26): `fudic new`, `fudic g component
  counter` y un criterio con tres `click role:button/"+1"`. El primer `fudic spec` da:
  ```
    ! adds-three  6073 ms
        when the user clicks role:button/"+1"
          error: page.waitForFunction: Timeout 5000ms exceeded.
        page error: Failed to fetch dynamically imported module: http://127.0.0.1:61374/@fudic/h/myapp-counter.js
  ```
  El segundo, sin tocar nada, pasa. Borrando `node_modules/.vite` vuelve a fallar la primera vez,
  tres de tres: parece Vite optimizando dependencias a mitad de la ejecución.
- **Cómo se resolvió en el tutorial.** Una frase avisa de que la primera ejecución puede acabar así y
  de que basta con repetirla.
- **Vuelto a comprobar** con el tutorial `history` (2026-11-26): los dos criterios del contador
  acaban en `!` la primera vez y pasan la segunda.
- **Qué debería hacer.** Que `fudic spec` optimice las dependencias antes de abrir el navegador, o
  que reintente el criterio cuando lo que falla es la carga de un módulo.
- **Resuelto el 2026-12-01.** Un criterio que acaba en error porque un módulo no cargó se ejecuta una
  vez más, y cuenta el segundo resultado. Comprobado con un proyecto instalado desde el registro local
  y `node_modules/.vite` borrado: tres de tres en verde a la primera. El tutorial ya no avisa.

## 106. `visit` con `data` da 500 si la página tiene un campo `later`

- **Qué pasó.** Escribiendo el paso 5 de `load-tests` (2026-11-26). Con un `load ssr` que tiene
  `books Book[]` y `bestseller str later`, `visit('/books', { data: { books: […], bestseller:
  Promise.resolve('Emma') } })` responde `500 Internal Server Error`, y con `bestseller: 'Emma'`
  también. Sin el campo `later`, el mismo `data` pinta la página.
- **Cómo se resolvió en el tutorial.** El dato tardío va en una página aparte (`/week`), probada con
  `visit` y el servicio simulado; el test con `data` se queda en `/books`, que no tiene `later`.
- **Qué debería hacer.** Aceptar en `data` un campo `later` como valor o como promesa, igual que lo
  devuelve el handler.
- **Resuelto el 2026-12-01.** `data` llega a `load` por el mismo camino que los datos de un fixture,
  y un campo `later` vale como valor o como promesa. De paso, el banco ya no convierte en `{}` una
  promesa o una fecha de los datos de un fixture.

## 107. Ninguna respuesta da un `304`: no hay `ETag` ni `If-None-Match` — Resuelto el 2026-12-09

- **Qué pasó.** Lo señaló Pedro (2026-11-27), a raíz de la compresión (nº 1). Una página estática
  (prerenderizada) se vuelve a mandar entera en cada visita: ni `@fudic/server` ni la preview de
  `@fudic/vite` ni el proxy de `fudic preview` escriben `ETag` o `Last-Modified`, ni responden
  `304 Not Modified` a un `If-None-Match`. Buscado en `packages/server/src`, `packages/vite/src` y
  `packages/cli/src/serve`: no aparecen ni `etag` ni `if-none-match` ni `304`.
- **La complicación.** Cada página lleva el nonce de la CSP, distinto en cada respuesta. Un `ETag`
  calculado sobre el HTML tal cual sale cambiaría siempre y nunca daría un `304`. Hay que
  calcularlo sobre el HTML sin el nonce (el del build, con su marcador) y, en el `304`, mandar la
  CSP con un nonce que case con el HTML que el navegador ya tiene, o decidir otro esquema.
- **Qué debería hacer.** Dar un `ETag` a las páginas estáticas, calculado sin el nonce, y
  responder `304` cuando coincide, sin romper la CSP. Queda por comprobar qué hacen los ficheros
  estáticos que salen con `no-cache` en el servidor de Node.
- **Resuelto el 2026-12-09.** Con SDD-91, una página prerenderizada sale igual en cada visita: sin
  nonce, con el hash de cada script y cada `<style>` en la CSP donde `page.headers` dice
  `'nonce-{nonce}'`, y con `ETag`; a un `If-None-Match` que coincide, `304`. El script del runtime se
  carga con uno corto en línea que lo crea, porque con `'strict-dynamic'` solo así se ejecuta lo que
  importa. Los ficheros estáticos de Node llevan `ETag` y `Last-Modified`, y también dan `304`.
  Probado en Chrome, Edge y Firefox, y con las tres apps de `web/` en `fudic preview`.

## 108. La guía y el favicon no tienen marcador en el layout, y la guía no puede ir en línea — Resuelto el 2026-12-02

- **Qué pasó.** Lo propuso Pedro (2026-11-27), al pasar la guía a `@fudic/guide`. Hoy la guía se
  enlaza sola por ser una dependencia, y el favicon solo puede venir de su campo `guide.icon`:
  una app que use `@fudic/guide` lleva el logo de Fudic y no tiene dónde poner el suyo.
- **La guía es una hoja por página.** El build recorta la guía a lo que usa cada página: el
  `dist/assets` de `web/apps/site` tiene 19 `guide-*.css` distintos. Ninguna se comparte entre
  páginas, así que enlazarla no aporta caché: solo una petición más en el camino crítico y el
  riesgo de FOUC. Con el `304` de las páginas estáticas (nº 107), una página que no cambió
  tampoco vuelve a bajar su CSS en línea, que es el mismo efecto que la caché.
- **El favicon sí se comparte**: es el mismo en todas las páginas y debe seguir siendo un
  fichero, con su caché.
- **Qué debería hacer.** Marcadores en el layout, como `<script src="fudic:runtime">` (que ya
  tiene `?inline`): `<link rel="stylesheet" href="fudic:guide">`, con `fudic:guide?inline`, y
  `<link rel="icon" href="fudic:favicon">`, que la app pueda cambiar por el suyo. Y resolver un
  `href` con nombre de paquete en cualquier `<link>` (nº 3), para apuntar a un favicon o una
  fuente de una librería. Toca el compilador y el plugin de Vite: va con un SDD propio.
- **Resuelto el 2026-12-02.** Con SDD-89, `fudic:css` en el `<head>` del layout junta la guía y todas las hojas de la página, podadas, en una sola hoja: enlazada, o en un `<style>` con nonce con `fudic:css?inline`. El favicon y el manifest se escriben con un `<link>` normal, sin marcador. fudic.dev ya va así.

## 109. Un emisor dentro de otro componente no levanta a sus receptores del bus

- **Qué pasó.** Al probar el nº 10 sobre el tutorial `event-bus`, con `<myapp-product>` dentro de
  un `<myapp-shelf>`: el clic en «Add to cart» levanta la estantería y su subárbol, pero el
  carrito, que escucha `bus:cart-add`, no se descarga y su contador no sube. El mapa `fud-bus`
  era correcto (`{"myapp-product":["myapp-cart"]}`): el runtime solo miraba los receptores del
  componente que recibe el clic, no los de los emisores de su subárbol.
- **Qué debería hacer.** Levantar antes del clic los receptores de todo el subárbol (`fud-tree`)
  que va a levantar la cascada.
- **Resuelto el 2026-11-30.** `preHydrateBus` reúne los receptores del componente y de todos los de
  su subárbol, y deja a la cascada los que ya están dentro.

## 110. La vista de un `task` no se repinta con `progress()` ni con un `error()` en cola

- **Qué pasó.** Probando el nº 39 (2026-12-01): una ruta con `job = task(slow)`, donde `slow`
  avisa con `onProgress` cinco veces, y un `@if (job.progress() !== null)` con un `<progress>`.
  La barra no aparece nunca: la vista pasa de `idle` a `pending` y a `done` sin pintarla.
- **Por qué.** `watchTasks` (`packages/compiler/src/emit/client.ts`) suscribe la vista solo a
  `value()` y `state()`, y da por hecho que lo demás se mueve con `state()`. `progress()` cambia
  sola durante la llamada, y en modo `queue` una llamada que falla con otra detrás escribe su
  `error()` sin que `state()` deje de ser `pending`.
- **Qué debería hacer.** Suscribirse también a `error()` y `progress()`.
- **Resuelto el 2026-12-01.** La vista se suscribe a `value()`, `state()`, `error()` y
  `progress()` de cada `task`.

## 111. `examples/basic` no compila: dos componentes tienen encabezados dentro

- **Qué pasó.** Probando el nº 40 con los e2e de `/raw` (2026-12-01): `vite build` en
  `examples/basic` falla con dos `FUD1445`, que ese proyecto sube a error
  (`"diagnostics": { "warnings": "error" }`): el `<h2>` de `src/components/app-card.fud:45` y el
  `<h3>` de `src/components/di-owner.fud:35`. Como `pnpm build` construye los ejemplos, el build
  del repo entero falla, y los e2e corren contra un `dist` viejo sin avisar.
- **Qué debería hacer.** Llevar los dos encabezados al light DOM: un `<slot name="title">` en el
  componente y el `<h2 slot="title">` (o `<h3>`) en cada página que lo usa (`index.fud`,
  `blog/index.fud`, `vista.fud` y `di.fud`).
- **Vuelto a comprobar** al cerrar `@fudic/workbench` (2026-12-01): por el mismo `FUD1445`, la página
  de cada criterio de `app-card` responde `500`, y fallan seis tests del workbench que ejecutan el
  ejemplo: tres de `test/browser/example.test.ts`, dos de `test/browser/example-green.test.ts` y uno
  de `test/browser/run.test.ts`. Tras arreglar el 111 hay que volver a pasarlos.
- **Resuelto el 2026-12-04.** `app-card` y `di-owner` reciben el encabezado por
  `<slot name="heading">`, y cada página lo escribe al nivel que le toca (`<h2>` en `index.fud`,
  `blog/index.fud` y `di.fud`; `<h3>` en `vista.fud`). El fixture y los tests de `app-card` lo
  pasan en `$content`. Con el ejemplo compilando volvieron a correr tests que llevaban días sin
  hacerlo, y tres estaban mal: `create-equivalence.test.ts` leía lo pintado después del segundo
  `mount`, que lo desmonta; `usuarios.test.ts` no pasaba `tsc` por el tipo de las opciones de
  `visit`; y el test del binario del workbench se quedaba sin tiempo con los 29 criterios del
  ejemplo (de 120 s a 300 s). Los seis tests del workbench pasan.

## 112. El ejemplo de `shadowOf` del tema «testing» de la guía del MCP falla

- **Qué pasó.** Arreglando el 12 (2026-12-01), al pasar `test/guide-examples.test.ts` de
  `@fudic/mcp`: «the unit tests the testing topic shows pass» falla, con o sin los cambios de ese
  arreglo. El test de `app-button` que enseña el tema (`packages/mcp/guide/testing.md:170` y
  `packages/mcp/guide/es/testing.md:170`) espera `adoptedStyleSheets: ['base', 'self']` y el
  componente adopta solo `['self']`, tanto `via: 'ssr'` como `via: 'client'`.
- **Qué debería hacer.** Averiguar cuál de los dos está mal: si un componente sin la guía ya no
  adopta `base`, corregir el ejemplo en las dos guías; si debería adoptarla, es del runtime.
- **Resuelto el 2026-12-03.** No estaba mal ninguno de los dos: el `node_modules` de los tests del
  MCP no tenía `@fudic/guide`, que es de donde viene `base`. Con la guía instalada (114), el
  componente adopta `['base', 'self']` y el ejemplo pasa tal como está.

## 113. Con un error en un `.headers`, `fudic dev` no arranca y vuelca el error como objeto

- **Qué pasó.** Arreglando el 96 (2026-12-01), con `Permissions-Policy: camera=none` en
  `page.headers` antes de arrancar, `fudic dev` dice «error when starting dev server:» y vuelca el
  objeto entero del error: `[Error: page.headers:18:21 - error FUD1543: …] { id: '…', loc: { file,
  line, column }, frame: '…', fudic: { diagnostics: [ [Object] ] }, plugin: 'fudic' }`. El mismo
  error escrito con el servidor en marcha sale en dos líneas limpias y el servidor sigue.
- **Qué debería hacer.** Arrancar igual en los dos casos: o no arranca y lo dice en sus dos líneas,
  o arranca y lo dice como al guardar. Hoy el mismo fichero da dos comportamientos según cuándo se
  escriba.
- **Resuelto el 2026-12-02.** `fudic dev` arranca igual en los dos casos: dice el error en sus dos líneas, como al guardar, y sigue. Lo mismo con un `sw.json` que no se lee.

## 114. Doce tests de `@fudic/mcp` fallan, y el MCP no carga el server root desde `c:\`

- **Qué pasó.** Al pasar la suite del MCP por el CLI-38 (2026-12-03), doce tests fallaban también
  en `HEAD`:
  - `guide-examples.test.ts` (nueve tests): el `node_modules` que comparten las apps de los tests no
    tenía `@fudic/guide`, que `fudic new` pone en toda app desde el SDD-79. Sin la guía nada nombra
    la fuente, y el `@font-face` de `src/brand/fonts.css` salía como CSS muerto (`FUD0852`). Al
    instalarla, el ejemplo del contador del tema «testing» avisa `FUD1440` (pinta `<button>` y
    `<output>` sin adoptar sus hojas), y `html-css` ya no da `FUD0742` porque `fudic new` escribe un
    componente desde el CLI-33.
  - `file-tools.test.ts`: la app de los tests trae el contador de la página de bienvenida (CLI-33).
  - `look.test.ts`: la foto real pedía el caso `minima`, y el fixture de `examples/basic` los nombra
    en inglés desde `27e77471`.
  - Desde `c:\` (como abre la carpeta VS Code), además: `bin.test.ts` agota su tiempo porque el
    `vi.mock` no alcanza el módulo, y `preview-e2e.test.ts` falla porque el plugin no reconoce el id
    del server root cuando la unidad le llega en otra caja (`/@id/c:/…/fudic-root.server.js`). Esto
    último le pasa a cualquier usuario cuya carpeta se abra como `c:\`.
- **Resuelto el 2026-12-03.** `@fudic/guide` es devDependency del MCP; el contador de la guía adopta
  `button output` (en las dos guías); los tests del MCP crean la app con `--bare`; la foto real pide
  `minimal`; la raíz de Vitest del MCP es la ruta real de su carpeta; y el plugin compara el id de
  cada root sin distinguir la caja de la unidad y lo devuelve escrito como el `root` del proyecto.
  No toca ninguno de los hallazgos del MCP (47, 48, 49, 101, 112): el test del 112 pasa al tener la
  guía instalada, y queda resuelto con él.

## 115. Diez tests de `plugin.test.ts` de `@fudic/vite` fallan desde `c:\`

- **Qué pasó.** Comprobando el 114 (2026-12-03): con la carpeta abierta como `c:\`, fallan diez
  tests de `packages/vite/test/plugin.test.ts`, los del typecheck (SDD-35 §4.4, BUG-51) y «warns
  route diagnostics». Desde `C:\` pasan los 46. Ya fallaban antes del 114.
- **Qué debería hacer.** Pasar igual con la unidad en cualquier caja, como la CLI (CLI-40) y el MCP
  (114).
- **Resuelto el 2026-12-03.** Eran los `vi.mock` del typecheck: desde `c:\` no alcanzaban el módulo
  y corría el de verdad. La raíz de Vitest de `@fudic/vite` es la ruta real de su carpeta, como en
  la CLI y el MCP.

## 116. Tres ficheros de i18n de `@fudic/vite` fallan en la suite completa y pasan solos

- **Qué pasó.** Cerrando el 115 (2026-12-03): con la suite entera de `@fudic/vite`, fallan
  `i18n-build.test.ts` (`FUD0620: paths of routes/blog/[slug] has no implementation in src/server`),
  `i18n-fudapi-build.test.ts` (`/es answered 404`) e `i18n-serve.test.ts` («the data stream ended
  before its first frame»). Solos, pasan los tres. Fallan igual antes del 114 y del 115.
- **Qué debería hacer.** Pasar también dentro de la suite.
- **Resuelto el 2026-12-04.** Ya no falla: la suite entera de `@fudic/vite` pasa dos veces seguidas, con `vitest run` y con cobertura (154 ficheros, 1579 tests). Tampoco falla reconstruyendo `@fudic/i18n` y `@fudic/http` mientras corren los tres, que era la sospecha. No se sabe qué cambio entre el 3 y el 4 de diciembre lo arregló.

## 117. Dos tutoriales citan la salida de antes de `fudic new` y `fudic g app`

- **Qué pasó.** Al arreglar los CLI-3 y CLI-4 (2026-12-03), la salida que copian dos tutoriales ya
  no es la que imprime la CLI:
  - `web/apps/tutorials/src/routes/security-headers.fud:62` y `tutorials/security-headers/page.headers`:
    la primera línea de `page.headers` dice «what the Service Worker paints»; una app sin Service
    Worker la escribe ahora «The headers of every page, as the server sends them.».
  - `web/apps/tutorials/src/routes/workspace.fud:167` y `:189`: `pnpm dev`, donde `fudic g app` y
    `fudic new --workspace` dicen ahora `fudic dev`.
- **Qué debería hacer.** Rehacer esos pasos con la CLI de ahora cuando se retomen los tutoriales
  (están en pausa).
- **Resuelto en `security-headers` el 2026-12-04.** La página y su solución citan la primera línea de ahora, y las 73 soluciones sin `sw.json` también.
- **Vuelto a comprobar el 2026-12-04.** `workspace` está más desfasado de lo que dice arriba: `fudic new --workspace` crea `libs/brand` y no `libs/guide`, y su salida y la de `fudic g lib` son otras. Hay que rehacer el tutorial con la skill `tutorial-web`. Queda eso.
- **Resuelto el 2026-12-04.** `workspace` rehecho con la CLI de ahora, cada salida de una ejecución real: `libs/brand` en lugar de `libs/guide`, la portada de bienvenida sustituida y su `web-counter` borrado, `fudic test --project ui`, `fudic dev` y `fudic build`. Su solución, en `tutorials/workspace/`. Al rehacerlo salió el 127.

## 118. El `next` del MCP retrocede de fase y no deja elegir pieza

- **Qué pasó.** Pruebas del MCP con Claude Code (`apptest`, 2026-11-05) y opiniones de Claude (chat)
  y Grok sobre el MCP, revisadas contra el código el 2026-12-03:
  - **Documentar devuelve la pieza a `red`.** Añadir solo JSDoc al `.fud`, que es lo que pide la
    fase `document`, deja tests y criterios en `stale`, y una ejecución `stale` no cuenta para `red`
    (`packages/mcp/src/phases.ts`): `next` pide que tests ya en verde fallen y que «no se escriba la
    vista todavía». Volver a ejecutarlos lo arregla. Siempre pasa, porque la fase obliga a tocar el
    `.fud`.
  - **El orden de la aprobación no es el mismo en dos sitios.** `fudic_status`
    (`src/status.ts:116`): «Propose them, wait for their approval, then write…»; la guía
    `workflow` (paso 1.3): escribirlo, enseñarlo y esperar.
  - **`fudic_spec_run` sin aprobación responde `next: null`.** Con `approval: "none"` se ejecuta y se
    apunta en el `.fudlog` sin recordar que falta la aprobación.
  - **`next` es una orden sobre la primera pieza abierta.** Si la persona trabaja en otra, `next`
    sigue mandando a la más antigua (Claude: la spec de `app-button` en una tarea que era otra).
    `fudic_status` no admite ninguna entrada para decir en qué pieza se está.
  - **`fudic_record` solo responde `recorded`.** No da la fase ni la aprobación nuevas, y el agente
    llama a `fudic_status` después de cada `record`.
- **Qué debería hacer.** Que una ejecución `stale` cuya última fue `pass` pida volver a ejecutar, no
  retroceder a `red` (y decidir si el hash ignora los comentarios del `.fud`); un solo orden de la
  aprobación, con las mismas palabras; que el `next` de una ejecución sin aprobación lo recuerde;
  que `fudic_status` acepte la pieza en la que se trabaja y el `next` la respete; y que `record`
  devuelva el estado de la pieza.
- **Resuelto el 2026-12-03.** Una ejecución que se queda `stale` conserva lo que alcanzó desde la última aprobación: documentar deja la pieza en `view`, y el `next` pide volver a ejecutar lo que estaba en verde. El hash sigue con los comentarios: volver a ejecutar es barato. `fudic_status` y la guía dicen el mismo orden (escribir, enseñar, esperar). Tras una ejecución, el `next` sale de la fase de la pieza ya guardada: sin aprobación lo recuerda, en `view` nombra lo que no pasa (tests o criterios) y en verde da la fase siguiente. `fudic_status { piece }` centra el `next` en esa pieza, y todo `next` lista las otras abiertas. `fudic_record` responde `state` (fase, aprobación, aspecto) y el paso siguiente.

## 119. Las guías del MCP: tamaño, secciones y ejemplos que no cuadran

- **Qué pasó.** Las mismas pruebas (2026-11-05) y Claude (chat), revisado el 2026-12-03:
  - **Pesan mucho y no se piden por partes.** Hoy son 173 KB en inglés (`packages/mcp/guide/*.md`),
    unos 43 000 tokens; el 5 de noviembre eran 124 KB. Un componente sin servidor necesita siete
    guías. Se repiten entre sí: `app-card` en `overview`, `components` y `html-css`; la tabla
    `.fudspec` frente a tests en `workflow`, `fudspec` y `testing`. `fudic_guide` solo acepta un
    tema entero o un código.
  - **El primer ejemplo de `fudspec` usa un término del proyecto** (`has-class`, línea 165) que se
    define 320 líneas más abajo. Copiado, da `FUD0940`.
  - **`fudapi` pone el componente sin carpeta** (`src/components/app-hello.fudapi`,
    `fudic:components/app-hello`, líneas 422-429); `testing` y lo que crea `fudic_generate` usan
    `app-hello/app-hello`.
  - **`title=@x` y `title="@x"`.** `components` (tabla *Instead of…*) usa una forma y `html-css`
    la otra, sin decir si son lo mismo.
  - **`fudic_write` en la guía `workflow`** (línea 188), y el servidor local no la expone: solo
    existe con `--http`.
  - **Un botón de enviar dentro del shadow root.** `components` no dice cómo un
    `<button type="submit">` del componente envía el `<form>` de la página.
  - **Falta la tabla *Instead of…* para Razor y Blazor.** La sintaxis es Razor y el modelo la
    completa de memoria donde Fudic se aparta: `var x in`, `@onclick=`, `@bind-`, `[Parameter]`,
    `@Html.Raw`, `@layout`, `@inject`, condiciones truthy. La tabla completa está en las notas de
    las pruebas (`guias.md`, G-08).
- **Qué debería hacer.** Pedir una sección (acordado el 2026-12-03):
  - `topic: "components#events"` devuelve solo esa sección; el nombre sale del título del `##`, en
    minúsculas y con guiones.
  - `topic: "components"` sigue devolviendo la guía entera, y cada respuesta añade `sections`: el
    nombre y una línea de cada una. Las instrucciones y `overview` dicen que se pida la sección.
  - Una sección que no existe es un diagnóstico con las que hay, como `FUD1403` con un tema.
  - Cada sección se entiende sola (nada de «el ejemplo de arriba»), y se quita lo repetido entre
    guías. `workflow`, con cuatro secciones largas, se corta también por sus `###`.
  - Una sección nombra sus relacionadas, como `related` con los temas, para que el modelo no
    escriba de memoria lo que no ha leído.

  Y además: los ejemplos, coherentes entre guías y válidos al
  copiarlos; `fudic_write` nombrada solo donde existe; un ejemplo de botón de enviar; y la tabla de
  Razor/Blazor en `components` y `pages`, con diagnósticos propios para `@onclick=`, `@bind-` y
  `var x in`.
- **Resuelto el 2026-12-03.** `fudic_guide { topic: "components#events" }` devuelve solo esa sección (las de `##` y las de `###`); el tema entero sigue igual y toda respuesta lista `sections`, con el nombre y la primera frase de cada una; una sección que no existe es `FUD1403` con las que hay; leer una sección cuenta como leer su tema. Las instrucciones, la herramienta y `overview` dicen que se pida la sección. Las referencias «arriba» y «abajo» pasan a nombrar la sección (`pages#calling-the-server-task`), que va en `related`; la tabla `.fudspec`/tests queda solo en `testing#which-goes-where`. El ejemplo de `app-card` sigue en `overview` y en `components`: cada tema se compila solo, y un modelo lee secciones. Sin `has-class` en el primer ejemplo; `app-hello` con su carpeta; `title=@x` en todas partes, y `html-css` dice que `title="@x"` es lo mismo; `fudic_write` solo por HTTP; un botón que envía el formulario de la página (`requestSubmit()`); y las tablas de Razor y Blazor en `components` y `pages`. En el compilador, `@onclick` es `FUD0100`, `@bind-…` es `FUD0101` y `@foreach (var x in xs)` es `FUD0544` (antes compilaba sin avisar y recorría claves).

## 120. Tests y criterios desde el MCP: slots, línea del fallo y capturas

- **Qué pasó.** Las mismas pruebas (2026-11-05), revisado el 2026-12-03:
  - **`mount` no acepta `$content`.** La guía `testing` pide importar los casos del fixture, pero un
    caso con `$content` da `broken · FUD1207 · <apptest-button> declares no prop "$content"`
    (`packages/testing/src/mount.ts:81`). No hay forma de montar un componente con hijos en un test
    unitario, y `fudic_check` no lo ve.
  - **Un `fail` señalaba `1:1` con la cita vacía.** Con varios `expect` en un test no se sabía cuál
    falló, y `expect(x).not.toBeNull()` daba `expected: "null"`, `got: "null"`. Hoy el runner busca
    el primer frame del fichero de test (`run.ts:257`) y solo cae en `1:1` si no lo encuentra: sin
    comprobar si eso lo resolvía.
  - **`slotted` responde `not there`** cuando el elemento está en la página pero el componente no
    tiene el `<slot>` que le toca.
  - **Un criterio en rojo sin captura** (`icon-only-has-a-name`), sin decir por qué. Sin comprobar
    si sigue pasando.
- **Qué debería hacer.** Que `mount` acepte `$content` como el fixture; la línea del `expect` y un
  `expected` legible (`not null`); `not slotted` cuando el elemento existe; y decir por qué falta
  una captura.
- **Resuelto el 2026-12-03.** `mount` acepta un caso del fixture tal cual: su `$content` va dentro del host, a sus slots, por las dos vías; la guía `testing` lo enseña. La línea del `fail` ya era la del `expect` (comprobado con dos `expect` en un test); un `.not` dice ahora `expected: "not null"`. `slotted` sobre algo que no se ve dice «in no slot, or not in the page»: un rol no distingue las dos cosas. Un criterio que no pasa sin captura trae `shot: null` y `noShot` con el porqué: el componente no tenía tamaño que fotografiar.

## 121. `fudic_render` y `fudic_preview`: errores sin sobre y lo que el agente no ve

- **Qué pasó.** Claude (chat), con el MCP por el conector de claude.ai, el 4 y 5 de noviembre. Sin
  comprobar en el código de hoy:
  - `render` y `preview` devolvían errores crudos de JS (`specContextOf`), sin el sobre ni un `FUD`.
  - Sin fixture, el título salía vacío y el precio `€NaN`, sin diagnóstico.
  - happy-dom perdía el `$content` del fixture (hoy `render.ts:149` lo escribe dentro del host).
  - `engine: "browser"` con `as: "outline"` daba lo mismo que happy-dom.
  - `engine: "browser"` con `as: "html"`: la vista decía «Nothing to show» con el HTML completo.
  - El HTML llevaba `data-fud-src` en cada nodo, también con rutas de `node_modules/.fudic-bench`.
  - La persona veía la imagen de la vista (`ui://fudic/view.html`) y el modelo solo el texto, sin
    aviso de que había una imagen.
  - `fudic_status` decía `errors: 4` sin la lista, porque los errores eran de otro fichero.
  - `fudic_generate { kind: "api" }` no aceptaba `index` ni `/`, sin decir qué forma esperaba.
  - El conector por túnel (`fudic-mcp --http --tunnel`) dio `502 … CLIENT_HTTP_NOT_IMPLEMENTED`
    (2026-11-05, y otra vez al abrir la sesión del 2026-12-03). Sin saber si el túnel ya estaba
    cerrado.
- **Qué debería hacer.** Reproducir cada uno con el MCP de hoy; lo que siga: todo error con el sobre
  y un `FUD`; un diagnóstico por un caso del fixture que falta; que `browser` aporte lo que
  happy-dom no (captura o layout); `data-fud-src` solo con rutas del proyecto; decir en la
  respuesta si la persona ve una imagen; los diagnósticos de `fudic_status` con su fichero; y el
  formato esperado en el error de `generate api`.
- **Resuelto el 2026-12-03.** Reproducido con el MCP de hoy. Ya estaban bien: los errores de `render` y `preview` llegan en el sobre con `FUD1420`; el `$content` del fixture se pinta; el HTML ya no lleva `data-fud-src`; y con `engine: "browser"` la respuesta trae `shot`, la ruta de la captura. Arreglado ahora: pintar un componente sin caso y sin una prop obligatoria da `FUD1429` (lo que salga vacío o `NaN` no es un fallo suyo); sin captura que hacer, la vista enseña el HTML en vez de «Nothing to show»; `fudic_status` con errores los lista en `diagnostics` (los cinco primeros, con su fichero); y `fudic_generate { kind: "api" }` acepta la URL (`/`, `/about`, `index`) o el tag, y si no encaja dice qué formas toma. `pnpm install` sale en `commands` de la respuesta. El túnel pasa a [pendiente-de-probar.md](pendiente-de-probar.md): hay que probarlo con un conector de claude.ai.

## 122. La tabla de hidratación del compilador no tiene los `.fud` nuevos

- **Qué pasó.** Cambiando el texto de `FUD1445` (2026-12-04), `test/emit/hydration-table.test.ts`
  de `@fudic/compiler` falla, con o sin el cambio: recorre todos los `.fud` del repo y los compara
  con su tabla, y le faltan dos que llegaron después: `packages/cli/templates/welcome/index.fud`
  (la bienvenida del CLI-33) y `packages/testing/test/fixtures/x-slotted.fud` (del 120).
- **Qué debería hacer.** Añadir los dos a la tabla, tras comprobar que su nivel de hidratación es
  el que toca.
- **Resuelto el 2026-12-04.** Las dos filas están en la tabla y ninguna de las demás cambió:
  `x-slotted` no hidrata, y la bienvenida sale sin hidratar porque el `href` de su contador es un
  marcador de la plantilla, que la tabla lee como fichero vacío.

## 123. Si el navegador se va a mitad de una página en streaming, el servidor escribe en un stream cerrado

- **Qué pasó.** Pasando los criterios de `examples/basic` con `fudic-workbench run` (2026-12-04),
  al saltar de un criterio a otro la terminal de Vite saca
  `TypeError [ERR_INVALID_STATE]: Invalid state: Controller is already closed` (en `pageBody` de
  `@fudic/server`) y un `AbortError` como si fuera un error de la página. Si el cliente cancela
  mientras `pull` espera el siguiente trozo del render, `pull` sigue al volver y escribe o cierra
  un stream ya cancelado; y el error con que acaba el render abortado se da como error de la
  página (`onError`).
- **Qué debería hacer.** Tras la cancelación, ni escribir en el stream ni informar de nada.
- **Resuelto el 2026-12-04.** `pageBody` recuerda que se canceló: lo que el render entregue
  después, o el error en que acabe, no se escribe ni se informa. Al probarlo salió otra cosa más
  grave: cuando el abort ya había puesto en error el stream del render, `openStream` lo cancelaba
  con `void reader.cancel()`, y ese rechazo quedaba sin capturar, lo que en Node basta para tumbar
  el proceso. Ahora se recoge.

## 124. Ningún formulario hidrata en el build: una pieza del runtime pide un nombre que la otra no exporta

- **Qué pasó.** Cerrando `examples/basic` (2026-12-04), los e2e de formularios fallan todos:
  `app-form` no llega a hidratar. En la consola, `The requested module
  '/_fudic/0.0.1-…/forms/typed.js' does not provide an export named 'INTEGER_RANGES'`. Desde el
  arreglo del 74 (2026-12-01), `src/contract/text.ts` lee `INTEGER_RANGES` de `typed/range.ts`,
  que viaja dentro de la pieza `forms/typed` sin exportarse, así que `forms/contract` lo pide a
  una URL que no lo tiene. No lo vio nadie porque `examples/basic` no compilaba desde el 111 y
  sus e2e no corrían. El check de las piezas (`examples/pieces-bench/check.mjs`, dentro de
  `pnpm build`) solo miraba que la URL existiera, no el nombre; y tenía además seis fallos
  acumulados: `dom/styles.ts` y `http/wire/html.ts` en dos piezas, y `styleText`,
  `withDeclaration`, `ruleChains` y `markFields` sin pieza.
- **Qué debería hacer.** Publicar el nombre en su pieza, y que el check compruebe cada nombre
  importado contra lo que exporta la pieza de destino.
- **Resuelto el 2026-12-04.** `bundle/typed.ts` exporta `INTEGER_RANGES`. El check comprueba
  ahora cada nombre que una pieza importa de otra. `http/wire/html.ts` es de la pieza `contract`,
  que exporta `markHtml` y `markFields`, y `http/bin` los importa de ella en vez de llevar una
  copia. `dom/styles.ts` y `ruleChains` entran en las excepciones de siempre (los helpers del
  renderer y la mitad de servidor de `http`). Los cuatro checks en verde, y los 359 e2e de
  `examples/basic` pasan.

## 125. El README del repo, el índice de `examples/` y la descripción de `@fudic/transport`, desfasados

- **Qué pasó.** Al revisar la documentación (2026-12-04): el `README.md` de la raíz decía «initial
  scaffolding (SDD-00)», listaba seis paquetes de treinta y uno, daba a `@fudic/core` la
  hidratación como pendiente y a `@fudic/transport` un «shell de tres hilos» con Web Worker, que
  salió en SDD-20. `examples/README.md` no tenía `fudapi-editor`, `vista-errores` ni
  `pieces-bench`, y anunciaba una plantilla `create-fudic`. El `package.json` de
  `@fudic/transport` seguía diciendo «Three-thread».
- **Qué debería hacer.** Contar lo que hay hoy.
- **Resuelto el 2026-12-04.** El README presenta Fudic, enlaza fudic.dev, lista todos los paquetes por
  área y las carpetas `examples/`, `tutorials/`, `web/` y `docs/sdd/`, con los scripts de ahora.
  El índice de `examples/` tiene los seis ejemplos, y `@fudic/transport` se describe como el
  Service Worker que pinta las rutas.

## 126. El README de `examples/basic` y su portada cuentan el ejemplo de hace meses

- **Qué pasó.** Al revisar la documentación (2026-12-04): `examples/basic/README.md` dice que
  la hidratación «aún no existe» y cierra con «Qué NO hay aquí: hidratación»; su árbol de
  ficheros y su tabla de rutas solo tienen `/`, `/about` y `/blog`, de unas treinta rutas, y el
  manifiesto «build id, CSP y rutas» ya lleva `headers`. La portada (`src/routes/index.fud`)
  tiene dos tarjetas «wip» que dicen que la signal en una prop «todavía no funciona» y citan el
  BUG-12, y escribe `@@server load`, que hoy es el `load` del `.fudapi`.
- **Qué debería hacer.** Rehacer el README y la portada con lo que enseña hoy el ejemplo.
- **Resuelto el 2026-12-04.** El README cuenta el ejemplo de hoy: su árbol, las rutas por tema, el manifiesto con `headers`, `nosw/`, `h2/` y `node-server.mjs`. La portada ya no tiene tarjetas «wip», y la portada, `/about` y `/blog` hablan del `load` del `.fudapi` y no de `@server load`.

## 127. En un workspace, la fuente de la marca sale rota en cada página

- **Qué pasó.** Rehaciendo el tutorial `workspace` (2026-12-04): `fudic dev` y `fudic build`
  avisan en cada app `FUD0363: asset "./@shop/brand/fonts/inter-tight-wght-400-600.woff2" not
  found`, y no es solo un aviso: el `@font-face` de la página sale con
  `src:url(./@shop/brand/fonts/…)`, que da 404, así que la fuente de la marca nunca se aplica.
  La precarga sí sale bien. El layout enlaza `@shop/brand/fonts.css` por nombre de paquete, y al
  meter la hoja en la página `joinSpec` (`packages/compiler/src/css/flatten.ts`) le pone `./`
  delante a la ruta de su `url(./fonts/…)`, que deja de ser un paquete. Una app sola no lo ve,
  porque su marca está en `src/brand/` y se enlaza con ruta relativa.
- **Qué debería hacer.** Que una `url()` de una hoja de un paquete con scope siga siendo del
  paquete y se resuelva por sus `exports`.
- **Resuelto el 2026-12-04.** `joinSpec` deja sin `./` una ruta que empieza por `@scope/…`. El
  `@font-face` sale con `/assets/inter-tight-…woff2`, sin avisos.


## 128. HTTP Observatory da 120 y tiene que dar el máximo posible

- **Qué pasó.** Con el SDD-90 recién hecho (2026-12-09), Pedro midió `web/apps` en la web de
  [HTTP Observatory](https://developer.mozilla.org/en-US/observatory) con `fudic preview --https`
  detrás de un túnel rápido de Cloudflare (`cloudflared tunnel --url https://localhost:4173
  --http-host-header localhost:4173`; sin esa cabecera la preview de Vite responde 403 a un host
  que no es el suyo). **120, A+.** HSTS ya cuenta sin tocar `serve.trustProxy`.
- **El objetivo, decidido por Pedro.** Fudic tiene que sacar el máximo posible, de serie, en lo que
  genera `fudic new` y en la web. Lo que no se pueda sacar se documenta en la web con su motivo,
  y aquí, con la prueba.
- **Cómo puntúa.** Sale del código de Observatory (`src/grader/charts.js` de
  [mdn/mdn-http-observatory](https://github.com/mdn/mdn-http-observatory), algoritmo 6): se parte
  de 100, se restan las penalizaciones y, solo con 90 o más, se suman los extras. Cada test da su
  extra una vez. La página de puntuación dice que el máximo es 145, pero la suma de los extras del
  código da 165: hay que cuadrarlo con la lista completa de una medición (abajo).
- **Lo que ya suma (+20).** `Referrer-Policy` (+5), `X-Frame-Options` por `frame-ancestors` de la
  CSP (+5), `Cross-Origin-Opener-Policy: same-origin` (+10). Sin penalizaciones:
  `X-Content-Type-Options`, HSTS de dos años, redirección (la da el túnel) y CORS.
- **Lo que falta, test a test.** Para cada uno, qué pide Observatory, qué cuesta y de quién es:
  - **CSP (+10).** Pide las tres cosas a la vez: `default-src 'none'`, nada `'unsafe-…'` y
    `form-action 'none'` o `'self'`. Con solo «sin `'unsafe-inline'` ni `'unsafe-eval'`» da +5.
    Hoy la plantilla tiene `default-src 'self'` y `style-src 'self' 'unsafe-inline'`, y da 0
    (`csp-implemented-with-unsafe-inline-in-style-src-only`). El `'unsafe-inline'` de
    `script-src` no cuenta: va con nonce y `'strict-dynamic'`, y Observatory lo sabe.
    - `default-src 'none'` obliga a nombrar cada tipo que la página carga: `script-src`,
      `style-src`, `img-src`, `font-src`, `connect-src` (las funciones y `/_fudic/`),
      `manifest-src`, `worker-src` (el Service Worker) y lo que use cada app. Es de la plantilla de
      `page.headers` (`packages/cli`) y del editor (`packages/config`, que avisa de lo que falte).
    - `form-action 'self'`: una línea en la plantilla. Hay que comprobar que los formularios de
      Fudic (`@fudic/forms`, las funciones) siguen enviando.
    - Quitar `'unsafe-inline'` de `style-src` es lo difícil. Hay tres clases de estilo en línea:
      el `<style>` de cada componente dentro de su DSD, que puede llevar el nonce como los
      scripts (la plantilla ya dice que Fudic lo escribe en «sus scripts y estilos»: hay que
      comprobar que lo hace en todos los `<style>`, también dentro de cada `<template
      shadowrootmode>`); los atributos `style="…"` que usan los componentes
      (`/docs/styles#style-attribute`), que el nonce no cubre y que solo pasarían con
      `'unsafe-hashes'` y un hash por valor, cosa que Observatory no premia; y los estilos que
      ponga el runtime al hidratar, que por CSSOM (`el.style.x = …`) no los bloquea la CSP, pero
      con `setAttribute('style', …)` sí. Es del compilador, `ssr`, `dom` y la guía de estilos.
      Hay que decidir si un `style="…"` se compila a otra cosa (una clase o custom properties en
      la hoja del componente) o si se deja y se documenta que cuesta los 10 puntos.
  - **Subresource Integrity (+5).** Los `<script>` y `<link rel="modulepreload">` de la página
    con `integrity`. Todos son del mismo origen y con hash en el nombre, así que el build puede
    escribir el `integrity` de cada uno. Es de `@fudic/vite` y del compilador (el HTML de la
    página). Las importaciones dinámicas no las cubre el atributo: mirar el `integrity` de los
    import maps.
  - **Cross-Origin-Resource-Policy (+10).** Hoy no está (`corp-not-implemented`, 0).
    `Cross-Origin-Resource-Policy: same-origin` en `page.headers` y en el `/**` de
    `assets.headers` suma 10. Es de la plantilla (`packages/cli`) y del editor (`KNOWN`). Hay que
    comprobar que nada de otro origen carga los ficheros de la app (una fuente, una imagen
    enlazada desde otra web).
  - **Cross-Origin-Embedder-Policy (+10).** `require-corp` o `credentialless`. Está en el código
    de Observatory pero no salió en la lista que pasó Pedro: hay que confirmar si la web ya lo
    mide. Con `require-corp`, todo lo de otro origen tiene que mandar su CORP; con
    `credentialless`, se carga sin cookies. La web carga recursos de otros orígenes (StackBlitz en
    los tutoriales): hay que medir qué rompe cada valor.
  - **HSTS en la lista de precarga (+5).** Solo con el dominio real dado de alta en
    hstspreload.org. **No se puede en local** ni con un túnel. Para fudic.dev, al publicar.
    Se documenta.
  - **Cookies (+5).** Solo si la respuesta pone cookies: todas `Secure`, las de sesión `HttpOnly`
    y todas con `SameSite`. La página medida no pone ninguna (`cookies-not-found`, 0). Una app
    con sesión o con CSRF sí: hay que medir una que las ponga y comprobar que Fudic las escribe
    así por defecto (`secureCookies`, SDD-81). Se documenta.
- **Qué debería hacer.** Que una app recién creada con `fudic new`, servida con `fudic preview
  --https`, saque todos los extras que dependen de Fudic: CSP con `default-src 'none'`, sin
  `'unsafe-inline'` y con `form-action 'self'` (+10), SRI (+5), CORP (+10) y COEP (+10) si se
  confirma, y que la web saque lo mismo. Fuera quedan el +5 de la precarga de HSTS (el dominio) y
  el +5 de las cookies (si no hay). Cada uno de los que no se puedan, documentado en «Las
  cabeceras» o «La CSP» con su motivo, y medido otra vez con Observatory para dejar aquí la cifra.
- **Para medirlo.** La lista completa de tests de una medición, con el nombre de cada resultado
  (`csp-…`, `sri-…`, `corp-…`, `coep-…`), para cuadrar el máximo real.
- **Resuelto el 2026-12-09.** La web da **155/100, 12 de 12**, medida por Pedro en Observatory con
  `fudic preview --https` y un túnel. La plantilla de `page.headers` (`fudic new`, la web y
  `examples/basic`) trae `default-src 'none'` con cada directiva nombrada, los `<style>` por nonce,
  `style-src-attr 'unsafe-inline'` para los atributos `style="…"` (decisión de Pedro: se siguen
  permitiendo, y el nonce no los cubre), `form-action 'self'`,
  `Cross-Origin-Embedder-Policy: credentialless` y `Cross-Origin-Resource-Policy: same-origin`
  (también en el `/**` de `assets.headers`). El build escribe el `integrity` de `fudic-main` y
  `fudic-boot`, calculado sobre el fichero ya escrito (`packages/vite/src/sri.ts`). El editor
  completa y comprueba las dos cabeceras nuevas. Comprobado en Chrome sin ninguna violación de la
  CSP en 26 páginas de la web y las 30 de `examples/basic` (con formularios y Service Worker), y en
  `fudic dev`. Los 10 puntos que faltan hasta 165 no dependen de Fudic, y lo cuenta «Las
  cabeceras»: la precarga de HSTS (el dominio, al publicar) y las cookies (solo si la página pone
  alguna). Los `page.headers` de las soluciones de los tutoriales siguen con la plantilla anterior,
  porque salieron de una ejecución real; se ponen al día cuando se retomen. De paso se vio el 129.
- **Medido otra vez el 2026-12-09, tras SDD-91: 150, A+, 12 de 12** (scan 139804317), en una app de
  `fudic new` con `serve.trustProxy` detrás de un túnel; Pedro ve lo mismo. Los 5 puntos de la SRI
  se pierden (`sri-not-implemented-but-all-scripts-loaded-from-secure-origin`): con
  `'strict-dynamic'`, el `<script src>` del runtime lo crea un script corto de la página, que le pone
  el `integrity`, y Observatory solo cuenta los `<script src>` que vienen en el HTML. Un
  `<script src integrity>` permitido por su hash solo lo admite Chrome, así que no se puede
  recuperar sin romper Firefox. «Las cabeceras» y «La CSP» dicen 150 y lo cuentan.

## 129. En `fudic dev`, la fuente de una app con base sale sin la base

- **Qué pasó.** Comprobando el hallazgo 128 con `fudic dev --https` desde `web/apps`
  (2026-12-09): en `/tutorials/`, la página precarga
  `/tutorials/assets/inter-tight-wght-400-600-2y8XCkcG.woff2`, pero su `@font-face` pide
  `url(/assets/inter-tight-wght-400-600-2y8XCkcG.woff2)`, sin el base. Chrome avisa de que la
  precarga no se usa, y la fuente llega de `/assets/`, la de la app de `/`. En el build sale bien:
  `url(/tutorials/assets/…)`.
- **Qué debería hacer.** Que en dev la `url()` de la hoja que se mete en la página lleve el base de
  la app, como en el build.
- **Resuelto el 2026-12-09.** En dev los ficheros se siguen nombrando desde `/`, porque Vite añade
  el base a los atributos del HTML, pero una `url()` dentro de CSS (una hoja en la página, un
  `<style>` de componente o una copia podada) llega ya con el base de la app.

## 130. Los tests dejan sus carpetas temporales y acaban llenando el disco

- **Qué pasó.** Pasando la cobertura del hallazgo 128 (2026-12-09), el disco C: se quedó a 0 bytes
  y la suite se cortó con `ENOSPC`. En `%TEMP%` había **9411 carpetas `fudic-*`**, las que crean
  los tests con `mkdtemp` y no borran al terminar; quitarlas dejó 26,9 GB libres.
- **Dónde.** De los 186 ficheros de test que usan `mkdtemp`, 142 no borran lo que crean (sin
  `rmSync` en el fichero): 105 en `vite` (cada uno con un `vite build` de verdad dentro), 17 en
  `typecheck`, 7 en `cli`, 6 en `language-server`, 2 en `server`, 2 en `compiler` y uno en
  `workbench`, `testing` y `resolve`.
- **Qué debería hacer.** Que cada test borre en un `afterAll` (o `afterEach`) lo que crea, o un
  helper común de carpeta temporal que se borre solo, y una comprobación que falle si una pasada
  de la suite deja carpetas `fudic-*` en `%TEMP%`.
- **Resuelto el 2026-12-09.** Cada paquete corre sus tests con un `globalSetup` común
  (`scripts/vitest-temp.mjs`): `TMP`, `TEMP` y `TMPDIR` apuntan a una carpeta de esa pasada, que
  se borra al terminar con todo lo que dejaron los tests y los procesos que lanzan, y la pasada
  sale con error si aparece una carpeta `fudic-*` en el `%TEMP%` de verdad.

## 131. Los tests del workbench sobre `examples/basic` fallan cuando hay carga — Resuelto el 2026-12-09

- **Qué pasó.** Cerrando `@fudic/vite` con los hallazgos 129 y 130 (2026-12-09), `pnpm test` de
  `@fudic/workbench` falló tres veces seguidas: en `test/browser/run.test.ts` el binario sale con 1
  porque un criterio de `flow-alta-de-usuario` da error (`locator.pressSequentially: Timeout 5000ms
  exceeded` al escribir el email), y en `test/browser/example-green.test.ts` dos criterios esperan
  más de la cuenta (`FUD1508`, `GET /fudic-routes.json` pendiente; `FUD1202`, el clic en «Entrar»).
  Solos pasan los diez de `run.test.ts`; con `npx vitest run test/browser/` falla también sin el
  cambio del 130, así que no viene de él. Los 29 criterios del ejemplo tardan 70 s solos y 107–126 s
  con los demás ficheros del navegador a la vez.
- **Qué debería hacer.** Que los ficheros que ejecutan el ejemplo entero no corran a la vez que los
  demás del navegador (un `fileParallelism` o un proyecto de Vitest aparte), o que el plazo de cada
  acción crezca con la carga, para que `pnpm test` dé el mismo resultado dos veces seguidas.
- **Resuelto el 2026-12-09.** `run.test.ts` y `example-green.test.ts` van en un proyecto de Vitest
  aparte (`whole-example`), después de los demás y de uno en uno; los cinco segundos de cada acción
  no se tocan, que son el contrato del producto. Por el camino salieron dos cosas más: con dos
  proyectos, `scripts/vitest-temp.mjs` limpiaba la carpeta de la ejecución dos veces (ahora solo la
  crea y la borra el primero), y el workbench, cerrado con criterios a medias, cerraba páginas de
  un navegador que ya no existía y dejaba cuatro promesas rechazadas sin capturar: ahora esas
  páginas se dan por cerradas (`closed` en `engine.ts`, con su test). La suite pasa dos veces
  seguidas con código 0.

## 132. En `fudic dev`, un aviso del compilador sale envuelto en el formato de Vite

- **Qué pasó.** Rehaciendo el tutorial `first-component` (2026-12-09), con `fudic dev` en marcha:
  un `<myapp-card>` con un `<p>` y sin `p` en `shadowrootadoptedstylesheets`. Al guardar el
  componente, la terminal solo dice `page reload` y `the typecheck is clean`. `FUD1440` sale al
  pedir la página, y así:
  ```
  my-app   18:12:31 [vite] (ssr) warning: src/components/myapp-card/myapp-card.fud:14:8 - warning FUD1440: <p> is styled by …
  my-app     https://fudic.dev/docs/reference/diagnostics/FUD1440
  my-app     Plugin: fudic
  my-app     File: C:\Users\…\my-app\src\components\myapp-card\myapp-card.fud:14:8
  my-app       14        <p>My first component.</p>
  my-app                  ─
  ```
  Es el `this.warn` de Vite: «warning» dos veces, y las líneas `Plugin` y `File`, con la ruta
  absoluta, repiten lo que ya dice la primera. Un error sale limpio, al guardar y sin ese envoltorio
  (`src/routes/index.fud:9:1 - error FUD0191: …`, su código, el enlace y `the typecheck failed`). Al
  volver a pedir la página, el aviso no se repite.
- **Cómo se resolvió en el tutorial.** La nota cita las dos primeras líneas y dice que el aviso sale
  al pintar la página.
- **Qué debería hacer.** Que un aviso salga como un error: al guardar, desde el typecheck de
  `fudic dev`, con la forma `fichero:línea:col - warning FUDnnnn`, su código y su enlace, sin las
  líneas de Vite.
- **Resuelto el 2026-12-09.** En `fudic dev`, un aviso del compilador se escribe con el logger,
  como los del typecheck: `fichero:línea:col - warning FUDnnnn: …` y su enlace, sin `warning:`,
  `Plugin` ni `File`. El build sigue igual (`[plugin fudic] …`). Cuándo sale no cambia, y no
  hace falta: al guardar, `fudic dev` recarga el navegador, la página se pide otra vez y el aviso
  sale en ese momento; solo sin un navegador abierto espera a la siguiente petición.

## 133. `fudic fmt` cambia `@@` por `@` en un atributo

- **Qué pasó.** Arreglando el CLI-45 (2026-12-09): `fudic fmt` sobre el layout de una app de
  workspace cambia `<link rel="icon" href="@@acme/brand/favicon.svg">` por `href="@acme/…"`, y lo
  mismo en cualquier atributo con `@@` (`mailto:me@@x.dev`). `@@` es como se escribe una `@`
  literal, así que el formateador cambiaba lo que el autor escribió.
- **Qué debería hacer.** Dejar el texto de un atributo como está escrito.
- **Resuelto el 2026-12-09.** El formateador copia el texto de un atributo del fuente, no de su
  valor ya leído (`packages/formatter/src/print/tag.ts`), con un test en el `<head>` y en el
  cuerpo junto a una expresión.

## 134. El formateador de `.fudapi` alinea `pipe truncate` como si fuera un campo

- **Qué pasó.** Mismo arreglo: `fudic g pipe truncate` escribe `pipe truncate`, y `fudic fmt` lo
  deja `pipe  truncate`, con dos espacios. El formateador tiene su propia lista de palabras que no
  empiezan un campo `<nombre>  <tipo>`, y le faltaba `pipe`.
- **Qué debería hacer.** Que una declaración nunca se alinee como un campo.
- **Resuelto el 2026-12-09.** En el nivel 0, una línea que empieza por una de las declaraciones
  del parser (`DECLARATION_KEYWORDS`, la misma lista) no es un campo. Un campo llamado `pipe`
  dentro de un `type` se sigue alineando.

## 135. El formateador de `.fudspec` pega el criterio comentado a la cabecera

- **Qué pasó.** Mismo arreglo: un `.fudspec` recién generado es la cabecera, una línea en blanco y
  un criterio comentado. `fudic fmt` quitaba esa línea en blanco, y en cambio la deja delante de un
  criterio de verdad.
- **Qué debería hacer.** Respetar la línea en blanco que el autor deja antes de un bloque de
  comentarios en el nivel 0.
- **Resuelto el 2026-12-09.** Un bloque de comentarios del nivel 0 con una línea en blanco encima
  empieza un grupo, como un criterio. Pegado a la cabecera sigue pegado, y dentro de un criterio la
  línea en blanco se sigue quitando.

## 136. En `fudic dev`, dos cambios seguidos dejan la comprobación de tipos con errores viejos

- **Qué pasó.** Rehaciendo los tutoriales `props` y `slots` (2026-12-09), con `fudic dev` en
  marcha. Tres casos, los tres sobre un componente con su `.fudspec`:
  - `fudic g component badge --in src/routes/index.fud` con `fudic dev` arrancado: la terminal
    dice `error FUD0949: no component <myapp-badge> in the workspace` y `error FUD0953: no
    myapp-badge.fixture.ts beside the spec`, aunque los dos ficheros existen. Al darle después una
    prop obligatoria al componente, el `TS2322` del fixture (hallazgo 70) no sale: la terminal dice
    `the typecheck is clean again`. Al reiniciar `fudic dev`, sale el `TS2322`.
  - Guardar `myapp-card.fud` vacío y, un segundo después, entero (`: > f; sleep 1; cat bak > f`):
    `FUD0156` se va, pero `FUD0949` y `FUD0953` sobre el `.fudspec` se quedan hasta el siguiente
    guardado. Reproducido dos veces. Un editor que escribe el fichero en dos pasos lo provoca.
  - Una vez, sin reproducirse después: en `if-and-foreach`, un `@foreach` sin `key` guardado cinco
    segundos después de otro cambio no dio `FUD0540` en la terminal; salió al pedir la página, con
    el envoltorio de Vite (hallazgo 132).
  Un cambio que llega mientras la comprobación anterior aún corre se pierde, o se comprueba contra
  el índice de componentes de antes.
- **Cómo se resolvió en el tutorial.** `props` y `slots` generan el componente antes de arrancar
  `fudic dev`, y `props` lo dice en una frase.
- **Qué debería hacer.** Que la comprobación de `fudic dev` vuelva a correr con el estado final
  tras cualquier ráfaga de cambios, ficheros nuevos incluidos, y dé lo mismo que al arrancar.
- **Resuelto el 2026-12-09.** Eran dos causas, las dos reproducidas en un `fudic dev` real con el
  componente de `props`:
  - El índice de componentes leía el `.fud` cuando hablaba el watcher, y el watcher habla a veces
    a mitad de una escritura, con el fichero aún vacío, y no vuelve a hablar al acabar. El
    programa lo leía al comprobar, entero: por eso `FUD0156` se iba y `FUD0949`, `FUD0953` y
    `FUD0191` se quedaban. Ahora el índice también lee al comprobar (`reindex` en
    `packages/typecheck/src/checker.ts`).
  - El fixture de un componente nuevo no entraba nunca en el programa: la lista del `tsconfig` se
    toma al arrancar y nadie importa un fixture. Ahora el programa lleva el fixture de cada
    componente que lo tiene, y `fudic dev` vuelve a comprobar cuando aparece o cambia un
    `.fixture.ts`.
  Comprobado en `fudic dev`: vaciar y reescribir el componente tres veces da «the typecheck is
  clean again» las tres, y un componente nuevo con un fixture que da una prop que no existe da su
  `TS2353` sin reiniciar. El tercer caso (un `FUD0540` que no salió una vez) no se repitió; cuadra
  con la misma carrera del índice. Los tutoriales `props` y `slots` pueden arrancar `fudic dev`
  antes de generar el componente.

## 137. La bombilla de un slot mal escrito propone primero el que menos se parece

- **Qué pasó.** Rehaciendo el tutorial `slots` (2026-12-09): `<h2 slot="titel">` en una tarjeta
  con los slots `title` y `footer`. `FUD1155` lo dice bien, «its slots are "title", "footer"»,
  pero la bombilla ofrece «Change to slot="footer"» antes que «Change to slot="title"».
- **Cómo se resolvió en el tutorial.** Cita las dos en ese orden y dice que se elige la de `title`.
- **Qué debería hacer.** Ordenar las acciones por parecido con lo escrito, o al menos en el orden
  del componente, como el mensaje.
- **Resuelto el 2026-12-09.** Las acciones van por distancia de edición a lo escrito y, a igual
  distancia, en el orden del componente: `titel` propone primero `title`, y `fotter`, `footer`.
  La distancia es la de `@fudic/api`, que ahora se exporta, en vez de una copia más.

## 138. `renderSnippet` señala el cuerpo del snippet cuando lo que falla es la llamada del test

- **Qué pasó.** Rehaciendo el tutorial `snippets` (2026-12-09): `fudic g snippet ui row` escribe
  `row()` y su test, `renderSnippet('./ui.fud', 'row()')`. Al darle a `row` los parámetros
  `label` y `value` sin tocar el test, `fudic test` falla con
  `src/snippets/ui.fud:2:3 - error FUD0828: @render row is missing "label", which has no default`
  (y otra igual para `value`), con el marco sobre `<dt>@label</dt>`. El `@render` al que le faltan
  los argumentos es el `'row()'` del test, en `ui.test.ts`, no la línea 2 de `ui.fud`.
- **Cómo se resolvió en el tutorial.** No hace falta: el tutorial cambia el test a la vez que el
  snippet y no enseña el fallo.
- **Qué debería hacer.** Que el error señale la llamada del test (`ui.test.ts`, la línea del
  `renderSnippet`), o al menos diga que la llamada que falla es la que recibió `renderSnippet`.
- **Resuelto el 2026-12-09.** Eran dos cosas. La de fondo no era solo de los tests: los
  diagnósticos del propio fichero (su parse y sus `@render`) ya salen en sus posiciones, y el
  plugin los pasaba otra vez por la tabla de la expansión, como a los que vienen después; con un
  snippet expandido antes, un error de la página caía dentro del cuerpo del snippet. Ahora salen
  con su fichero y la tabla no los mueve (`packages/compiler/src/emit/resolve.ts`). Encima de eso,
  `renderSnippet` cambia la página auxiliar de su caché por la llamada que recibió:
  `renderSnippet("ficha()") - error FUD0828: @render ficha is missing "titulo"…`, y el stack
  señala la línea del test.

## 139. El editor propone quitar `fudic` de `trusted-types` aunque el cargador de scripts lo usa

- **Qué pasó.** Rehaciendo los tutoriales `security-headers` y `csp` (2026-12-09). En una app
  recién creada con `fudic new`, con `fudic dev` en marcha, el editor marca `fudic` en la línea
  `trusted-types fudic` de `page.headers` con `FUD1556` («fudic in trusted-types is no longer
  needed by anything fudic emits»), y su bombilla ofrece «Remove fudic». Tras `fudic build` la
  marca se va. En `csp`, con la portada cambiada por un `<h1>` y un `<script type="module"
  src="/hello.js">`, la marca sale también después del build.
- **Por qué.** `.fudic/csp-needs.json` solo trae `{"loads":"policy","policy":"fudic"}` cuando hay
  algo que pinta HTML: lo escribe el build de una página con componentes. `fudic dev` no lo
  escribe, y una página sin componentes tampoco lo pide. Pero desde SDD-91 cada `<script src>` de
  una página prerenderizada (el runtime y los scripts de la app) se carga con un script corto que
  crea la política `fudic` y asigna `s.src` con su `createScriptURL`
  (`trustedTypes.createPolicy("fudic", …)` en el HTML servido). Con
  `require-trusted-types-for 'script'` y sin `fudic` en `trusted-types`, `createPolicy` falla (el
  cargador lo silencia), `s.src` recibe un texto y el navegador lo bloquea. No se ha comprobado en
  un navegador: sale de leer el HTML servido y la norma de Trusted Types.
- **Cómo se resolvió en el tutorial.** No hace falta: ningún tutorial acepta esa bombilla.
- **Qué debería hacer.** Que todo `<script src>` que pase por el cargador declare también la
  política `fudic`, en el build y en `fudic dev`, para que el editor no la dé por sobrante.
- **Resuelto el 2026-12-09.** Un `<script type="module" src>` del `<head>` o del cuerpo, y el
  runtime cargado como fichero, declaran también la política `fudic` (en el build y en
  `fudic dev`, que comparten el emit): con ellos en la página, `fudic` en `trusted-types` ya no da
  `FUD1556`, y sin él da `FUD1545`. Un script clásico conserva el nonce y no pasa por el cargador.

## 140. El test generado de un componente con una prop `Signal` obligatoria falla con `value is not a function`

- **Qué pasó.** Rehaciendo el tutorial `signal-props` (2026-12-09). El hijo nace sin props
  (`fudic g component display`) y luego declara `props<{ value: Signal<number> }>()`. El typecheck
  marca el fixture (`TS2322`, nº 70), pero no el test que generó la CLI, `mount(MyappDisplay)`, sin
  props. `fudic build` y `fudic dev` pasan, y `fudic test` falla con `TypeError: value is not a
  function`, señalando `@value()` en la plantilla. Con `{ props: { value: signal(2) } }` el mensaje
  sí ayuda («prop "value" is not JSON, and via 'ssr' renders it on the server — mount it with via:
  'client'»), y con `via: 'client'` pasa.
- **Cómo se resolvió en el tutorial.** Un párrafo más en el paso del fixture: el test le da el
  mismo signal con `via: 'client'`.
- **Qué debería hacer.** Que una prop obligatoria que falta en `mount` sea un error, en el typecheck
  (como el fixture) o al menos en `mount`, que conoce las props del componente: «mount(<myapp-display>)
  needs the prop `value`», en vez de dejar que reviente el render.
- **Resuelto el 2026-12-09.** `mount` y `renderToHtml` comprueban, antes de pintar, que el test da
  cada prop obligatoria del componente: sin ella fallan con «mount(<myapp-display>) needs the prop
  "value": pass it in props». En el typecheck sigue sin marcarse: `mount` no conoce el tipo de las
  props del módulo que recibe.

## 141. `fudic dev` se queda con un `fudic.json` a medio escribir

- **Qué pasó.** Rehaciendo el tutorial `global-styles` (2026-12-09), con `fudic dev` en marcha. Al
  declarar `"styles": { "panel": … }` escribiendo `fudic.json` desde la shell (`cat > fudic.json`),
  la tarjeta que adopta `panel` da `FUD0744` («"panel" is not a stylesheet of this project») y la
  página un 500, aunque el fichero ya está completo. Un `touch fudic.json` lo arregla. Se reproduce
  siempre que el fichero se vacía y se rellena en dos escrituras separadas por menos de unos 50 ms
  (con 0 y 20 ms falla; con 60 y 120 ms, no). Escrito de una vez (como guarda un editor), funciona.
  Es lo que arregló el nº 71: `onSheetFile` (`packages/vite/src/plugin.ts`) vuelve a leer el
  proyecto en cada evento, pero lee el fichero vacío y el evento de la segunda escritura no llega
  o llega antes de tiempo.
- **Cómo se resolvió en el tutorial.** No hace falta: el tutorial pide editar `fudic.json` en el
  editor, que lo guarda de una vez.
- **Qué debería hacer.** Que un `fudic.json` vacío o que no se puede leer no sustituya al bueno:
  conservar el último y volver a leer al siguiente cambio, o esperar a que la escritura termine.
- **Resuelto el 2026-12-09.** `fudic dev` vuelve a leer `fudic.json` y las hojas cuando llevan
  150 ms sin cambiar, no en el primer evento: un fichero vaciado y rellenado en dos escrituras
  rápidas, que el watcher da como un solo cambio, se lee entero.

## 142. `fudic dev` no ve un paquete instalado mientras está en marcha

- **Qué pasó.** Rehaciendo el tutorial `error-page` (2026-12-09), con `fudic dev` en marcha:
  `fudic g page admin --server` añade `@fudic/http` y lo instala (`run     pnpm install (in .)`), y
  `admin.ts` importa `forbidden` de `@fudic/http`. La página responde bien (el 403 sale), pero el
  typecheck de `fudic dev` dice `TS2307: Cannot find module '@fudic/http' or its corresponding type
  declarations` y no se le quita: ni guardando `admin.ts` otra vez ni tocando `fudic.json`. `tsc
  --noEmit` en el proyecto queda limpio, y al volver a arrancar `fudic dev`, «the typecheck is
  clean». Reproducido en una app `--bare` limpia, sin tocar la instalación a mano.
- **Por qué, probablemente.** `startLiveCheck` (`packages/vite/src/dev-typecheck.ts`) guarda el
  servicio de lenguaje entre comprobaciones, y la resolución fallida de `@fudic/http` se queda en
  su caché: nadie la invalida cuando cambia `node_modules` o el `package.json`.
- **Cómo se resolvió en el tutorial.** El paso pide detener `fudic dev` antes de `g page admin
  --server` y arrancarlo después, y dice por qué. `dynamic-routes` y `route-data` no lo notan:
  crean la página con datos antes de arrancar `fudic dev`.
- **Qué debería hacer.** Que instalar un paquete (un cambio en `package.json` o en el lockfile)
  vuelva a resolver los módulos que faltaban, sin reiniciar.
- **Resuelto el 2026-12-09.** Un cambio en `package.json` o en el lockfile (`pnpm-lock.yaml`,
  `package-lock.json`, `yarn.lock`) es ahora un cambio del typecheck de `fudic dev`, y el checker
  empieza de cero con él, como con `tsconfig.json`: lo que no resolvía antes de instalar resuelve
  después, sin reiniciar. El tutorial `error-page` ya no pide parar `fudic dev`.

## 143. `fudic preview --https` manda HSTS desde `localhost`

- **Qué pasó.** Rehaciendo el tutorial `early-hints` (2026-12-09), `fudic preview --https` sirve
  las páginas con `strict-transport-security: max-age=63072000; includeSubDomains; preload`, la
  plantilla de `page.headers`. Chrome guarda el HSTS de `localhost` para todos sus puertos, así que
  después `fudic dev` por `http:` en el 5173 deja de abrirse hasta borrarlo a mano en
  `chrome://net-internals/#hsts`.
- **Por qué.** El servidor manda HSTS siempre que la petición llega por HTTPS, y detrás del proxy
  de `preview --https` llega así; no mira si el host es la propia máquina. El Service Worker ya no
  lo manda.
- **Cómo se resolvió en el tutorial.** No hizo falta: el tutorial no vuelve a `fudic dev`.
- **Qué debería hacer.** No mandar HSTS a `localhost`, a `*.localhost` ni a una IP de loopback.
- **Resuelto el 2026-12-10.** `@fudic/server` solo manda HSTS por HTTPS y a un host que no es la
  propia máquina (`localhost`, `*.localhost`, `127.x.x.x`, `[::1]`). El resto de `page.headers`
  sale igual.

## 144. Un `fudic:error` que nadie escucha no hace nada, y la Documentación dice que lleva a la página de error

- **Qué pasó.** Rehaciendo el tutorial `form-events` (2026-12-10), con un formulario
  `form:=@subscribe @fudic:result=@done` sin `@fudic:error`, y un handler que lanza: la función
  responde `500` y la página se queda igual, sin aviso y sin navegar (comprobado con `visit` de
  `@fudic/testing`, sin navegador; el código hace lo mismo). Es lo
  que ya apuntaba el 76 («Lo mismo con `fudic:error`»), que se cerró solo con la redirección.
  «Resultado y error» (`/docs/forms/events#error`) sigue diciendo «Si nadie escucha `fudic:error`,
  el error lleva a la página de error».
- **Por qué.** `bindForm` (`packages/forms/src/dom/bind-form.ts:178`) lanza el evento y no mira si
  alguien lo ha recogido.
- **Cómo se resolvió en el tutorial.** Es el paso 4: enseña que sin manejador la página no se
  entera, y añade el manejador.
- **Qué debería hacer.** Lo que dice la Documentación (si nadie cancela el evento, ir a la página
  de error), o que la Documentación diga que el error se pierde.
- **Resuelto el 2026-12-10.** `fudic:error` sale cancelable. Un `@fudic:error` lo recoge (el
  compilador le añade `preventDefault()`) y la página se queda; si nadie lo recoge, la llamada
  lleva a la página de error de su `status` (`/_fudic/error/<status>`), como `error-pages`. Un
  manejador escrito a mano lo recoge con `event.preventDefault()`. El paso 4 de `form-events`
  enseña ahora la página de error antes de añadir el manejador, y la Documentación lo dice así.

## 145. Un error de `fails` lleva su texto en la respuesta, y la Documentación dice que el servidor solo manda el código

- **Qué pasó.** Rehaciendo el tutorial `task` (2026-12-10), con `fails taken 409 "That name is
  taken."` y `throw RenameFails.taken()`: la respuesta es un `409` con `fud-code: taken` y, en el
  cuerpo, el problema con su `detail`, «That name is taken.». «Funciones de servidor»
  (`/docs/server/functions`, bajo el ejemplo de `fails`) dice «El servidor solo manda el status y
  el código. El texto lo pone el navegador desde el `.fudapi`», y el tutorial decía «el servidor
  no escribe ningún mensaje». La cabecera de `packages/http/src/contract/fails.ts` dice lo mismo
  («the server … never says the text itself»), pero `fails()` mete el texto del contrato en
  `detail`.
- **Por qué.** `fails()` crea el `HttpError` con el `detail` de su declaración. En el navegador no
  se nota: `decode` (`client/codec.ts:50`) cambia ese `detail` por el texto del contrato de la
  página, así que la vista enseña el de su idioma.
- **Cómo se resolvió en el tutorial.** El paso 4 dice ahora que la respuesta lleva el código en
  `fud-code` y que el navegador pinta el texto de ese código desde el contrato, sin decir que el
  servidor no manda texto.
- **Qué debería hacer.** Decidir cuál de los dos vale. Para un cliente que no es una página (`use
  json`), el `detail` es lo único que explica el error, así que lo razonable parece que la
  Documentación y el comentario digan que el servidor manda el texto del contrato y el navegador lo
  cambia por el de su idioma.
- **Resuelto el 2026-12-10.** Vale lo que hace el código, que es la decisión 175: el servidor manda
  el texto del contrato tal como está escrito, para quien no es una página, y el navegador lo
  cambia por el de su idioma. «Funciones de servidor» y el comentario de `fails.ts` lo dicen ahora
  así.

## 146. En un proyecto instalado, un test no hidrata una página con un componente que provee

- **Qué pasó.** Rehaciendo el tutorial `providers` (2026-12-10), con dos `<myapp-shop>` que hacen
  `provide(Cart, …)` y dos `<myapp-product>` con `inject(Cart)` cada uno. Un test con
  `visit('/')` (o `mount(MyappShop)`) que pulsa **Add** en un producto no repinta nada, y vitest da
  un `Unhandled Rejection` por clic: `ERR_UNSUPPORTED_ESM_URL_SCHEME … Received protocol 'c:'`. Sin
  dueño en la página (`services`, `server-di`) el mismo tipo de test funciona.
- **Por qué.** El árbol de contenedores lo levanta `installPage` de `@fudic/di/page`, que importa el
  módulo IoC de cada dueño con un `import()` propio (`packages/di/src/page.ts:118`). En el repo,
  `@fudic/di` no está en `node_modules` y vitest lo procesa; en un proyecto instalado está en
  `node_modules` y no lo procesa, así que ese `import()` es el de Node, con la ruta del fichero
  (`c:/…/myapp-shop.fud?ioc`). `fudicTest()` solo procesa `@fudic/testing`, `http` y `forms`
  (`INLINE`, `packages/testing/src/config.ts:40`).
- **Comprobado.** Añadiendo `di` a esa expresión en el `vitest.config.ts` del proyecto, el mismo
  test pasa: Shopping cart con 2 en sus dos productos y Wish list con 1.
- **Cómo se resolvió en el tutorial.** No hace falta: el tutorial no escribe ese test. Sin él, nada
  automático comprueba que cada tienda tiene su carrito en el navegador.
- **Qué debería hacer.** Que `fudicTest()` procese también `@fudic/di` (añadirlo a `INLINE`), o que
  el arnés le pase a `installPage` un `import` que pase por el grafo de vitest.
- **Resuelto el 2026-12-10.** `fudicTest()` procesa también `@fudic/di`, así que el `import()` de
  `installPage` pasa por el grafo de vitest en un proyecto instalado
  (`packages/testing/test/config.test.ts`).

## 147. `fudic test` imprime ocho avisos de sourcemap de `@fudic/di`, aunque la app no lo use

- **Qué pasó.** Rehaciendo el tutorial `two-languages` (2026-12-10), en una app de
  `fudic new --bare` con `@fudic/i18n` y sin `@fudic/di`: `npx fudic test` escribe, antes de los
  resultados, ocho líneas «Sourcemap for ".../@fudic/di/dist/index.js" points to missing source
  files» (`index`, `container`, `ambient`, `resolve`, `registry`, `seed`, `token`, `page`). Sale
  igual en `localized-urls` y `plurals-and-formats`, en cualquier app.
- **Por qué.** Es el 79 otra vez, ahora con `@fudic/di`. Desde el arreglo del 146, `fudicTest()`
  hace que vitest procese `@fudic/di` (`INLINE`), y sus `.map` apuntan a `../src/*.ts`, que el
  paquete no publica: `packages/di/tsconfig.build.json` no lleva `inlineSources`, que sí llevan
  `http`, `forms`, `history`, `mcp` y `testing`.
- **Cómo se resolvió en el tutorial.** No se enseña: los tutoriales citan solo el resultado de
  `fudic test`. El aviso le saldrá igual a quien lo siga.
- **Qué debería hacer.** Publicar los `.map` de `@fudic/di` con el fuente dentro
  (`inlineSources`), como los demás paquetes que vitest procesa.
- **Resuelto el 2026-12-10.** `@fudic/di` se construye con `inlineSources`. Un test de
  `@fudic/testing` comprueba que cada paquete que `INLINE` pasa por vitest lo lleva, para que el
  próximo que se añada no repita el 79 (`packages/testing/test/config.test.ts`).

## 148. Un test que visita `/en/` y `/es/` con un componente hidratado falla con `myapp-cart has already been used`

- **Qué pasó.** Rehaciendo el tutorial `plurals-and-formats` (2026-12-10), con un `<myapp-cart>`
  que se hidrata al pulsar su botón. En un mismo fichero de test, uno visita `/en/` y pulsa, y
  otro visita `/es/` y pulsa. El primero pasa; el segundo no repinta («El carrito está vacío» en
  vez de «1 café en el carrito»), y vitest da un `Unhandled Rejection`:
  `DOMException: Failed to execute 'define' on 'CustomElementRegistry': the name "myapp-cart" has
  already been used with this registry`, desde `myapp-cart.fud?client&locale=es`. La ejecución
  termina con código 1. Cada idioma en su propio fichero pasa: `/es/` repinta «1 café en el
  carrito» y «Total: 1,20 €». Visitar los dos sin pulsar también pasa.
- **Por qué, probablemente.** Cada idioma compila su propio módulo de cliente del componente
  (`?client&locale=en`, `?client&locale=es`), y los dos hacen `customElements.define` del mismo
  tag en el registro del entorno, que dura todo el fichero (`upgradeInPlaceOnDefine`,
  `packages/testing/src/upgrade.ts:88`). En el navegador no pasa, porque una página es de un solo
  idioma.
- **Cómo se resolvió en el tutorial.** No sale: el tutorial no escribe ese test. Sin él, nada
  automático comprueba el plural ni la moneda en el navegador.
- **Qué debería hacer.** Que un `visit` de otro idioma pueda hidratar sus componentes en el mismo
  fichero: un registro por página visitada, o que el arnés sustituya la definición del tag cuando
  cambia el idioma.
- **Resuelto el 2026-12-10.** El registro del entorno recuerda qué definió cada idioma. Antes de
  pintar una página, `visit` y `mount` le dicen su idioma y sus componentes: el tag que definió
  otro idioma sale del registro (la página lo parsea como elemento sin definir y su propio módulo
  lo define), y el que este idioma ya definió vuelve a ser el suyo, aunque su módulo, ya
  importado, no vuelva a ejecutarse. Un tag que ninguna página carga, el de una librería, no se
  toca, y definir dos veces un tag en el mismo idioma sigue fallando como en el navegador
  (`packages/testing/src/upgrade.ts`). Lo prueban `test/locales-app/locales.test.ts`, que en un
  mismo test pulsa en `/es/`, en `/en/` y otra vez en `/es/`, y `test/upgrade.test.ts`.

## 149. `fudic_render`, `fudic_look` y el escaparate no dan servicios a un componente que inyecta lo que provee un antecesor

- **Qué pasó.** Tras el arreglo del 86 (2026-12-10), un componente que inyecta un servicio que solo
  provee un antecesor se prueba en su `.fudspec` con `services <grupo>`, del `export const services`
  de su fixture. Pero pintarlo fuera de un criterio fallaba igual que antes: `fudic_render` (en
  happy-dom y en el navegador), `fudic_look` y `fudic g showcase` lo montaban solo, sin nadie que
  proveyera el servicio.
- **Por qué.** Solo el banco del `.fudspec` leía el `export const services`; los otros tres
  caminos solo leían los casos del `export default`.
- **Resuelto el 2026-12-10.** Los cuatro usan el mismo `export const services` y eligen el grupo
  con una regla de `@fudic/spec` (`servicesGroup`): el que se pide por nombre; si no, el que se
  llama como el caso; si no, el único. Con varios y ninguno de esos no se adivina: `FUD1430`
  (nuevo, en la fixture) dice qué grupos hay. `fudic_render` tiene el parámetro `services`; en
  happy-dom el test que escribe `renderPiece` importa el grupo de la fixture y `mount` lo recibe
  como `providers`; en el navegador, `renderInBrowser`, `lookInBrowser` y el escaparate montan el
  caso dentro de un host que hace `provide()` de cada servicio, como el banco. `fudic_look` y el
  escaparate dejan fuera, con `FUD1430`, el caso que no sabe su grupo. Lo cuentan la guía del MCP
  (`fudspec.md`, en inglés y en `es/`) y la página de `fudic_render` de la web. Por el camino: el
  ejemplo que el 86 puso en esa guía no compilaba (`FUD0949` y `FUD0953`: tenía la fixture y el
  `.fudspec` de `app-product`, pero no el componente, su servicio ni el padre que lo provee, y
  `guide-examples.test.ts` fallaba); ahora los trae. Tests:
  `packages/testing/test/render-run.test.ts` y `test/app/render.test.ts`,
  `packages/workbench/test/paint.test.ts`, `showcase.test.ts` y `test/browser/services.test.ts`
  (Chrome de verdad), `packages/mcp/test/render.test.ts` y `look.test.ts`,
  `packages/cli/test/showcase.test.ts` y `packages/spec/test/services-group.test.ts`.

## 150. Con un `baseline` mal escrito, `fudic dev` calla el `FUD0725` y avisa contra el nivel por defecto

- **Qué pasó.** Rehaciendo el tutorial `baseline` (2026-12-10), con `fudic dev` en marcha y
  `"baseline": { "target": "widely", "allow": ["starting-style"] }` en `fudic.json`. Al cambiar
  `"widely"` por `"2023"` (el año entre comillas), la terminal no da el `FUD0725` que sí da
  `fudic build` («"target": "2023" is a string: write the year without quotes, 2023»). En su lugar
  saca un `FUD1524` de `@starting-style` contra «Baseline (widely available)», el nivel por
  defecto: el `allow` se ha perdido con el fichero entero. La página se sigue sirviendo con un
  200. Es el tercer síntoma del nº 100, que el build ya no tiene y `fudic dev` sí.
- **Cómo se resolvió en el tutorial.** No hace falta: el tutorial escribe el año como número.
- **Qué debería hacer.** Lo mismo que el build: dar el `FUD0725` con su span en `fudic.json` y no
  comprobar contra un nivel que el autor no ha escrito.
- **Resuelto el 2026-12-10.** `fudic dev` dice el `FUD0725` al releer un `fudic.json` que no se
  lee, como el build, y el typecheck no juzga el Baseline de un proyecto cuyo `fudic.json` no se
  lee: ni un aviso contra un nivel que nadie escribió (`packages/vite/test/dev-reload.test.ts`,
  `packages/typecheck/test/baseline.test.ts`).

## 151. `fudic dev` no dice nada cuando se van los avisos

- **Qué pasó.** Rehaciendo el tutorial `baseline` (2026-12-10), con `fudic dev` en marcha. Un
  `field-sizing: content` da dos `FUD1524` en la terminal. Al moverlo a un `@supports` con la
  bombilla y guardar, los avisos se van del editor, pero la terminal solo dice `page reload` y
  los dos avisos siguen siendo lo último que se lee en ella. Lo mismo al añadir un `allow` a
  `fudic.json`: el typecheck vuelve a comprobar (al quitar el `allow`, el aviso sale otra vez),
  pero no escribe nada. `startLiveCheck` (`packages/vite/src/dev-typecheck.ts`) solo dice
  «the typecheck is clean again» cuando antes había un error, no un aviso. El tutorial, escrito el
  2026-11-26, enseñaba esa línea en este paso.
- **Cómo se resolvió en el tutorial.** Se cuenta lo que sale: la terminal solo recarga la página, y
  el aviso de `allow` «no sale más».
- **Qué debería hacer.** Decir que el proyecto vuelve a estar limpio también cuando lo que se va
  son avisos, para que la terminal no se quede con un aviso que ya no existe.
- **Resuelto el 2026-12-10.** Cuando se van los avisos, `fudic dev` dice «the typecheck is clean
  again», sin recargar la página, que un aviso nunca bloqueó (`packages/vite/test/dev-typecheck.test.ts`).

## 152. Sin un `fudic_status` antes, el MCP no ve los JSDoc de las props y pide documentar lo documentado

- **Qué pasó.** Rehaciendo el tutorial `mcp` (2026-12-10), con un cliente MCP por stdio y
  `<myapp-stock-status>` con un JSDoc en el componente y otro en su única prop. Con una sesión
  nueva del MCP cuya primera llamada es `fudic_spec_run` (en verde) o `fudic_record` (`look`), su
  `next` dice «Document …: a JSDoc on the component and one on each prop (0/1 props have one).»,
  y `fudic_record` responde `state.phase: "document"`. En esa misma sesión, el `fudic_status`
  siguiente dice `documented: "1/1"` y la fase `look` o `done`. Si la sesión empieza por
  `fudic_status`, todo cuadra. Le pasa a un agente que reinicia el servidor a mitad de una pieza.
- **Por qué (probable).** `phasesOf` cuenta las props documentadas con el `ProjectService`, que
  lee los JSDoc de las props con el TypeScript del primer check (`checks.ts`, `openProject(…,
  { typescript: () => checked[0]?.checker.languageService?.() })`). `fudic_status` hace un check
  antes; `fudic_spec_run` y `fudic_record`, no, y sin ese programa `typedContract` da las props
  sin su `doc`.
- **De paso.** El `next` de `fudic_look` dice «Show the user the before and after» también la
  primera vez, con `look: "none"` y cada caso en `verdict: "new"`, sin un antes que enseñar.
- **Cómo se resolvió en el tutorial.** No se nota: el tutorial cuenta una sola sesión, que empieza
  por `fudic_status`.
- **Qué debería hacer.** Que la fase de una pieza no dependa de qué herramienta se llamó primero:
  contar los JSDoc con el programa ya montado en cualquier llamada. Y que el `next` de
  `fudic_look` pida enseñar las capturas, sin «antes», cuando no hay aspecto aprobado.
- **Resuelto el 2026-12-10.** El checker monta su programa de TypeScript la primera vez que se le
  pide, no solo al comprobar, así que la primera llamada de una sesión cuenta los JSDoc como
  `fudic_status` (`packages/mcp/test/first-call.test.ts`,
  `packages/typecheck/test/fudspec-check.test.ts`). Y el `next` de `fudic_look` pide enseñar «the
  shots» cuando no hay un aspecto aprobado con el que compararlas.

## 153. Con `fudic preview` en marcha, `fudic build` y `fudic deploy` de una app de Cloudflare fallan en Windows con `EBUSY`

- **Qué pasó.** Escribiendo el tutorial `cloudflare` (2026-12-17), con `fudic preview` sirviendo
  `my-app` y `npx fudic deploy --dry-run` en otra terminal. El build pasa y después sale
  `error EBUSY: resource busy or locked, rmdir '…\.fudic\cloudflare\my-app'`, sin más. Preparar
  el grupo borraba la carpeta entera, y `wrangler dev` tiene abiertas la carpeta y su `.wrangler/`.
  En Linux el borrado pasa, pero la preview, que recarga lo nuevo, se quedaba sin el `.dev.vars`
  que escribió, y con él sin `FUDIC_SECRET`.
- **Cómo se resolvió en el tutorial.** El tutorial para la preview antes de publicar, que es su
  orden natural, así que no se nota.
- **Qué debería hacer.** Preparar el grupo con la preview en marcha, y que la preview siga
  sirviendo lo nuevo.
- **Resuelto el 2026-12-17.** Preparar vacía la carpeta en vez de borrarla, sin tocar `.wrangler/`
  (el R2 simulado) ni `.dev.vars`, que `wrangler deploy` no usa (`packages/cloudflare/test/prepare.test.ts`).
  Con la preview en marcha, `fudic deploy --dry-run` termina y la preview recarga con su secreto
  (SDD-92 §8.2).

## 154. El Worker de Cloudflare sube siempre su source map, aunque la app no pida mapas

- **Qué pasó.** Publicando la web en `staging` (SDD-94, 2026-12-17), cada `fudic deploy` tardaba
  15 minutos o más. Con la subida de esta conexión a unos 10 KB/s, el Worker pesaba 3,2 MB: 1,3 MB
  de `worker.js` y 1,9 MB de `worker.js.map`. `@fudic/cloudflare` escribía `upload_source_maps:
  true` en cada grupo, y Wrangler armaba y subía el mapa del Worker con los mapas del build de
  servidor. La web decía «por defecto no se publica ninguno», y para el Worker no era verdad: el
  arreglo de los mapas de esa mañana cubrió el runtime del navegador, no el servidor.
- **Qué debería hacer.** El mapa del Worker sale solo si la app pide mapas con `build.sourcemap`,
  como el resto.
- **Resuelto el 2026-12-17.** `deploy.json` lleva `sourcemap` (el `build.sourcemap` de la app), y
  el conector de Cloudflare escribe `upload_source_maps` con él: `true` si alguna app del grupo
  pide mapas. Un fichero de Wrangler que escriba otro valor es `FUD1611`. Comprobado con la web: sin
  `build.sourcemap`, el grupo preparado ya no tiene `worker.js.map`. Los mapas del build de
  servidor siguen en `.fudic/edge`, en local, para que un error en Node diga su `.ts` y su línea
  (SDD-94 §8.2).

## 155. Un texto con `&lt;` se traduce y sale «&lt;» en pantalla

- **Qué pasó.** Traduciendo la web al inglés ([traduccion.md](traduccion.md), 2026-12-17). El
  catálogo guarda el texto con las entidades escritas: «En una página en inglés,
  <1>&lt;a href="/about"&gt;</1> va a…». Quien traduce las copia, y el compilador escribe la
  traducción escapando el `&`: `&#38;lt;`, que en pantalla es «&lt;». Lo fijaban dos tests del
  propio compilador, uno a cada lado. La web tiene cientos de `&lt;`.
- **Qué debería hacer.** Que el mensaje sea el texto que lee una persona: «<a href="/about">».
- **Resuelto el 2026-12-17.** El mensaje se extrae con las entidades ya leídas, en el texto y en
  los atributos, y un texto hecho solo de entidades de signos no es un mensaje
  (`packages/compiler/test/i18n/extract.test.ts`, `localize.test.ts`). En `/en/` la web pinta
  «<a href="/about">».

## 156. Un bloque de código traducido sale en una sola línea

- **Qué pasó.** En el mismo catálogo, el `.fudspec` de ejemplo de «Idiomas y URLs» sale como
  `page / criterion an-english-browser-lands-in-english given locale en then url /en …`: el mensaje
  junta los espacios y los saltos de línea, también dentro de un `<pre>`. Su traducción sale así.
- **Qué debería hacer.** Dentro de un `<pre>`, los espacios y los saltos de línea son parte del
  texto.
- **Resuelto el 2026-12-17.** Dentro de un `<pre>` el mensaje solo pierde los espacios de sus dos
  extremos, y la traducción se escribe con sus saltos de línea (`extract.test.ts`,
  `localize.test.ts`). El `.fudspec` de «Idiomas y URLs» sale con sus líneas en `/en/`.

## 157. Un enlace a otra app del mismo dominio pierde el idioma

- **Qué pasó.** La web son tres apps en un dominio: `/`, `/mcp/` y `/tutorials/`. El prefijo del
  idioma siempre va delante: desde `/en/docs/…`, `/mcp/tools` iría a `/en/mcp/tools`, que no
  existe, y dentro de `/mcp/` lo mismo. La app MCP sirve `/mcp/en/tools`. La web tiene unos 200
  enlaces así.
- **Qué debería hacer.** El idioma va tras el `base` de la app a la que va el enlace. Las apps de
  un dominio son las de su `deploy.group`.
- **Resuelto el 2026-12-17.** `$href` recibe los `base` de las apps del grupo de la app, el suyo
  incluido, y pone el idioma tras el de la app a la que va el enlace. Un enlace que no es de
  ninguna se queda como está. El plugin los lee del workspace con `@fudic/config`, que ahora tiene
  la lectura del workspace que antes solo tenía la CLI (`packages/i18n/test/href.test.ts`,
  `packages/config/test/workspace.test.ts`, `packages/vite/test/i18n.test.ts`). Desde `/en/docs/…`,
  el pie de página lleva a `/mcp/en/` y a `/tutorials/en/`.

## 158. Con el código en un idioma que no es el primero de `locales`, `fudic translate` lo da todo por hecho y por pendiente

- **Qué pasó.** La web está escrita en español y su idioma principal es el inglés:
  `"locales": ["en", "es"]`. `fudic translate` da por hecho que el código está en el primero:
  `en 6623 messages · 0 untranslated` (rellenado con el español) y `es … 6623 untranslated`.
- **Qué debería hacer.** Saber en qué idioma está el código aunque no sea el primero, que es el
  de `/` y el de quien no pide ninguno de los otros.
- **Resuelto el 2026-12-17.** `fudic.json` tiene `sourceLocale`, el idioma del código, uno de
  `locales`; sin él, el primero. Otro valor es `FUD0725`. `fudic translate` da por traducido el de
  `sourceLocale` (`packages/config/test/read.test.ts`, `packages/cli/test/translate.test.ts`). Con
  `"sourceLocale": "es"`, la web da `en 6730 … 6730 untranslated` y `es … 0 untranslated`.

## 159. Una página sin `@code` con un enlace dinámico no compila en varios idiomas: `FUD0421`

- **Qué pasó.** `pnpm build` de la web se para en `libs/ui/src/_error.fud`: `FUD0421: Top-level
  order must be layout link → … → @code`. La página tiene `href=@data.back` y ningún `@code`. Para
  el prefijo del idioma, el compilador le añade un `@code` con el import de `$href` al principio
  del fichero, delante del `<link rel="layout">`.
- **Qué debería hacer.** Poner el `@code` donde va: tras los `<link>` de cabecera.
- **Resuelto el 2026-12-17.** El `@code` va tras los `<link>` del fichero; en un layout, dentro de
  su `<head>`. Y el `@code` de un layout admite el import de `@fudic/i18n`, que su módulo escribe:
  antes era `FUD0700`, así que un layout con un enlace dinámico tampoco compilaba en dos idiomas
  (`packages/compiler/test/i18n/localize.test.ts`, `test/emit/layout-props.test.ts`).

## 160. Un enlace dinámico dentro de un `@snippet` rompe la página: `$href is not defined`

- **Qué pasó.** Con el 159 sorteado, `fudic dev` en `/en/docs/i18n/urls` da `ReferenceError: $href
  is not defined`. El `pager` de `snippets/site.fud` tiene `href=@prev`: el import de `$href` va
  al fichero del snippet, pero el snippet se pinta en la página que lo usa, que no lo importa.
- **Qué debería hacer.** Que la página que usa el snippet tenga lo que el snippet llama.
- **Resuelto el 2026-12-17.** Un fichero de snippets no recibe el import, porque no puede tener
  `@code`. La expansión, que copia los cuerpos en la página, mira en el AST qué piezas de
  `@fudic/i18n` llaman sin importarlas y las añade al `@code` de la página, como ya hacía con los
  componentes de un snippet (`packages/compiler/test/snippet/expand.test.ts`). El paginador de la
  web lleva a `/en/docs/…` desde `/en/` y a `/es/docs/…` desde `/es/`.

## 161. Una constante del `@code` que solo lee el `<head>` de una ruta no existe al pintarla

- **Qué pasó.** Traduciendo la web, el `og:title` de una página pasa a una constante del `@code`,
  `const cardTitle = t("…")`, que lee `<meta property="og:title" content=@cardTitle>`. El
  typecheck pasa y el build se para al pintar: `FUD0620 … cardTitle is not defined`. Pasa también
  sin idiomas. El compilador reparte el `@code` entre lo que pinta el servidor y lo que es solo del
  navegador mirando lo que lee el marcado y las secciones de la ruta, no su `<head>`: la constante
  se quedaba en el lado del navegador.
- **Qué debería hacer.** Lo que lee el `<head>` de una ruta se pinta en el servidor, como su
  cuerpo.
- **Resuelto el 2026-12-18.** El reparto mira también las expresiones del `<head>` de la ruta
  (`packages/compiler/test/emit/route-head-code.test.ts`). El `og:title` de «Idiomas y URLs» sale
  en inglés en `/en/` y en español en `/es/`.

## 162. `t()` en el argumento de un `@render` es `FUD1140`

- **Qué pasó.** El paginador de la web recibe los títulos de las páginas como argumentos:
  `@render pager(prevTitle: "Los catálogos", …)`. Un texto escrito como argumento no se extrae, y
  la guía dice que, donde el compilador no distingue un texto de un valor, se marca con `t()`. Con
  `prevTitle: @t("Los catálogos")`, el build se para con `FUD1140: t(…) does not port`: la vista
  solo admitía `t()` como valor de una `.prop`, y un argumento de un snippet es la prop de ese
  snippet (`FUD0894` lo dice así: «se escribe con `@`, como una prop»).
- **Qué debería hacer.** Admitir `t()` en un argumento de `@render`, como en una `.prop`.
- **Resuelto el 2026-12-18.** Un argumento de `@render` se lee como el valor de una `.prop`
  (`packages/compiler/test/semantic/view-portable.test.ts`). El paginador de «Idiomas y URLs»
  dice «The catalogs» y «Services» en `/en/`.

## 163. Las `meta` de Open Graph y Twitter no se traducen, y el proyecto no tiene forma de decirlo una vez

- **Qué pasó.** La web tiene en sus 256 páginas `og:title` y `og:description`. Con dos idiomas,
  `<meta name="description">` se traduce y `<meta property="og:description">` no. Fudic sigue la
  lista de atributos traducibles del estándar HTML, que solo nombra el `content` de `description`
  y de `keywords`, y Open Graph (Facebook, con `property`) o Twitter (con `name`) no son HTML. La
  única salida era `t()` con su import en cada página: el mismo código repetido en 256 ficheros.
  Meter la lista de Open Graph en el compilador sería imponer una opinión, y las plataformas
  inventan más (`og:image:alt`, `twitter:title`…).
- **Qué debería hacer.** Que el proyecto diga en `fudic.json`, una vez, qué otras `meta` son
  texto para una persona. Por defecto, solo las del estándar. Un `@t("…")` en el `content` sigue
  mandando, y `translate="no"` deja una `meta` sin traducir aunque esté en la lista.
- **Resuelto el 2026-12-18.** `"i18nMeta": { "text": ["og:title", …] }` en `fudic.json`, con su
  schema (el editor completa Open Graph y Twitter) y `FUD0725` si no es una lista de nombres. La
  `meta` se compara por su `name` o su `property`. La extracción, la compilación de cada idioma,
  `fudic translate` y la ayuda del editor la leen; `fudic add i18n` la escribe con las de Open
  Graph y Twitter. `keywords` sigue fuera, como decidió el SDD-58 (`compiler/test/i18n/extract.test.ts`,
  `vocabulary.test.ts`, `localize.test.ts`, `config/test/read.test.ts`, `schema.test.ts`,
  `cli/test/translate.test.ts`, `workspace/add-and-pieces.test.ts`,
  `language-server/test/translations.test.ts`, `vite/test/i18n.test.ts`). En `/en/` la web
  pinta `og:title` y `og:description` en inglés.

## 164. `og:url` se queda sin el idioma

- **Qué pasó.** Fudic escribe el `canonical` y los `hreflang` de cada idioma, pero el `og:url`
  que escribe la página se queda igual en `/en/` y en `/es/`, apuntando a la URL sin idioma. Los
  enlaces (`href`, `action`) sí reciben el prefijo; una `meta` cuyo valor es una URL, no.
- **Qué debería hacer.** Que el proyecto diga también qué `meta` llevan una URL, y que esa URL
  reciba el idioma como un enlace: una ruta que empieza por `/`, o una URL absoluta del `site`
  de la app.
- **Resuelto el 2026-12-18.** `"i18nMeta": { "url": ["og:url"] }`: su `content` pasa por `$href`,
  que ahora recibe el `site` y pone el idioma tras el `base` de una URL absoluta de él, al
  compilar si es fijo y en el navegador si es dinámico (`i18n/test/href.test.ts`,
  `compiler/test/i18n/localize.test.ts`). La web da `https://fudic.dev/en/docs/i18n/urls` en
  `/en/`.

## 165. `t` hay que importarla en cada `.fud`

- **Qué pasó.** Para marcar un texto que el compilador no distingue de un valor (un argumento de
  `@render`, un `og:` con valor propio), cada `.fud` necesita `@code { import { t } from
  '@fudic/i18n'; }`. `props<T>()` o `afterHydrate` se usan sin importar, declarados en
  `fudic-globals.d.ts`; `t` no, y el editor no la ofrece hasta que se escribe el import.
- **Qué debería hacer.** Que `t` esté en un `.fud` como `props`: declarada en
  `fudic-globals.d.ts`, ofrecida por el autocompletado, y sin import. Si el fichero declara o
  importa su propia `t`, gana la suya. Toda app tiene un idioma (SDD-71), así que `t` vale en
  cualquiera; en una de un idioma, su texto es el texto.
- **Resuelto el 2026-12-18.** `t` está declarada en `fudic-globals.d.ts` con una línea de ayuda.
  Un `.fud` que no declara ninguna `t` (ni import, ni constante, ni parámetro, ni variable de
  bucle o de snippet) la llama sin importarla, y el compilador la reemplaza como la importada.
  `t` usada como valor, sin llamarla, es `FUD1020` (`compiler/test/i18n/extract.test.ts`,
  `localize.test.ts`, `semantic/translations.test.ts`, `view-portable.test.ts`,
  `language-core/test/globals-attrs.test.ts`). El paginador de la web usa `@t` sin import.

## 166. En la vista, `@t("…")` vale en unos sitios y en otros es `FUD1140`, y el autocompletado no la ofrece

- **Qué pasó.** Probando el 165 en el editor: `prevTitle: @t("Los catálogos")` en un `@render` vale,
  y `<h2>@t("El estándar, en MDN")</h2>` es `FUD1140`. La vista solo admitía `t()` como valor de
  una `.prop` (decisión 161, SDD-61) y, desde el 162, como argumento de `@render`. Escrita sin
  `@`, `<h2>t("…")</h2>` no da error porque es texto: la página pinta `t("…")` tal cual. Y tras
  `@`, el autocompletado ofrece `data` y lo del `@code`, pero no `t`.
- **Qué debería hacer.** Una sola regla: en la vista, `@t("…")` en cualquier sitio (contenido,
  atributos, props, argumentos de `@render`), ofrecida tras `@` como `@data`; en el `@code`,
  `t("…")`. Su texto se reemplaza al compilar cada idioma, así que es un literal en todos los
  sitios.
- **Resuelto el 2026-12-18.** La vista admite `t()` en cualquier sitio, y el autocompletado tras
  `@` la ofrece con `data`: estaba en los nombres de la vista, pero el filtro de lo que admite la
  vista la quitaba con los demás globales (`compiler/test/semantic/view-portable.test.ts`,
  `language-server/test/acceptance/completion.test.ts`). Corrige la decisión 161 y el SDD-61, que
  solo la admitían en una prop.

## 167. `@t("…")` en un `@render` es `FUD0895` si su texto lleva un paréntesis

- **Qué pasó.** En la tarea 5.1, los títulos del paginador pasaron a `@t("…")`, y la build de los
  tutoriales falló en cuatro páginas: `nextTitle: @t("Pintar valores con @(…)")` y
  `@t("Plurales, moneda y t()")` dan `FUD0895` («an argument after a bare `@` is a name or a
  path»). El compilador reconocía el camino tras `@` con una expresión regular que no admite
  paréntesis dentro de la llamada, ni siquiera dentro de una cadena.
- **Qué debería hacer.** Tras un `@` sin paréntesis, un nombre y su camino, cada tramo llamado o
  no, con cualquier cosa dentro de la llamada: `@t("…(…)…")`, `@a.b(f(1)).c(g())`.
- **Resuelto el 2026-12-18.** Los argumentos de cada llamada los lee el mismo balanceador que
  `@( … )`, así que una cadena o una llamada anidada no cortan el camino; lo que siga a la
  llamada sigue siendo `FUD0895` (`compiler/test/snippet/parser.test.ts`).

## 168. Una app en dos idiomas no cabe en el `_headers` de Cloudflare

- **Qué pasó.** Al publicar la web traducida con el workflow `deploy-web`: `FUD1612: the headers
  of group "fudic" need 526 rules in _headers, and Cloudflare takes 100`. Reproducido en local con
  `fudic deploy --dry-run`. Cada idioma carga su propio bundle, así que las páginas de `/en/` llevan
  un `Link` y las de `/es/` otro. El plan de cabeceras solo buscaba el `Link` común de toda la app:
  ganaban las páginas sin prefijo (solo redirigen, sin `Link`), y cada página traducida se quedaba
  con una regla propia.
- **Qué debería hacer.** Pocas reglas para lo que muchas páginas comparten, también por carpeta:
  `/en/**` y `/es/**`, y una regla exacta solo para la página que se sale de su carpeta.
- **Resuelto el 2026-12-18.** El plan busca el `Link` de la mayoría también en cada carpeta, y le
  da una regla cuando ahorra reglas; la web pasa de 526 a 46
  (`deploy/test/headers.test.ts`).

## 169. En un test, el enlace de una app con `base` y dos idiomas lleva el idioma delante de la base

- **Qué pasó.** En la fase 6, al poner los tests de tutoriales a visitar `/es/expressions`: el
  enlace del menú salía `/es/tutorials/expressions`, y en el build `/tutorials/es/expressions`. Un
  enlace toma el idioma tras la base de la app a la que va (hallazgo 157), y el plugin la saca de
  la `base` de Vite. Vitest sirve siempre en `/`, aunque su configuración diga otra base: en un
  test, `/tutorials/` no era la base de ninguna app, y el enlace caía bajo la de `/`. Le pasa a
  cualquier app con `base` en un workspace con dos idiomas.
- **Qué debería hacer.** En un test, los enlaces como en `fudic dev` y en el build.
- **Resuelto el 2026-12-18.** `fudicTest()` le pide al plugin que lea la base de la app de su
  `vite.config.ts`, como ya hace para las otras apps del grupo (`testing/test/locales-base-app`,
  `vite/test/i18n.test.ts`).

## 170. El primer idioma también lleva prefijo, y `/` es una página en blanco

- **Qué pasó.** Con la web publicada, `GET /` respondía `200` con una página sin contenido: un
  `meta refresh` a `/en/` y un enlace. El navegador la pinta en blanco y salta a la de inglés, y
  el usuario lo ve. Cada página tenía además su copia sin prefijo, con esa redirección. Todos los
  idiomas llevaban prefijo, y una URL sin él solo redirigía (en `dev`, con `302` por
  `Accept-Language`; en un build estático, con `meta refresh`).
- **Qué debería hacer.** El primer idioma de `locales`, en la raíz (`/docs/x`), y los demás con su
  prefijo (`/es/docs/x`), sin redirecciones: es lo que espera quien llega y lo que pide Google (una
  URL fija por idioma, `hreflang` y `x-default` a la del primer idioma). Quien quiera el prefijo
  en todos, con `"prefixFirstLocale": true` en `fudic.json`.
- **Resuelto el 2026-12-19.** El primer idioma se sirve en la raíz y los demás con prefijo; una
  URL sin prefijo es ya su página, sin redirección, y el build no escribe copias sin prefijo. Un
  enlace escrito con el idioma de la raíz (`/en/x`) sale sin él (`/x`), que es como se escribe un
  selector. `"prefixFirstLocale": true` vuelve al prefijo en todos, con la redirección; con él,
  `fudic add i18n` sigue moviendo los `visit` de los tests (`server/test/locale.test.ts`,
  `i18n/test/href.test.ts`, `vite/test/i18n-build.test.ts`, `vite/test/i18n-serve.test.ts`,
  `testing/test/locales-first-app`, `cli/test/workspace/add-and-pieces.test.ts`).

## 171. La portada de un idioma se enlaza con barra final, y Cloudflare responde `307`

- **Qué pasó.** Con curl sobre la web publicada: `GET /en/` respondía `307` a `/en`, igual que
  `/mcp/es/` a `/mcp/es`. Fudic sirve la portada de un idioma en `/en` (su ruta), pero la
  escribía como `/en/` en los enlaces (`$href`), en los `hreflang` y en la redirección de `/`.
  Cloudflare la publica en `en.html`, así que cada visita a una portada pagaba un salto, y Google
  veía dos URLs para una página.
- **Qué debería hacer.** La portada de un idioma, escrita siempre como se sirve: `/es`, `/mcp/es`.
- **Resuelto el 2026-12-19.** `$href`, los `hreflang`, el `302` de `/` y la página que redirige
  escriben `/es` y `/mcp/es`; en el idioma de la raíz, `/mcp` es `/mcp/`, la base de su app
  (`i18n/test/href.test.ts`, `vite/test/i18n.test.ts`, `server/test/server.test.ts`). Y `visit('/')`
  de `@fudic/testing`, con `prefixFirstLocale`, dice que vayas a `/es` y no a `/es/`
  (`testing/test/locales-first-app`).

## 172. `fudic dev` tarda casi un minuto en arrancar, y cada página nueva entre 10 y 18 segundos

- **Qué pasó.** Con `fudic dev` en el workspace de `web` (site, mcp y tutorials), las URLs tardan
  51,9 s en salir; solo `web/apps/site` (145 rutas en dos idiomas), 34,9 s. Después, la primera
  visita a cada página tarda de 10 a 18 s, y la segunda unos 0,4 s. Medido con perfiles de CPU:
  - Cada petición vuelve a descubrir las rutas, y con una lista nueva la tabla de qué ruta lleva
    JS de cliente se tira y se rehace: resolver el árbol entero (layout, componentes) de todas las
    rutas, unos 14 s por página nueva. En dev no hay memoria entre ficheros, así que el layout y
    los componentes comunes se leen y se parsean una vez por ruta.
  - `fudic dev` da una app por arrancada cuando responde su `/`, y ese primer render hace tres
    barridos de la app entera, uno tras otro: la tabla de rutas (14 s), si algún componente usa
    inyección (10,5 s) y si alguna ruta se pinta por partes (9 s).
  - Antes de escuchar, 5,4 s: recorrer el repo carpeta a carpeta para saber las bases de las otras
    apps (6 226 carpetas en el checkout principal, que no salta `.claude/`; y cada app lo hace por
    su cuenta), comprobar los enlaces de todas las páginas y descubrir las rutas dos veces.
  - El typecheck (13–24 s) va en otro proceso y no bloquea.
- **Qué debería hacer.** Escuchar en un segundo, y que una página nueva cueste lo que cuesta
  compilar esa página, no el sitio entero.
- **Resuelto el 2026-12-23.** El workspace de `web` dice «ready» en 1,2 s (antes 51,9 s); una
  página nueva cuesta 0,15–0,3 s y la repetida unos 50 ms. El compilador carga cada `.fud` una vez
  por io mientras lo que leyó y resolvió siga igual, y parsea cada texto una vez; dev recuerda lo
  leído, lo resuelto y el árbol de cada ruta comparándolo con el disco, sin esperar al vigilante;
  la tabla de nombres de ruta pregunta solo por la ruta que se compila; dev descubre las rutas, los
  enlaces y el `FUD0742` después de escuchar (dichos en la terminal, sin parar el servidor),
  resuelve los árboles de todas las páginas en segundo plano cediendo el paso a cada petición,
  prepara la página raíz al escuchar, arranca el typecheck al acabar su arranque y con menos
  prioridad, no vigila `.fudic/`, guarda un io por idioma, los catálogos y la guía por carpeta, y
  rehace la tabla de rutas solo cuando cambia algo (la fecha de las carpetas de rutas ve una ruta
  nueva al instante); la búsqueda de las otras apps solo entra en las carpetas que nombra
  `pnpm-workspace.yaml`, y la CLI da una app por lista cuando escucha. Lo que queda, en el 173
  (`compiler/test/emit/load-memory.test.ts`, `vite/test/dev-io.test.ts`,
  `vite/test/dev-start.test.ts`, `config/test/workspace.test.ts`, `cli/test/serve/node-deps.test.ts`).
- **Retocado el 2026-12-23**, tras el primer `close`. Los scripts que sirve fudic antes que las páginas
  (el worker, el boot, el módulo de cliente de cada componente) también cuentan como «atendiendo»:
  el repaso en segundo plano no les cedía el paso, y en CI una página esperaba más de 5 s a
  `/fudic-sw.js`. El coordinador no cuenta, porque espera a ese repaso. Si el arranque de dev falla,
  lo dice en la terminal en vez de dejar una promesa rechazada.

## 173. La primera página de `fudic dev` aún tarda de 2 a 3,5 segundos

- **Qué pasó.** Tras el 172, el workspace de `web` dice «ready» en 1,2 s y una página nueva cuesta
  0,15–0,3 s; la repetida, unos 50 ms. La primera de cada app sigue lenta: `/` de `site` tarda 2,1 s
  con la app sola y 3,5 s con las tres a la vez en 4 núcleos (`/mcp/` 1,4 s, `/tutorials/` 1,1 s),
  y la primera página de otro layout (`/docs/architecture`) 1–1,5 s. Medido con perfiles de CPU,
  lo que queda en la primera página de `site` es:
  - Compilarla: más de un segundo. Emitir el módulo (`buildRouteModule`) ~0,5 s y cargar el layout
    y sus componentes (parsear, expandir, `scopeOf` con el Oxc de cada `.ts` que importa) ~0,45 s.
  - El vigilante de Vite (chokidar) preparando uno a uno los ficheros de la raíz: ~0,8 s, de los
    que 310 son los catálogos de `src/locales`. Y los de las librerías que alcanza la página
    (`addWatchFile`, las 43 hojas de `packages/guide`), también uno a uno.
  - Leer de golpe el catálogo entero del idioma la primera vez: 0,37 s.
- **Qué debería hacer.** Que la primera página cueste lo que cualquier otra.
- **Las dos vías de arreglo.**
  1. **El compilador más rápido** en una página: perfilar `@fudic/compiler` dentro de la emisión y
     de la carga (`emitRouteModuleMapped`, `expandDocument`, `scopeOf`), que hoy rehace por página
     trabajo que solo depende de cada fichero — el Oxc de los `.ts` importados, el plan de hojas
     (`planPageSheets`) — y que podría guardarse por fichero y texto, como ya se guarda el parseo.
  2. **Los catálogos fuera del vigilante de Vite**: `server.watch.ignored` para `src/locales` y un
     solo `fs.watch` nativo y recursivo de la carpeta (Windows y macOS lo dan), que olvide los
     catálogos e invalide los módulos con un recargo completo, como ya se hace al añadir o borrar
     uno. Unos 0,3 s por app, y la misma idea vale para las hojas de las librerías.
- **Otros sitios donde mejorar.**
  - El repaso en segundo plano resuelve el árbol de todas las rutas (~3 s de CPU por app) solo para
    contestar dos preguntas del coordinador único de dev: si algún componente inyecta y si alguna
    ruta va por partes. Un coordinador por página en dev, como el del build, o un filtro exacto que
    diga «no» sin parsear (nadie importa `@fudic/di`, nadie escribe `@await`), lo quitaría.
  - El catálogo del idioma se lee entero en la primera compilación: se podría leer por fichero, el
    del contexto que se compila.
  - Cada app del workspace busca por su cuenta las demás, descubre sus rutas y lee su guía: la CLI
    ya lo sabe al lanzarlas y podría pasárselo.
  - Vite dice «Re-optimizing dependencies because vite config has changed» en cada arranque: la
    firma de la configuración cambia entre dos arranques. Hoy no cuesta (no hay dependencias que
    optimizar), pero es ruido y un aviso falso.
  - La CLI global instalada por Verdaccio aún espera a pintar `/` (sin `Accept: text/html`) para
    decir «ready»: se arregla al publicarla con el 172.

## 174. La primera actualización tras hidratar reescribía todos los textos y atributos

- **Qué pasó.** En `/di` de `examples/basic`, en dev, `di-panel` y `di-badge` enseñan el id de un
  mismo `Cart`. Tras pulsar «Añadir línea», el panel decía `Cart#1` y el badge `Cart#7`. El test de
  e2e «two components that cannot see each other hold the same two objects» fallaba en el `close`
  de sdd-92 y, en local, siempre que el servidor de dev ya hubiera pintado `/di` antes.
- **Por qué.**
  - El servidor cuenta los `Cart` de cada petición: pinta `Cart#7`. El navegador construye el suyo
    desde la semilla, `Cart#1`.
  - `h()` adoptaba el DOM sin apuntar qué valor leía cada hueco. La primera actualización (el clic
    cambia una señal del panel) encontraba vacía la memoria de lo aplicado y reescribía todos los
    textos y atributos del componente, también el id, que no había cambiado.
  - El badge no se actualiza, así que se quedaba con el del servidor. El test pasaba antes solo por
    el momento en que caía el clic, y el 172 hizo dev más rápido.
- **Resuelto el 2026-12-23.**
  - `h()` apunta lo que cada texto y atributo lee en el navegador, después de adoptar y fuera del
    recorrido que comparte con `c()`. Una actualización solo reescribe lo que movió; lo que el
    servidor pintó se queda hasta que el estado del navegador lo cambia.
  - Si algo que la vista lee se escribió antes de enganchar, lo apuntado se olvida y se repinta
    entero, como antes.
  - No se apunta nada dentro de un bloque (`@if`, `@foreach`) ni donde los valores se evalúan en su
    sitio (`@{ }`).
  - Test: `compiler/test/emit/hydrate/recorded.test.ts`.

## 175. A veces, en dev, una página espera más de 5 segundos a `/fudic-sw.js`

- **Qué pasó.** En el `close` de `main` tras el merge de sdd-92 (run 51467536065, 2026-12-24), el test
  del banco «the binary on examples/basic › exits 0 and prints the three criteria of app-card»
  (`packages/workbench/test/browser/run.test.ts`) dio 28 de 29: el criterio `lista-las-personas` de
  `page-usuarios` acabó en «the page did not settle in 5509 ms; still pending: GET /fudic-sw.js». Iba
  justo detrás de `page-espera`, cuyo flujo el navegador corta al irse (el `AbortError` del log).
  El mismo commit, relanzado (run 51470174179), salió en verde.
- **Lo que se sabe.**
  - Es el síntoma que el arreglo del 172 (5acfa5ad) quiso quitar dejando pasar delante los scripts
    que fudic sirve. Desde entonces, una vez de siete `close`.
  - `/fudic-sw.js` se sirve en 22 ms con el servidor arrancado, y antes de ese criterio ya se había
    pedido muchas veces (`flow-alta-de-usuario` trabaja sin red con el worker).
  - En local, el banco entero sobre `examples/basic` con el proceso atado a dos núcleos: 29 de 29.
- **Sin saber.** Si la petición llegó al servidor de dev y se quedó en `transformRequest`, o si la
  retuvo el navegador (la comprobación de actualización del worker al navegar). El log no lo dice:
  dev no apunta las peticiones de scripts.
- **Siguiente paso.** Apuntar en dev cuándo entra y cuándo sale cada petición de `/fudic-sw.js`, y
  repetir el banco en un runner de dos núcleos hasta que falle.
