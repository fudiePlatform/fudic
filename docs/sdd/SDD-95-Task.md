# SDD-95 — Tareas

> **SDD:** [SDD-95 — El servidor escribe bytes: plantilla con huecos, snippets como funciones y nada repetido en cada página](./SDD-95-el-servidor-escribe-bytes.md)
> **Paquetes:** `@fudic/ssr` · `@fudic/compiler` · `@fudic/vite` · la web de fudic · los ejemplos
> **Rama:** propia desde `main`, en un worktree aislado; commit y push por fase.
> **Progreso:** 24 / 30 — `Listo` (2026-12-19).
>
> **Orden.** Primero se mide y se guarda lo de hoy (fase 0), porque todo lo demás se compara con
> eso. Después el escritor (fase 1), que no rompe nada porque nadie lo usa todavía. Luego el
> emisor de servidor entero (fase 2), que es el cambio grande y se valida contra la foto de la
> fase 0. Con el servidor escribiendo bytes, los snippets (fase 3) y lo compartido (fase 4) se
> miden sobre él. Al final se borra lo viejo (fase 5), el service worker (fase 6) y el cierre
> (fase 7).

---

## Fase 0 — La foto de hoy

- [x] **1. El script de medida** (`scripts/measure-render.mjs`, criterio 21): importa cada módulo
  de ruta de `web/apps/*/.fudic/edge`, renderiza cada ruta varias veces tras calentar y anota por
  ruta el tiempo hasta el primer byte del cuerpo (el primero tras el `</head>`), el tiempo total y
  los bytes. Escribe un JSON comparable.
- [x] **2. La foto**: `pnpm build` de la web en `main`. Se guardan fuera del repo el `dist` de las
  tres apps (los `.html`), el tamaño en bruto y con gzip de cada `edge/` (por idioma y en total) y
  de los chunks de ruta del service worker, y la salida del script de la tarea 1. Las cifras van a
  §8.2.

## Fase 1 — El escritor (`@fudic/ssr`)

- [x] **3. `statics` y `HtmlWriter`** (§3.1, §4.1, §4.6): trozos codificados al cargar, buffers de
  `STREAM_BUFFER`, trozo grande entregado sin copiar, huecos con `escapeText`/`escapeAttr` y
  `encodeInto`, `url` con `guardUrl`, `html` con `htmlOf`. Entrega a un `ReadableStream` con los
  puntos de envío de §4.6.
- [x] **4. `StartTag`** (§4.2): el mapa ordenado con `set`, `url`, `setAttrs`, `toggleClass`,
  `setStyle`, `swapClass`, `remove` y `live`, con la semántica exacta de `SsrDom` (se mueven las
  funciones, no se copian), y la escritura con las reglas de `serialize.ts`. El `<select>` con
  valor vivo y el `selected` de sus `<option>`.
- [x] **5. Las porciones de hidratación en el escritor**: `claim`, `state`, `hydrationState` y
  `hydrationPart`, trasladados de `SsrDom` con sus celdas, `wire` y su orden de ids.
- [x] **6. `PageParts` sobre el escritor** (§4.6): bloque, bytes de la parte y
  `<!--fud-end-->`, sin árbol.
- [x] **7. `renderRoute` y `STYLE_POLYFILL`** (§3.1, §4.8): lo que hoy hacen `io`, `render`,
  `$alternates` y la ranura `runtime` de cada módulo. El texto del polyfill pasa de
  `@fudic/compiler` a `@fudic/ssr` con la tarea 22 (§8.2).
- [x] **8. Tests de la fase**: lo nuevo de `@fudic/ssr` al 100 % en las cuatro métricas.

## Fase 2 — El emisor de servidor

- [x] **9. Trozos y huecos** (`markup.ts`, §4.1): el emisor escribe en `TemplateHtml` y emite una
  llamada por hueco: texto, atributo, atributo que puede no estar, URL y `@Html`. Control de flujo
  con sus trozos dentro.
- [x] **10. Etiquetas calculadas** (§4.2): spreads, `class:`, `style:`, atributo escrito dos
  veces, propiedades vivas (`<input>`, `<textarea>`, `<select>` y sus `<option>`).
- [x] **11. Componentes** (§4.3): `render($w, $host, props, $ioc)`; el padre prepara `$host`
  (id, `data-fud-adopt`, sus atributos); el hijo pone sus atributos de host, escribe la etiqueta,
  el `<template shadowrootmode>` con los atributos de `attachShadow`, su contenido y
  `</template>`; el padre escribe el light DOM y el cierre. `state` con el id de `$host`.
- [x] **12. Layout y ranuras** (`layout.ts`, §4.4): `<!DOCTYPE html>`, `<html>` por `startTag`, el
  `<head>` y las ranuras `open`, `body`, `section` y `close` con `$w`.
- [x] **13. Hidratación y partes** (`maps.ts`, §4.5, §4.6): toda ruta reactiva reclama su
  `<body>` en `open`; los bloques al final del cuerpo de una página sin `@await`; los cortes de
  `@await` con `PageParts`.
- [x] **14. La página de error** (SDD-87) por el mismo camino.
- [x] **15. Los tests del compilador con el escritor** (criterio 3): cambia solo cómo renderizan;
  su HTML esperado no se toca. Si uno cambia de HTML, se para y se cuenta.
- [ ] **16. La comprobación contra la foto** (criterios 1, 2, 4, 5): `pnpm build` de la web y
  `diff -r` contra la fase 0. Las rutas reactivas sin `@await`, página a página, con la única
  diferencia de §4.5. Los casos del criterio 4 y 5, con sus tests.

## Fase 3 — Snippets

- [x] **17. Los tramos expandidos, señalados** (§4.7): el emisor sabe, por la tabla de regiones
  de SDD-29, qué tramo salió de qué `@render` y con qué argumentos.
- [x] **18. La función del snippet**: compilada una vez desde su cuerpo y su fichero, con sus
  parámetros, sus valores por defecto y sus nombres libres (Oxc, el análisis de scope de SDD-30)
  en la firma. Cada `@render` llama a la función y pasa sus argumentos y sus nombres libres.
  Snippet que llama a snippet.
- [x] **19. El módulo de cada función, por contenido** (§3.3, §8.2): `fudic:snippet/<huella>`, que
  recibe los `render` de sus componentes como parámetros y tiene su propio source map.
  `@fudic/vite` lo resuelve en cada pasada que compila un `.fud` y el bundler lo comparte.
- [ ] **20. Tests de la fase** (criterios 7–13): markup una vez en servidor y plantilla una vez en
  cliente, el chunk compartido sin lo que no se llama, nombres libres, anidamiento, valores por
  defecto, source map, y los tests de SDD-29 sin cambios.

## Fase 4 — Nada repetido en cada página

- [x] **21. Hojas por contenido** (§3.4): el compilador emite `fudic:sheet/<huella>` para cada hoja
  literal (`css($layout)`, los `<style>` de `sheet(key)`, `PROJECT_STYLES`) y declara su texto;
  `@fudic/vite` resuelve y carga esos módulos.
- [x] **22. El módulo de ruta, sin código común** (`wrapper.ts`, §4.8): solo `RUNTIME`, `$ALT` y la
  llamada a `renderRoute`; el polyfill importado de `@fudic/ssr`.
- [ ] **23. Tests de la fase** (criterios 14–16): `@fudic/vite` al 100 % en lo nuevo.

## Fase 5 — Lo viejo, fuera

- [x] **24. Borrar** (§3.5): `SsrDom`, `SsrNode`, `tree.ts`, `renderToString`, `renderToStream`,
  `serializeChunks`, `partSerializer` y `PartSerializer`, con sus tests, que se reescriben sobre el
  escritor si comprueban HTML. Las menciones en comentarios de `@fudic/dom` y del compilador, al
  día. Ningún paquete ni ejemplo importa lo borrado.

## Fase 6 — El service worker

- [x] **25. El renderer publicado** (§4.9): el nuevo `@fudic/ssr` como builtin del worker; el
  worker entrega el `ReadableStream` de `renderRoute`. Sin código de render propio.
- [ ] **26. El worker, probado** (criterio 23): `examples/workspace` con `sw.json`; una página
  servida por el worker igual que servida por el servidor, y su primer byte de cuerpo medido.

## Fase 7 — Cierre

- [x] **27. El peso** (criterios 17–20): `pnpm build` de la web; tamaños en bruto y con gzip de
  `edge/` y de los chunks del worker, comparados con la fase 0 y anotados en §8.2.
- [x] **28. El primer byte** (criterios 21–22): el script de la tarea 1 sobre el build nuevo,
  comparado con la fase 0 y anotado en §8.2.
- [ ] **29. Verde** (criterio 24): `pnpm typecheck`, `pnpm test`, `pnpm build` y el workflow
  `close` completo.
- [ ] **30. Pedro lo prueba** (criterio 25): la web en Chrome, Edge y Firefox, con y sin service
  worker. Con su visto bueno, la SDD pasa a `Hecho` y se anota en el registro del índice.

---

## Relevo (2026-12-20) — por dónde va

**Implementación** (la sesión que siga lee esto y el §8.2 de la spec; tests = la sesión «Test sdd-95»).

Hecho y commiteado, además de las tareas marcadas: snippets en cliente con la plantilla por trozos
(`templatePart`/`templateOf` en `@fudic/dom`, e5dc2427); precargas en orden de dependencias
(29098c8a); cada lista de `Link` una vez en `fudic-routes.json`, `deploy.json` y `server.mjs`
(51d5849a y el anterior); el edge minificado en el build para todos los conectores, con mapas
(a3a460ae); el mapa del módulo de un snippet contra su fichero (b3985ee3).

Pendiente de src:

- **La ubicación de un error del prerender** (petición de Pedro: con el edge minificado, los mapas
  tienen que seguir llevando al fichero y la línea). Hay `vite/src/error-location.ts` (primer
  marco de la pila que es fichero del proyecto, siguiendo `cause`) y `FUD0620` acepta `at`, pero el
  test de la sesión de tests (`vite/test/build-prerender-errors.test.ts`, «a load that throws, with
  the edge minified») sigue en rojo: el mensaje no trae ubicación. Falta averiguar por qué la pila
  que llega no tiene el marco de `server/boom.ts`: si el `load` corre en otra capa que tira la pila o
  la causa (la raíz de la API, `runLoad`), o si los mapas de los chunks de `.fudic/prerender-*` no se
  aplican. Arreglarlo donde se pierde, no en el mensaje.

Pendiente de tests: ver el relevo de la sesión de tests, abajo.

**La hidratación se prueba contra `examples/basic`, no basta con la web.** Esta SDD cambia cómo el
servidor escribe cada página y cómo el cliente crea sus plantillas (trozos de snippet, `state`
por host, el `<body>` de una ruta reactiva en el id 0). La web no tiene rutas reactivas ni
componentes que hidraten con snippets repetidos, así que compararla con la foto no prueba la
hidratación. `examples/basic` usa todo lo que el framework permite y es donde puede romperse: sus
e2e (todas sus variantes) tienen que pasar en el `close`, y antes de cerrar hay que abrirlo en el
navegador y comprobar que cada página hidrata y responde. Sin eso, la tarea 29 no se marca.

Cierre: tareas 29 y 30, `INDEX.md` (tabla y registro), y la CLI global por Verdaccio con
Verdaccio apagado al acabar.

**Tests** (sesión «Test sdd-95»; la que siga lee esto y la skill `implementar` §1.1: commitea por
ruta, es la única que empuja y lanza el `close`).

Estado en GitHub: el `close` completo (scope all) 50556233212, sobre 1412193d (fases 2–5 y sus
tests), salió entero en verde, e2e de `examples/basic`, `workspace` y la web incluidos. Después
se empujó bb4dc325 (run 50557530761, solo lo afectado): falló únicamente el criterio 7 de cliente,
ya arreglado en e5dc2427. Lo que hay detrás de bb4dc325 se empuja al cerrar esta sesión (ver el
último push de la rama) y no ha pasado aún por un `close`.

Hecho, con sus tests:

- 15 y 24, marcadas. Los tests de `@fudic/ssr` sin el árbol: `writer-diff` pasó a
  `writer-tags.test.ts`, con lo que pintaba `SsrDom` fijado como esperado (sacado en bc7cbc8b, donde
  los dos se comprobaron iguales). `ssr` al 100 %.
- 16: criterios 4 y 5 contra el HTML que pintaba `main` (`compiler/test/emit/computed-tags.test.ts`
  y el último bloque de `await-parts.test.ts`). El 1 lo comprobó la implementación contra la foto.
- 20: criterios 7–13. `compiler/test/emit/snippet-functions.test.ts` (7 servidor y cliente, 10, 11,
  contra el HTML de `main`), `compiler/test/emit/hydrate/snippet-parts.test.ts` (7 en cliente:
  plantilla por trozos y la misma árbol en los dos caminos), `vite/test/build-snippets.test.ts`
  (8, 9: un chunk compartido; lo que nadie llama, fuera, ni su componente),
  `vite/test/transform-snippets.test.ts` (13, el mapa contra el fichero del snippet). El 12: los
  tests de SDD-29 no cambian respecto a `main` (`git diff main -- packages/compiler/test/snippet`).
- 23: criterio 14 y 15 en un build real (`vite/test/build-shared-sheets.test.ts`), 16 en
  `wrapper.test.ts`; `snippet-modules.ts` al 100 %.
- 26: `examples/workspace/tests/trabajador.spec.ts` (criterio 23: la página que pinta el worker es
  byte a byte la del servidor, y el primer byte del cuerpo medido en los dos caminos por los
  eventos de red del navegador). **Escrito y sin ejecutar todavía**: corre en el siguiente `close`.
  Si pasa, se marca 26 y las cifras que anota van a §8.2.
- Ampliación: precargas en orden de dependencias (`runtime-link.test.ts`); cada lista de `Link` una
  vez (`deploy` y `cloudflare` al 100 %, `routeHints` en `transport`, `manifest`, `deploy-file`,
  `server-module`); el markup del snippet una vez en cliente (`dom` al 100 %, `templatePart`,
  `templateOf`, `templateInOf`).

Pendiente:

- **Rojo a propósito**: `vite/test/build-prerender-errors.test.ts`, «a load that throws, with the
  edge minified» — espera que `FUD0620` nombre `server/boom.ts:4`. Lo arregla la implementación
  (arriba). No se toca el test.
- **`compiler/src/emit/template-html.ts` por debajo de su 100 %**: con solo `test/emit`, 99,13 %
  sentencias y 90,54 % ramas (líneas 207–210, 222, 235 y otras): es el código nuevo de las regiones
  de e5dc2427. Medirlo con la batería entera del compilador y cubrir lo que falte (o, si una rama
  no se puede provocar, decírselo a la implementación: sobra código).
- Criterio 2 como test: la página de error y las de diagnósticos de `site` comparadas con lo que
  pintaba `main`, salvo §4.5. Para el HTML de referencia sirve un worktree de `main` aparte (con
  `pnpm install` y el build de las dependencias del compilador) donde se ejecuta el mismo test.
- Cobertura de lo nuevo en `@fudic/vite` (`transform.ts` y `plugin.ts` de snippets y hojas,
  `server-module.ts`, `manifest.ts`, `deploy-file.ts`, `error-location.ts`) y en `@fudic/transport`
  (`routeHints`): medida por fichero con `--coverage.include`.
- 29: un `close` completo en verde con todo lo anterior, con `examples/basic` en todas sus variantes
  (lo exige Pedro para la hidratación). Los suelos de los paquetes con deuda, en la línea
  `COVERAGE` del log.
