# SDD-93 — Tareas

> **SDD:** [SDD-93 — Lo que carga una página: la librería una vez por versión, precargas que dicen lo mismo y el arranque en idle](./SDD-93-lo-que-carga-una-pagina.md)
> **Paquetes:** `@fudic/vite` · `@fudic/core` · `@fudic/transport` · `@fudic/compiler` · la web de
> fudic · `examples/workspace` · documentación y tutoriales
> **Rama:** propia desde `main`, en un worktree aislado; commit y push por fase.
> **Progreso:** 31 / 31 — `Hecho` (2026-12-11).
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
- [x] **31. La página prerenderizada sin cargador inline** (§8.2, Pedro 2026-12-11): CSP con
  `'self'` y sin `'strict-dynamic'` (plantilla, la web y `examples/basic`), `<script src>` tal
  cual y `304`, sin `integrity` (`sri.ts` fuera), `main` el primero en el `103` y el `<head>`, y
  la política `fudic` en el módulo, sin `globalThis`, con `createScriptURL` solo del origen y aviso
  en consola.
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
- [x] **20. Dos versiones del framework**: un workspace de prueba con una app en cada versión y una
  librería común saca dos carpetas de la librería (criterio 3).
- [x] **21. `dev` sin cambios**: los componentes de una librería se sirven desde el código fuente y
  el cambio en caliente funciona (criterio 6).
- [x] **22. Tests de la fase**: vite y transport al 100 % en lo nuevo.

## Fase 4 — La web, los ejemplos y la documentación

- [x] **23. La web**: `pnpm build` de las tres apps; ningún `ui-*` en `assets/h` ni `sw/c`, la misma
  carpeta de `ui` en las tres y `diff -r` de `dist/_fudic` limpio (criterio 1).
- [x] **24. `examples/workspace` con service worker** (59d6ed6c): `admin` y `tienda` en un origen; tras visitar
  una, la otra carga `ui-*` desde `fudic-runtime-<versión>` sin red, comprobado con CDP. Se añade a
  sus e2e (criterio 7).
- [x] **25. Las marcas** (sesión de tests, 0ad1bffc): test con reloj inyectado de una app que cambia de versión del framework y
  la caché vieja, con su librería, que se borra al caducar (criterio 8).
- [x] **26. La portada de `/tutorials` y una página de `/docs`**, comprobadas en el `dist`: el `103`
  y el `<head>` con el capturador igual y lo demás en `low` solo en el `<head>`, `main.js` sin tabla en la portada, la clave `"*"` en `/docs` (criterios 9–11).
- [x] **27. En el navegador** (Pedro, 2026-12-11, con la tarea 31 incluida): Chrome, Edge y Firefox; se pinta, el tema cambia al primer clic y no
  hay avisos de precargas sin usar. Lo prueba Pedro (criterio 19).
- [x] **28. Los tutoriales cuya salida cambia** (`early-hints`, `hydration`, `lifecycle`,
  `route-signals`, `page-maps`): se rehacen con la salida real. Antes se avisa a la sesión de
  tutoriales (criterio 21). Con la tarea 31, también `csp`, `security-headers`, `trusted-types`,
  `observatory` y `caching`, y los capítulos de seguridad de `/docs` (e6ef217f, 70312dad).
- [x] **29. El capítulo de hidratación de `/docs`**: el arranque en idle, lo que precargan el `103` y
  el `<head>`, y la librería publicada (criterio 21).
- [x] **30. Cierre**: `pnpm typecheck`, `pnpm test`, `pnpm build` y los e2e de `examples/basic` y
  `examples/workspace` en verde; estado `Hecho` y registro en el INDEX (criterio 20).
  Suelo de cobertura medido en `main` (835b8e2a), statements/branches/functions/lines:
  transport 99 / 97,61 / 98,35 / 99,03; compiler 99,61 / 99,04 / 99,64 / 99,83; vite 99,44 /
  97,29 / 99,7 / 99,68; cli 98,65 / 97,2 / 98,91 / 99,22. `core` y los ficheros nuevos (`start.ts`, `library.ts`), al 100.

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

## Relevo (2026-12-10, sesión de tests)

**Commits de tests** (solo tests, `git add` por rutas): `79a73b50` (fase 1), `3407a1e3` (fase 2),
`e5cecbe6` (fase 1 ajustada a «capturador sin `low`, lo de al cargar en `low` solo en el head»),
`bde0acb0` (fase 3, unitarios). Todos se escribieron y pasaron sobre `f72798cf` o antes. **Ninguno
se ha vuelto a ejecutar sobre los cambios de la tarde** (`c0a9f7bd`, `9d1a3f4d`, `3d2a8d00`), así
que hay que contar con que varios están desfasados (punto 2 del relevo de implementación).

**Con este relevo entra** `packages/vite/test/build-library-published.test.ts`, que antes no tenía
commit. Son builds reales de un workspace (`@acme/ui` con `ui-theme`, `ui-badge` y
`./pipes/*`, y el framework instalado, no con alias). Cubre los criterios 1, 2, 4, 5 y 6, §3.1,
§3.2 y §4.2 (app con `sw.json`: el render de la ruta pide `r/ui-theme.js` por URL y el shell no
precachea la librería). Sobre `f72798cf` estaba en verde todo menos «two versions of the framework
(criterion 3)», que reproduce el bug del punto 1 del relevo de implementación. Ojo con ese caso:
la app `two` lleva su copia de `@fudic/core` 0.0.2 (con `dist` y `runtime`) en su `node_modules`,
y la librería resuelve la 0.0.1 de la raíz. En `coreOf` queda el mensaje de diagnóstico (lista de
ficheros con las URLs `/_fudic/` de cada uno), que se puede simplificar cuando pase. Se hace commit
sin haberlo ejecutado sobre `3d2a8d00`.

**Qué cubre cada fichero.**
- Fase 1: `vite/test/load-raised.test.ts` (nuevo, `loadRaisedTags`), `coordinator.test.ts`
  (criterios 10 y 11, sin tabla y sin canal), `build-runtime-linked.test.ts` (build real con las
  rutas `clock` y `mixed`: criterios 9, 10, 11, 12, 13 y 14), `manifest.test.ts`
  (`hydrateRuntime`), `plugin.test.ts`, `i18n-build.test.ts`; `core/test/hydrate/preload.test.ts`
  (canal con `runtime`, sigue en `low`); `transport/test/manifest.test.ts`; los golden y
  `csp-needs.test.ts` de compiler.
- Fase 2: `core/test/hydrate/install-idle.test.ts` (nuevo, criterios 15 a 18, idle por defecto y
  `setTimeout` de respaldo) e `install.test.ts` (con `idle` inmediato). Con eso, `install.ts`
  quedó al 100 % en las cuatro métricas.
- Fase 3: `vite/test/library.test.ts` (nuevo), `transport/test/urls.test.ts`, `linker.test.ts`
  y `manifest.test.ts` (prefijos, `depUrl` por URL, `require` relativo a la raíz). `urls.ts`,
  `linker.ts` y `manifest.ts` de transport, al 100 % en lo tocado. `library.ts` no llegó a medirse
  entero, porque el criterio 3 falla.

**E2e de `examples/basic`.** Dos pasadas completas (`test:e2e`): 358 en verde y 3 en rojo en nosw,
las mismas las dos veces (la primera, con el árbol a medias; la segunda, sobre `f72798cf`). Son las
tres del punto 3 del relevo de implementación. Lo que vi:
- (a) `hydration.spec` «downloaded twice»: el `Link` precargaba `fudic-main-*.js` sin
  `integrity` y el `<script>` lo pedía con ella. Según la implementación, ya está arreglado en
  `3d2a8d00`; falta comprobarlo.
- (b) `di.spec`: el test mira las peticiones en cuanto aparece el carrito pintado por el servidor,
  y con el arranque en idle `di-owner.ioc` llega después. Se ajusta el test con `expect.poll`.
- (c) `create.spec`: en `/vivo` (coordinador inline, `fud-eager` con `app-input` y `app-field`)
  la política `fudic` ya existe tras `networkidle`. Sin diagnosticar: puede ser que lo que se
  levanta al cargar clone antes de la interacción, que es lo que debe hacer, y entonces el test se
  queda corto, o que haya una regresión.
- Para separar regresiones de fallos que ya estaban, dejé `main` construido en un worktree aparte:
  `C:\Users\Home\AppData\Local\Temp\claude\s\827417207322\scratchpad\main-wt` (`git worktree list`
  lo muestra). Falta correr ahí esos tres tests (`pnpm --filter @fudic/example-basic test:e2e`, o
  `vite build`, `vite build --config nosw/vite.config.ts` y `playwright test --project=nosw`). Al
  acabar, se borra con `git worktree remove`.

**Lo que me queda, en este orden, cuando Pedro lo diga.**
1. Poner al día los tests desfasados por la tarde (punto 2 del relevo de implementación) y pasar
   los de core, transport, vite y compiler. `start.ts` al 100 %.
2. Volver a pasar `build-library-published.test.ts`. El criterio 3 sigue rojo hasta que se arregle
   el bug.
3. Los tres e2e: primero contra `main`, luego (b) con `poll` y diagnosticar (c).
4. Tarea 22 (fase 3, vite y transport al 100 % en lo nuevo) y los tests de las tareas 24 y 25
   (`examples/workspace` con service worker y CDP; las marcas con reloj inyectado).

## Relevo (2026-12-11, cierre)

**Estado.** Toda la implementación y los tests están hechos y con push (rama
`sdd-93-lo-que-carga-una-pagina`). Solo falta la tarea 30, el cierre. Lo que se hizo el 11, por
commits: el criterio 3 (`f95853c0`), el alias de la app en la pasada de la librería (`0c9528af`), la
tarea 31 (`2cd7d5a0`, `70312dad`, `1ff6873a`, más SDD-92 al día en `1d9e749d`), los contratos
`fudic:` de una librería (`11f97de9`, `643fd937`), el worker que enlaza el render de la librería
desde la caché compartida (`47660d7a`), una descarga que no se repite (`b9a9bffd`), los eventos en
una sola pieza (`7efe5bdd`), sin precargas con worker (`6b832352`) y CLI-31 (`eea8e207`). Diez
tutoriales rehechos (`e6ef217f`), y Pedro lo probó en el navegador (tarea 27).

**Ya en verde, sin repetir:**
- `pnpm typecheck`: limpio tras `c4d5f3a5`.
- `pnpm build`: verde sobre `7efe5bdd`. Después solo cambiaron `parts.ts` y `plugin.ts`
  (`6b832352`) y el CSS de la portada, ya construidos en sus paquetes y en la web.
- e2e de `examples/basic`: dev+nosw 157 y preview 206, sin fallos (`6644f16e`).
- e2e de `examples/workspace`: 15 en verde (`59d6ed6c`).
- `cli`: 1250 tests en verde, cobertura 98,65 / 97,21 / 98,91 / 99,22 (sobre una pasada anterior a
  `6b832352`).
- Cobertura medida por la sesión de tests: `core`, `dom`, `config` y `library.ts` al 100;
  `transport` 99,04 / 97,78 / 98,38 / 99,06; `vite` 99,5 / 97,32 / 99,72 / 99,7; `compiler`
  99,61 / 99,04 / 99,64 / 99,83. Todos por encima del suelo de `main` (anotado en la tarea 30).

**Lo que queda para cerrar, en este orden:**
1. `pnpm coverage` de todo el monorepo, una sola pasada (se cortó a medias por el contexto). Cada
   paquete tocado no puede bajar del suelo de `main`. Los ficheros nuevos (`start.ts` y
   `library.ts`) van al 100: tienen su umbral en `vitest.config`, y `core` entero al 100.
2. El suelo de `cli` en `main`, que falta. En `C:\Users\Home\AppData\Local\Temp\claude\s\827417207322\scratchpad\main-wt`:
   `pnpm --filter @fudic/cli exec vitest run --coverage.enabled --coverage.reportOnFailure`. Hay que
   comparar con el nuestro y después borrar ese worktree con `git worktree remove`.
3. El test intermitente de `cli` `serve/node-deps.test.ts`, «in colour when the terminal has
   colour»: también falla en `main`. `rmSync` del temp `fudic-serve-bare-*` da `EBUSY` porque
   `stop()` (`serve/workspace.ts:192`, `child.kill()`) no espera a que el proceso salga. Arreglo
   propuesto: `stop()` devuelve una promesa que se resuelve en el `exit` del hijo y el test la
   espera. Hay que tocar el fake de `serve/serve.test.ts:206`.
4. Marcar `Hecho` en `docs/sdd/INDEX.md` (tabla, fila 93) y añadir la línea al registro de
   progreso. Marcar la tarea 30 y el estado de la SDD. Commit y push.

**Decidido con Pedro (2026-12-11):** el compilador no avisa de un `let` que la vista pinta y un
manejador reasigna (salió con `ui-toggle`, `b63025a9`). La vista se actualiza con una signal y con
nada más, y eso está claro para el usuario: un aviso daría más problemas que beneficios.
