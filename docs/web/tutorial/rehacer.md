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
| 3 | snippets, attributes-and-classes, spread-and-rest, ref | Hecha | ver git log | 138, 62 vuelto a salir, `style:` sin documentar |
| 18 | security-headers, observatory, csp, trusted-types | En marcha: respaldan el A+ con 150 de HTTP Observatory (nº 128 y SDD-91) | | |
| 4 | raw, await, safe-urls | Pendiente | | |
| 5 | events, delegation, event-bus, route-events | Pendiente | | |
| 6 | signals, signal-store, signal-props, route-signals | Pendiente | | |
| 7 | lifecycle, hydration, client-components | Pendiente | | |
| 8 | scoped-styles, global-styles, style-guide | Pendiente | | |
| 9 | pages-and-layout, dynamic-routes, error-page, route-data | Pendiente | | |
| 10 | alternate-layouts, slow-pages, page-maps, early-hints | Pendiente | | |
| 11 | first-form, validation, submitting, file-upload | Pendiente | | |
| 12 | form-events, form-control, custom-rules | Pendiente | | |
| 13 | server-functions, task, json-api, server-types | Pendiente | | |
| 14 | middlewares, pipes, session, live-search, production-server | Pendiente | | |
| 15 | services, providers, server-di | Pendiente | | |
| 16 | two-languages, localized-urls, plurals-and-formats | Pendiente | | |
| 17 | service-worker, offline, isomorphic | Pendiente | | |
| 19 | caching, lighthouse, baseline, workspace | Pendiente | | |
| 20 | unit-tests, page-tests, load-tests, function-tests | Pendiente | | |
| 21 | form-tests, custom-terms, showcase, user-flows, history | Pendiente | | |
| 22 | mcp | Pendiente | | |

Además, de los hallazgos que salieron arreglando los de las tandas: 133, 134 y 135 (los
formateadores), también arreglados.

## Al terminar

- Una pasada entera de `pnpm verify:tutorials`. Con todo en verde, ese commit es la versión que se
  puede fijar.
- El test de colores de `node-deps` de la CLI, que falló una vez con la suite cargada: investigarlo
  con su error.
