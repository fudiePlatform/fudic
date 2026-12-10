# Rehacer los tutoriales (diciembre de 2026)

Los 79 tutoriales se rehacen con la CLI de hoy, y cada solución pasa a ser el respaldo de los
hallazgos que toca. Esta hoja se actualiza al cerrar cada tanda.

## Cómo va cada tanda

1. Un agente rehace 3 o 4 tutoriales desde un `fudic new` limpio. Solo hay **un agente a la vez**,
   porque todos usan los puertos 5173 y 4173. No usa el navegador.
2. Se verifican con `pnpm verify:tutorials --only <slugs>` y se hace commit.
3. Sus hallazgos nuevos se arreglan en ese momento, con su test.
4. Se reconstruyen y empaquetan los paquetes, se hace push y se lanza la siguiente tanda.

Para parar todo, basta con decirlo: la tanda en curso se queda sin commit y no se lanza otra.

## Estado

| Tanda | Tutoriales | Estado | Commit | Hallazgos nuevos |
|---|---|---|---|---|
| 1 | first-app, first-component, editor | Hecha | ece6b5b4 | 132, CLI-45, CLI-46 (arreglados) |
| 2 | expressions, if-and-foreach, props, slots | Hecha | 0e5a6671 | 136, 137 (arreglados) |
| 3 | snippets, attributes-and-classes, spread-and-rest, ref | Hecha | c8534f4e | 138, 62 vuelto a salir, `style:` sin documentar (arreglados en 7df59cf3) |
| 18 | security-headers, observatory, csp, trusted-types | Hecha: A+ con 150 medido (scan 139817120) | ver git log | 139 y 98 vuelto a salir (arreglados en e3ed281e y 03becebc) |
| 4 | raw, await, safe-urls | Hecha | ver git log | ninguno |
| 5 | events, delegation, event-bus, route-events | Hecha | ver git log | ninguno |
| 6 | signals, signal-store, signal-props, route-signals | Hecha | ver git log | 140 (arreglado) |
| 7 | lifecycle, hydration, client-components | Hecha | ver git log | CLI-47 (arreglado) |
| 8 | scoped-styles, global-styles, style-guide | Hecha | ver git log | 141 (arreglado) |
| 9 | pages-and-layout, dynamic-routes, error-page, route-data | Hecha | ver git log | 142 (arreglado) |
| 10 | alternate-layouts, slow-pages, page-maps, early-hints | Hecha | ver git log | 67 vuelto a salir con `.fudapi` (arreglado) |
| 11 | first-form, validation, submitting, file-upload | Hecha | ver git log | ninguno |
| 12 | form-events, form-control, custom-rules | Hecha | ver git log | 144 y 104 vuelto a salir (arreglados) |
| 13 | server-functions, task, json-api, server-types | Hecha | ver git log | 145 (arreglado: la Documentación) |
| 14 | middlewares, pipes, session, live-search, production-server | Hecha | ver git log | ninguno |
| 15 | services, providers, server-di | Hecha | ver git log | 146 (arreglado), 86 vuelto a salir |
| 16 | two-languages, localized-urls, plurals-and-formats | Hecha | ver git log | 147 y CLI-48 (arreglados), 148 |
| 17 | service-worker, offline, isomorphic | Hecha | ver git log | ninguno |
| 19 | caching, lighthouse, baseline, workspace | Hecha | ver git log | 150 y 151 |
| 20 | unit-tests, page-tests, load-tests, function-tests | Hecha | ver git log | ninguno |
| 21 | form-tests, custom-terms, showcase, user-flows, history | Hecha | ver git log | ninguno |
| 22 | mcp | Hecha | ver git log | 152 (arreglado) |

Además, de los hallazgos que salieron arreglando los de las tandas: 133, 134 y 135 (los
formateadores), también arreglados.

## Para la sesión que continúa

Eres la sesión coordinadora. No rehaces tutoriales tú: lanzas un agente por tanda, revisas lo que
trae, arreglas sus hallazgos y cierras la tanda. Pedro quiere terminar; no le preguntes lo que
esta hoja ya decide.

**El riesgo de HSTS que dejó la tanda 10, resuelto**

Chrome guarda el HSTS de `localhost` para todos sus puertos, así que era un hallazgo (el 143). Ya
no se manda HSTS a la propia máquina.

**Antes de la primera tanda**

1. Lee esta hoja, [rehacer-encargo.md](rehacer-encargo.md) (el encargo de cada agente) y las skills
   `tutorial-web` y `arreglar-hallazgos`.
2. Comprueba que los puertos 5173, 4173 y 4873 están libres. Un servidor huérfano de una sesión
   anterior se puede parar: Pedro lo autorizó.
3. `pnpm -r --filter "./packages/**" build` y
   `pnpm -r --filter "./packages/**" pack --pack-destination <tu scratchpad>/fudic-tgz`.

**Cada tanda**

1. Lanza un agente en segundo plano (`general-purpose`), con un prompt corto: los slugs de la
   tanda, la ruta de `rehacer-encargo.md` con `<scratchpad>` sustituido por el tuyo, los hallazgos
   que ya sepas que tocan a esos tutoriales (grep del slug en los dos ficheros de hallazgos) y el
   siguiente número libre de hallazgo del framework y de la CLI. Un agente a la vez.
2. Cuando informe: `node scripts/verify-tutorials.mjs --no-build --only <slugs>`, mira
   `git status` (que solo haya lo de la tanda) y haz commit, en inglés, sin trailers.
3. Cada hallazgo nuevo **se arregla en esta sesión**, con un test que falle sin el arreglo, y se
   marca en su fichero y en `hallazgos-por-paquete.md` (tabla del paquete y Avance). Si el arreglo
   toca un paquete, pasa su suite entera.
4. Si tocaste paquetes: vuelve a construir y empaquetar antes de la siguiente tanda.
5. Actualiza la fila de la tanda en esta hoja y haz push a `origin web-publica` (Pedro lo autorizó).

**Cosas aprendidas**

- `npx` deja el servidor huérfano al parar la tarea: para los tuyos por su puerto.
- Para probar un arreglo en un `fudic dev` real sin esperar a empaquetar, copia el `dist` del
  paquete del repo sobre el instalado en un proyecto del scratchpad
  (`node_modules/.pnpm/@fudic+<paquete>*/node_modules/@fudic/<paquete>/dist`), y arranca con
  `node node_modules/@fudic/cli/dist/bin.js dev --port <otro>` para no chocar con el agente.
- Los tests de `@fudic/vite` tardan unos 4 minutos; los del compiler, uno.
- El `~/.npmrc` de Pedro tiene `@fudic:registry=http://localhost:4873/`: un `pnpm install` que lanza
  la CLI (`fudic g api`) trae `@fudic/*` del registro local si está arriba (lo último que publicó
  `verify-tutorials`, no los tarballs) y falla si está caído. Tras él, reinstala con los overrides.

## Al terminar

- Una pasada entera de `pnpm verify:tutorials`: hecha el 2026-12-10, las 79 en verde (76 a la primera; `props`, `spread-and-rest` y `observatory` tras el CLI-49 y el check del 143). Ese commit es la versión que se
  puede fijar.
- El test de colores de `node-deps` de la CLI: resuelto el 2026-12-10. Arranca servidores Vite reales y les daba 20 s fijos para su primera línea; con la máquina cargada el arranque en frío se los comía. Ahora tienen 60 s cada espera y 180 s el test.
