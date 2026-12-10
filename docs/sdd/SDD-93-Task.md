# SDD-93 — Tareas

> **SDD:** [SDD-93 — Lo que carga una página: la librería una vez por versión, precargas que dicen lo mismo y el arranque en idle](./SDD-93-lo-que-carga-una-pagina.md)
> **Paquetes:** `@fudic/vite` · `@fudic/core` · `@fudic/transport` · `@fudic/compiler` · la web de
> fudic · `examples/workspace` · documentación y tutoriales
> **Rama:** propia desde `main`, en un worktree aislado; commit y push por fase.
> **Progreso:** 22 / 31 — `Listo` (2026-12-10).
>
> **Orden.** Primero lo que carga una página (fase 1), porque la librería publicada (fase 3) cambia
> las URLs que esas listas nombran, y es más fácil comprobarlas antes. Después el arranque (fase 2),
> que solo toca `@fudic/core`. Al final, la web, los ejemplos y la documentación (fase 4).

---

## Fase 1 — El `103`, el `<head>` y `main.js` salen de una cuenta

- [x] **1. Lo que se levanta al cargar** (`@fudic/vite` `client.ts`, §4.3): una función que, del
  grafo de la ruta, devuelve el dueño más externo de cada tag de `fud-eager`, su cierre por
  `fud-tree` y `fud-bus`, y la ruta si está. Con sus tests, incluido el hijo de un componente que se
  levanta al cargar (criterio 12).
- [x] **2. Una cuenta para el `103` y el `<head>`** (`plugin.ts`): el cierre de `main` en los dos, y los ficheros
  de la tarea 1 (chunk, grafo y piezas) solo en el `<head>`, en `low` (§3.4). El token de lo que se hidrata al
  cargar se rellena con ellos, y `routeHints` recibe el cierre de `main` (criterios 9, 13).
- [x] **3. `low` solo para lo que no es el capturador** (`@fudic/compiler` `parts.ts`,
  `writeRuntimeTags`): el comentario del `low` se sustituye por la regla de §4.4. El golden se
  regenera.
- [x] **4. La tabla de `main.js` sin lo que se levanta al cargar** (`coordinator.ts`, `plugin.ts`):
  `warms` menos el conjunto de la tarea 1. Sin tags, sin tabla, sin `warm-preload` y sin
  `hydrateNameOf`, y `install` con el canal nulo (criterio 10).
- [x] **5. Las piezas del runtime una vez** (§3.3): la clave `"*"` en la tabla, y
  `createPreloadWarmChannel` la suma al grafo de cada tag (`@fudic/core`) (criterio 11).
- [x] **6. Lo mismo en el manifiesto** (`manifest.ts`, `@fudic/transport`): `hydrateRuntime` una
  vez, `hydratePieces` sin repetirlas, y el canal del service worker las suma (criterio 13).
- [x] **31. La página prerenderizada sin cargador inline** (`@fudic/transport` `static-page.ts`):
  estudiada y descartada; el cargador se queda (§8.1). Ninguna alternativa da `304` sin nonce en
  un host estático (SDD-92) y funciona en Safari con `'strict-dynamic'`. Sin cambios en el código.
- [x] **7. Tests de la fase**: vite, core y transport al 100 % en lo nuevo, y el warm del viewport
  sigue en `low` (criterio 14).

## Fase 2 — El arranque en idle

- [x] **8. `install` en dos tiempos** (`@fudic/core` `hydrate/install.ts`, §3.5): al ejecutarse,
  solo los escuchadores y la cola de partes. El resto, en idle: `requestIdleCallback` sin timeout,
  o `setTimeout(…, 0)` donde no existe. El planificador es inyectable (criterio 15).
- [x] **9. Un gesto adelanta el idle** (§4.5 paso 4): el capturador ejecuta el segundo tiempo, espera
  a la lectura de bloques y sigue como hoy (criterio 16).
- [x] **10. La cola de partes** (SDD-70): las partes que llegan antes del idle se absorben en él; las
  de después, al llegar (criterio 17).
- [x] **11. Lo que se levanta al cargar, en idle**: `raiseEager` en el segundo tiempo, y un envío de
  formulario antes del idle espera al control (criterio 18).
- [x] **12. Tests de la fase**: `@fudic/core` al 100 % en lo nuevo; los e2e de `examples/basic` en
  verde.

## Fase 3 — La librería, una vez por versión

- [x] **13. La pasada de la librería** (`@fudic/vite`, §4.1): una por librería de la cadena, en orden
  de dependencia. Entradas: todos sus componentes con parte de cliente y los módulos de navegador de
  su `exports`; el framework externo por URL; otra librería, por la URL de su publicación.
- [x] **14. Los idiomas**: un chunk por idioma de la app bajo `h/<locale>/` (criterio 5).
- [x] **15. La huella y la colocación** (§3.1): SHA-256 de todos los ficheros en orden de ruta,
  versión del `package.json` o `0.0.0`, y `/_fudic/<versión>-<huella>/<corto>/{h,r,m,c}/`. Se copia
  en cada `dist` (criterios 1, 2).
- [x] **16. El render del service worker** (`r/`): la pasada `link` de la librería con el mismo
  formato que la de la app, publicada en la misma carpeta.
- [x] **17. La app importa la librería por URL**: la pasada de cliente y la `link` de la app tratan
  la librería como externa y reescriben sus imports a la publicación. Un módulo existe una vez en el
  navegador (criterio 4).
- [x] **18. La tabla de prefijos** (§3.2): `$libs` en el coordinador, `resolveChunk` por prefijo; el
  mismo criterio en `createUrlResolver` (`hydrateUrl`, `depUrl`) y en `hydrateNameOf`
  (`@fudic/transport`). Sin librerías, sin tabla.
- [x] **19. El manifiesto con los prefijos**, para el service worker: el worker resuelve `h/` y `r/`
  de una librería con ellos, y deja de precachear sus chunks en `shell-<app>-<build>` (§4.2).
- [ ] **20. Dos versiones del framework**: un workspace de prueba con una app en cada versión y una
  librería común saca dos carpetas de la librería (criterio 3).
- [x] **21. `dev` sin cambios**: los componentes de una librería se sirven desde el código fuente y
  el cambio en caliente funciona (criterio 6).
- [ ] **22. Tests de la fase**: vite y transport al 100 % en lo nuevo.

## Fase 4 — La web, los ejemplos y la documentación

- [ ] **23. La web**: `pnpm build` de las tres apps; ningún `ui-*` en `assets/h` ni `sw/c`, la misma
  carpeta de `ui` en las tres y `diff -r` de `dist/_fudic` limpio (criterio 1).
- [ ] **24. `examples/workspace` con service worker**: `admin` y `tienda` en un origen; tras visitar
  una, la otra carga `ui-*` desde `fudic-runtime-<versión>` sin red, comprobado con CDP. Se añade a
  sus e2e (criterio 7).
- [ ] **25. Las marcas**: test con reloj inyectado de una app que cambia de versión del framework y
  la caché vieja, con su librería, que se borra al caducar (criterio 8).
- [ ] **26. La portada de `/tutorials` y una página de `/docs`**, comprobadas en el `dist`: el `103`
  y el `<head>` con el capturador igual y lo demás en `low` solo en el `<head>`, `main.js` sin tabla en la portada, la clave `"*"` en `/docs` (criterios 9–11).
- [ ] **27. En el navegador**: Chrome, Edge y Firefox; se pinta, el tema cambia al primer clic y no
  hay avisos de precargas sin usar. Lo prueba Pedro (criterio 19).
- [ ] **28. Los tutoriales cuya salida cambia** (`early-hints`, `hydration`, `lifecycle`,
  `route-signals`, `page-maps`): se rehacen con la salida real. Antes se avisa a la sesión de
  tutoriales (criterio 21).
- [x] **29. El capítulo de hidratación de `/docs`**: el arranque en idle, lo que precargan el `103` y
  el `<head>`, y la librería publicada (criterio 21).
- [ ] **30. Cierre**: `pnpm typecheck`, `pnpm test`, `pnpm build` y los e2e de `examples/basic` y
  `examples/workspace` en verde; estado `Hecho` y registro en el INDEX (criterio 20).
