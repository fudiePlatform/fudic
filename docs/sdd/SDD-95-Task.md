# SDD-95 — Tareas

> **SDD:** [SDD-95 — El servidor escribe bytes: plantilla con huecos, snippets como funciones y nada repetido en cada página](./SDD-95-el-servidor-escribe-bytes.md)
> **Paquetes:** `@fudic/ssr` · `@fudic/compiler` · `@fudic/vite` · la web de fudic · los ejemplos
> **Rama:** propia desde `main`, en un worktree aislado; commit y push por fase.
> **Progreso:** 30 / 30 — `Hecho` (2026-12-23).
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
- [x] **16. La comprobación contra la foto** (criterios 1, 2, 4, 5): `pnpm build` de la web y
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
- [x] **20. Tests de la fase** (criterios 7–13): markup una vez en servidor y plantilla una vez en
  cliente, el chunk compartido sin lo que no se llama, nombres libres, anidamiento, valores por
  defecto, source map, y los tests de SDD-29 sin cambios.

## Fase 4 — Nada repetido en cada página

- [x] **21. Hojas por contenido** (§3.4): el compilador emite `fudic:sheet/<huella>` para cada hoja
  literal (`css($layout)`, los `<style>` de `sheet(key)`, `PROJECT_STYLES`) y declara su texto;
  `@fudic/vite` resuelve y carga esos módulos.
- [x] **22. El módulo de ruta, sin código común** (`wrapper.ts`, §4.8): solo `RUNTIME`, `$ALT` y la
  llamada a `renderRoute`; el polyfill importado de `@fudic/ssr`.
- [x] **23. Tests de la fase** (criterios 14–16): `@fudic/vite` al 100 % en lo nuevo.

## Fase 5 — Lo viejo, fuera

- [x] **24. Borrar** (§3.5): `SsrDom`, `SsrNode`, `tree.ts`, `renderToString`, `renderToStream`,
  `serializeChunks`, `partSerializer` y `PartSerializer`, con sus tests, que se reescriben sobre el
  escritor si comprueban HTML. Las menciones en comentarios de `@fudic/dom` y del compilador, al
  día. Ningún paquete ni ejemplo importa lo borrado.

## Fase 6 — El service worker

- [x] **25. El renderer publicado** (§4.9): el nuevo `@fudic/ssr` como builtin del worker; el
  worker entrega el `ReadableStream` de `renderRoute`. Sin código de render propio.
- [x] **26. El worker, probado** (criterio 23): `examples/workspace` con `sw.json`; una página
  servida por el worker igual que servida por el servidor, y su primer byte de cuerpo medido.

## Fase 7 — Cierre

- [x] **27. El peso** (criterios 17–20): `pnpm build` de la web; tamaños en bruto y con gzip de
  `edge/` y de los chunks del worker, comparados con la fase 0 y anotados en §8.2.
- [x] **28. El primer byte** (criterios 21–22): el script de la tarea 1 sobre el build nuevo,
  comparado con la fase 0 y anotado en §8.2.
- [x] **29. Verde** (criterio 24): `pnpm typecheck`, `pnpm test`, `pnpm build` y el workflow
  `close` completo.
- [x] **30. Pedro lo prueba** (criterio 25): la web en Chrome, Edge y Firefox, con y sin service
  worker. Con su visto bueno, la SDD pasa a `Hecho` y se anota en el registro del índice.

---

## Relevo (2026-12-23) — por dónde va

Una sola sesión lleva ya código y tests. Hecho en esta, con sus tests: el error del prerender
nombra el fichero y la línea del autor con el edge minificado; el grafo de precargas del `<head>`
en línea ya no rompe el script de arranque con el edge minificado (era lo que dejaba sin hidratar
las páginas de `examples/basic` en `nosw`); el criterio 2 como test contra lo que servía la foto;
los tests que leían los formatos viejos de esta rama (cada lista de `Link` una vez, el nonce de
cada respuesta del worker) al día; `diagnostics` y `template-html.ts` al 100 %. Detalle en §8.2.

Comprobado en local: los e2e de creación de `examples/basic` en `nosw`, y todas las páginas de
su menú, en las dos variantes, cargan sin un error en la consola.

Hecho también: el `close` completo 51341363971 en verde, e2e del worker incluido, y cada paquete
con deuda en o por encima de su suelo (el `close` de `main` 50520050591): `compiler`
99,84 / 99,10 / 99,69 / 99,62 (suelo 99,83 / 99,04 / 99,65 / 99,60), `vite` 99,69 / 97,22 /
99,65 / 99,46 (99,68 / 97,20 / 99,64 / 99,44), `transport` 99,12 / 98,17 / 98,50 / 99,11
(99,12 / 98,15 / 98,49 / 99,11), `cli` igual que su suelo; el resto, al 100 % (líneas, ramas,
funciones, sentencias). Para llegar se quitó código que no podía ejecutarse (detalle en el commit
1581905d).

Cerrada (2026-12-23): Pedro la probó en Chrome, Edge y Firefox, con y sin worker; `INDEX.md` al día;
la CLI global instalada desde Verdaccio (apagado después) y la extensión de VS Code reinstalada.
