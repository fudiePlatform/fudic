# SDD-93 — Tareas

> **SDD:** [SDD-93 — Lo que carga una página: la librería una vez por versión, precargas que dicen lo mismo y el arranque en idle](./SDD-93-lo-que-carga-una-pagina.md)
> **Paquetes:** `@fudic/vite` · `@fudic/core` · `@fudic/transport` · `@fudic/compiler` · la web de
> fudic · `examples/workspace` · documentación y tutoriales
> **Rama:** propia desde `main`, en un worktree aislado; commit y push por fase.
> **Progreso:** 24 / 31 — `Listo` (2026-12-10).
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

- [x] **23. La web**: `pnpm build` de las tres apps; ningún `ui-*` en `assets/h` ni `sw/c`, la misma
  carpeta de `ui` en las tres y `diff -r` de `dist/_fudic` limpio (criterio 1).
- [ ] **24. `examples/workspace` con service worker**: `admin` y `tienda` en un origen; tras visitar
  una, la otra carga `ui-*` desde `fudic-runtime-<versión>` sin red, comprobado con CDP. Se añade a
  sus e2e (criterio 7).
- [ ] **25. Las marcas**: test con reloj inyectado de una app que cambia de versión del framework y
  la caché vieja, con su librería, que se borra al caducar (criterio 8).
- [x] **26. La portada de `/tutorials` y una página de `/docs`**, comprobadas en el `dist`: el `103`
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

---

## Relevo (2026-12-10, sesión de implementación)

**Cómo se trabaja.** Dos sesiones en el mismo worktree (`.claude/worktrees/sdd-93-lo-que-carga-una-pagina`,
rama `sdd-93-lo-que-carga-una-pagina`). La de implementación escribe código que compila, hace un
commit por fase y no ejecuta tests. La de tests escribe y pasa los tests, pasa los bugs a la de
implementación y comprueba los arreglos. Cada una hace `git add` solo de sus rutas. La cobertura se
mide una vez, en el cierre. Pedro valida en el navegador con `fudic preview --https` desde `web/`.

**Dónde estamos.** Pedro paró la SDD tras ver la web y la ha validado con el último commit
(`3d2a8d00`): «ahora sí cuadra todo con lo esperado». Lo que cambió respecto a la spec original,
decidido por él y anotado en §3.4, §4.4 y §8.2:
- `core/hydrate` es solo el arranque (2,2 KB): escuchadores, cola de partes e idle. El resto es la
  pieza nueva `core/start`, que se pide con `import()` en idle o al primer gesto.
- Prioridad normal solo para el cierre de `main` (`hydrate`, `urls` y el canal de warm). Todo lo
  demás (`start`, `registry` y lo que se levanta al cargar) va en `low`.
- El `103` lleva la misma lista que el `<head>`, con `; fetchpriority=low` en lo de baja
  prioridad, salvo los dos scripts de entrada por su `integrity`.
- La tabla de `main.js` no nombra nada que el `<head>` precargue. Va por tag, la lee el canal
  (`createPreloadWarmChannel({ graphs })`) y `main.js` ya no importa `hydrateNameOf`.
- El cargador inline de la página prerenderizada se queda (tarea 31): sin nonce, en un host
  estático y con Safari no hay alternativa.

**Pendiente, en este orden. Nada se empieza sin que Pedro lo diga.**
1. **Bug del criterio 3** (tarea 20): con dos versiones del framework, la pasada de cliente de la
   librería mete `core` dentro de la publicación (`c/owner-*.js`) en vez de dejarlo externo con la
   versión de la app. Lo reproduce `packages/vite/test/build-library-published.test.ts`, bloque
   «two versions of the framework (criterion 3)». Causa probable, sin confirmar: la librería resuelve
   `@fudic/core` desde su sitio. El framework de la librería debe salir siempre de la linkage de
   la app, por especificador.
2. **Tests desfasados por los cambios de la tarde** (los pone al día la sesión de tests):
   `capture.test.ts` (el capturador recibe `withhold` y `replayer`), `cells.test.ts` e
   `install-idle.test.ts` (`Hydration` devuelve `started`, ya no `cells`), los del canal de preload
   (`graphs` en vez de `graph` y `runtime`), los del coordinador (sin `hydrateNameOf`), los de
   pistas (`routeHints` con la lista en `low`) y los golden del head. `start.ts` va al 100 % de
   cobertura. Comprobar también `examples/pieces-bench/check.mjs` con la pieza nueva `start`.
3. **Los tres e2e de `examples/basic` en nosw** que vio la sesión de tests sobre `f72798cf`: (a) la
   doble descarga de `main` ya está arreglada (el `103` no lo lleva); (b) `di.spec` espera
   `di-owner.ioc` antes de que el arranque en idle lo pida, así que hay que ajustar el test con
   `poll`; (c) `create.spec`, la política `fudic` existe antes del primer clon, sin diagnosticar.
   Antes de tocar nada, comparar con `main` para separar regresiones de fallos que ya estaban.
4. Tareas 24 y 25 (service worker de `examples/workspace` y las marcas), 27 (Chrome, Edge y
   Firefox, lo prueba Pedro), 28 (tutoriales con un agente, según `docs/web/tutorial/rehacer.md`;
   no hay sesión de tutoriales y lo hace esta) y 30 (cierre).
