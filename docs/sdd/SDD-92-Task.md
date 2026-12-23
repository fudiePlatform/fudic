# SDD-92 — Tareas

> **SDD:** [SDD-92 — Publicar en cualquier sitio: páginas estáticas que se bastan solas, `fudic deploy` y Cloudflare](./SDD-92-publicar-en-cloudflare.md)
> **Paquetes:** `@fudic/vite` · `@fudic/transport` · `@fudic/server` · `@fudic/deploy` (nuevo) ·
> `@fudic/cloudflare` (nuevo) · `@fudic/config` · `@fudic/cli` · `@fudic/mcp` · `@fudic/diagnostics` ·
> la web de fudic · documentación y un tutorial
> **Rama:** propia desde `main`, en un worktree aislado; commit y push por fase.
> **Progreso:** 49 / 49 — `Hecho` (2026-12-23).
>
> **Orden.** Primero lo que vale para cualquier host: la página `ssg` terminada en el build y el
> servidor que solo lleva lo que se pinta en cada petición (fase 1). Después lo común a todo
> adaptador, probado con un adaptador de prueba (fase 2). Después Cloudflare (fases 3 a 6). Un
> segundo adaptador encuentra hechas las fases 1 y 2.

---

## Fase 0 — Lo que salió al medir (hecho en la sesión de la SDD)

- [x] **1. `setSourceMapsEnabled` dentro de un `try`** (`@fudic/vite`, `api-root.ts`), con su test.
- [x] **2. El módulo en línea de una página estática** (`@fudic/transport`, `static-page.ts`): un
  cargador que lo crea con su texto, por `createScript`; hash del texto y del cargador;
  `async = false` antes de los atributos. Tests al 100 %; probado en Chrome, Edge y Firefox.
  Sustituido por SDD-93 §8.2: sin cargador, el módulo en línea por su hash y lo que importa por
  `'self'`.
- [x] **3. Los e2e de `examples/basic`**: cabeceras (nonce en `/sesion/luis`; la estática con
  hashes, `ETag` y `304`) y `forms` (la cuenta de envíos se espera, por BUG-62).

## Fase 1 — La página `ssg` que se basta sola (cualquier host)

- [x] **4. La CSP de la página, partida** (`@fudic/transport`): de la CSP de `page.headers` con los
  hashes de la página, lo que vale en `<meta>` y lo que va en cabecera (`frame-ancestors`,
  `report-uri`, `sandbox`), con sus tests.
- [x] **5. El prerender escribe la página terminada** (`@fudic/vite`, §4.3): `staticPage`, el
  `<meta>` detrás de `<meta charset>` y antes de cualquier `<script>`, `<style>` o `<link>`; la que
  no se puede, con su marcador (criterios 1–4).
- [x] **6. `.fudic/edge/deploy.json`** (§3.2): `pages` con su `Link` y si es estática,
  `pageHeaders`, cabeceras, subidas, prefijo del runtime (criterio 6).
- [x] **7. `server.mjs` solo con lo que se pinta en cada petición** (§3.3), `renders: false` para el
  resto (criterio 7).
- [x] **8. `@fudic/server` sirve la página estática tal cual** (§3.4): `pageHeaders`, `Link`,
  `ETag`, `304`, su `103`; la no estática, con nonce como hoy (criterios 8, 9).
- [x] **9. En el navegador**: páginas de la web servidas como ficheros, en Chrome, Edge y Firefox,
  sin violaciones, con el runtime y la política `fudic`; contraprueba con un script no listado
  (criterio 5).
- [x] **10. `prerender: false`** construye y sirve sin páginas estáticas, en Node (criterio 10).

## Fase 2 — Lo común a todo adaptador

- [x] **11. `@fudic/deploy`**, paquete nuevo con umbrales al 100 % y
  `coverage.include: ['src/**/*.ts']`: `Adapter` (con su `schema`), `DeployUnit`, `FileKind`,
  `adapterFor` (`FUD0447`, `FUD1615`), `deployUnits` por `group`. Un adaptador de prueba en sus tests.
- [x] **12. `deploy` en `@fudic/config`** (§3.5): `target` y `group`; `deploy.<target>` con el
  `schema` de su adaptador; `FUD0725` (criterio 11).
- [x] **13. Los códigos comunes**: `FUD1610`, `FUD1614`, `FUD1615`, `FUD1620`, con su fichero, su
  `.md` y su línea en `index.ts`.
- [x] **14. `assetLayout`** (§4.2): cada `dist` bajo su `base`, el runtime fundido y unido en un
  workspace, el `FileKind` de cada fichero, `FUD1614` (criterios 15, 16).
- [x] **15. `headerPlan`** (§4.4): `assets.headers` con su `base`, `pageHeaders` por app, el `Link`
  por defecto y sus excepciones, `sw.headers`; `FUD1620` (criterio 19).
- [x] **16. El build y el dev preguntan al adaptador**: `external` y `devAliases`, probados con el
  adaptador de prueba.
- [x] **17. `fudic deploy`** con `--project` y `--dry-run`, por grupos; `FUD1610`; su ayuda
  (criterio 12).
- [x] **18. `fudic add <destino>`** con `--group`, y `--project` en un workspace.
- [x] **19. `fudic new --target <destino>`**: `AVAILABLE_TARGETS` desde los adaptadores; snapshot y
  ayuda.
- [x] **20. `fudic build` y `fudic preview` con adaptador**: `prepare` en el build; el `preview` del
  adaptador detrás del proxy de BUG-50.
- [x] **21. El MCP**: `fudic_status` con el destino y el grupo; `fudic_add` y `fudic_new` con los
  destinos (criterio 35).
- [x] **22. La guía del MCP, lo común**: la página `ssg` con su CSP en `<meta>`, `deploy`, `group` y
  `fudic deploy`, en inglés y en español, con ejemplos que compilan.

## Fase 3 — Cloudflare: lo que corre en el Worker (`@fudic/cloudflare/worker`)

- [x] **23. `@fudic/cloudflare`**, paquete nuevo con umbrales al 100 %; `@fudic/cloudflare/worker` se
  prueba en `workerd` y cuenta.
- [x] **24. `createWorker`** (§4.5): la app por el `base` más largo, `fetch` y `notFound`; el servidor
  una vez por isolate; `prerendered` por `env.ASSETS` para las no estáticas; el secreto de
  `process.env`; `onWarning` sin `FUD1604` (criterio 30); los servidores y los módulos de sus rutas,
  cargados en el ámbito global de `worker.mjs`, no en la primera petición.
- [x] **25. `r2Spool`** (§4.6): partes de 10 MB, el `File` que lee al usarse, `release` también tras
  un error a mitad (criterio 28).
- [x] **26. `@fudic/cloudflare/dev`**: `env` de `getPlatformProxy` con el fichero de Wrangler
  (criterio 29).

## Fase 4 — Cloudflare: el adaptador en Node (`@fudic/cloudflare`)

- [x] **27. Los códigos de Cloudflare**: `FUD1611`–`FUD1613` y `FUD1616`–`FUD1619`.
- [x] **28. El `schema` de `deploy.cloudflare`**: `limits` con los valores de los planes gratuitos.
- [x] **29. `_headers` desde `headerPlan`**: `**` → `*`, `! Nombre` donde una regla más específica
  gana, un valor vacío como `! Nombre`, `FUD1612` (criterios 17, 18).
- [x] **30. `prepare`** (§3.8): `worker.mjs`, `wrangler.json` con las claves de fudic (`FUD1611`,
  criterio 14), `assets/` con su `_headers`, `run_worker_first` solo para las páginas no estáticas,
  el binding de subidas si alguna app recibe ficheros.
- [x] **31. Los límites**: `FUD1613` y `FUD1618` (criterios 20, 23).
- [x] **32. El empaquetado de Wrangler** (`--dry-run --outdir`): `FUD1616` con fichero y línea,
  `FUD1617` (criterios 21, 22).
- [x] **33. `preview`**: `wrangler dev` con lo preparado.
- [x] **34. `deploy`**: bucket, secreto (`--secrets-file` temporal; uno existente no se toca),
  `wrangler deploy`, sus URLs, `FUD1619` (criterios 34, 38).
- [x] **35. `scaffold`**: el fichero de Wrangler, `@fudic/cloudflare` y `wrangler` con versión
  exacta, los tipos en el `tsconfig.json` (criterios 32, 33).
- [x] **36. `external` y `devAliases` de Cloudflare**: `cloudflare:*` y `cloudflare:workers`.
- [x] **37. `worker-configuration.d.ts`** al cambiar el fichero de Wrangler (criterio 24).
- [x] **38. La guía del MCP, Cloudflare**: el fichero de Wrangler, R2, `process.env`,
  `cloudflare:workers` y no leer del disco al servir.

## Fase 5 — La web de fudic y los ejemplos, en `workerd`

- [x] **39. Los diagnósticos de la web, sin disco** (§4.13): el catálogo de `.md` entra en el build;
  `@fudic/diagnostics/explain` acepta el catálogo cargado.
- [x] **40. La web de fudic con `deploy`**: el grupo `fudic` con `site`, `mcp` y `tutorials`; en
  `fudic preview` (criterio 25).
- [x] **41. `examples/basic` con `deploy`**: proyecto `cloudflare` en su Playwright contra
  `fudic preview`; el test de cancelación mira el bucket (criterios 26, 27).
- [x] **42. `examples/workspace`** en las dos formas (criterio 31): `node e2e.mjs
  --cloudflare=one|two`, las dos en el workflow `close`.
- [x] **43. Un proyecto nuevo** con `fudic new demo --target cloudflare` (criterio 32).

## Fase 6 — El despliegue real (con Pedro y su cuenta)

- [x] **44. La web de fudic publicada** con `fudic deploy` (criterio 36). Publicada en
  `workers.dev` salieron dos fallos (§8.2): la portada con dos `Link` (`_headers` en el orden de
  Cloudflare, arreglado) y el HTML sin `ETag` (se achacó a la zona de `workers.dev` sin comprobarlo; el 2026-12-17 sí lleva
  `ETag` y da `304`, §8.2; el `304` se medía en el
  dominio propio). Revisando lo publicado, dos más, arreglados: los mapas del runtime salían
  siempre (ahora, `build.sourcemap` de la app, y en la huella) y el grupo fundía el runtime de
  los ejemplos (ahora, solo de su carpeta común).
> **Aparcadas** (Pedro, 2026-12-17): 45 y 46 esperan al dominio propio; la fase 7 va antes.
> Retomadas el 2026-12-23 con fudic.dev activo, en la rama `sdd-92-despliegue-real` (sobre SDD-95).

- [x] **45. `examples/basic` publicado para medir y borrado después** (Pedro, 2026-12-11): solo
  para lo que no se ve en local (`request.signal`, criterio 37). El plan lo decide Pedro al
  publicar; medido, se borra. Su suite corre contra `wrangler dev` (tarea 41). Publicado en el plan
  gratuito en `basic.pedrohurt.workers.dev`, medido (§8.2) y borrado el 2026-12-23 con su bucket
  `basic-uploads` y la sonda `fudic-cpu-probe`.
- [x] **46. Lo que solo se ve publicado**: `request.signal` (37), el secreto en dos despliegues (38),
  el `103` en un dominio propio (39), Observatory A+ (40), HSTS y `FUD1604` (41), la CPU del Worker
  en el plan gratuito (42). Lo que falle se arregla aquí y se vuelve a medir. Medido en fudic.dev
  (§8.2): el `103` solo lleva la fuente (Cloudflare descarta los `modulepreload`); la primera
  petición de un isolate nuevo, 8–18 ms de CPU, sin ningún corte. Arreglado al medir: el código de
  servidor, cargado al arrancar; el `Link` de una página, fuera de los ficheros; el worker guarda lo
  que la primera visita cargó; con worker, lo que él guarda sin caché HTTP (`FUD1551` al revés); la
  web solo en fudic.dev, y `fudic deploy` da la URL de un dominio propio. El criterio 42 pide
  menos de 10 ms también en la primera petición de un isolate nuevo, y esa da 8–18 ms: Pedro lo da
  por cumplido así (2026-12-23), porque ninguna petición se cortó nunca. El `close` completo de la
  rama, en verde (run 51461711568, con lo último de SDD-95 traído), sin bajar ningún suelo.

## Fase 7 — Documentación y cierre

- [x] **47. La documentación** con la skill `capitulo-web`: la página `ssg` con su CSP en `<meta>`
  (`docs/security/csp` y el build), publicar con `fudic deploy`, Cloudflare. Hecho (2026-12-17):
  capítulo «Publicar» (`/docs/deploy`, `/docs/deploy/connectors`, `/docs/deploy/connectors/cloudflare`,
  con Conectores como apartado, Pedro), `cli/deploy` nueva, y al día `csp`, `headers`, `vite/build`
  (cómo se configuran los source maps), `server/running`, `configuration/generated`, `cli/add|new|build|preview`;
  sección MCP (`tools/add|new|status`) y la guía del MCP (`packages/mcp/guide`, en y es).
- [x] **48. El tutorial `cloudflare`** con la skill `tutorial-web` y ejecuciones reales (criterio 43).
  Hecho (2026-12-17): «Publicar en Cloudflare» entre `baseline` y `workspace`, con su solución en
  `tutorials/cloudflare/`; `add`, `build`, `preview` con `curl` y el `304`, y `deploy --dry-run`
  (`wrangler login` y `fudic deploy` sin salida: no se publicó `my-app`). Lighthouse 100 en todo.
  `csp` y `security-headers` rehechos con la CSP en `<meta>` y la cabecera corta; `observatory`,
  revisado sin cambios (la CSP sigue sumando 10). Salió el hallazgo 153 (`EBUSY` al preparar con
  la preview en marcha), arreglado.
- [x] **49. Las suites y el cierre**: `@fudic/deploy` y `@fudic/cloudflare` al 100 %; el resto sin
  bajar y lo nuevo al 100 %; `pnpm typecheck` y `pnpm build`; los hallazgos en
  `hallazgos-fudic.md`. Hecho (2026-12-17): el workflow `close` completo en verde (run 50076033487,
  `scope=all`), tras arreglar tres tests que esperaban la cabecera antigua de las páginas terminadas.
  El hallazgo 153, arreglado y anotado en `hallazgos-fudic.md` y `hallazgos-por-paquete.md`. En la
  misma sesión: conectores de cualquiera (`FUD1622`, `FUD1623`, «Escribir un conector») y el `ETag`
  de `workers.dev` medido (§8.2). La web, publicada de nuevo con todo. La SDD pasó a `Hecho`
  con las tareas 45 y 46, el 2026-12-23, con fudic.dev ya activo.
