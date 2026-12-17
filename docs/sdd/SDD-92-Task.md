# SDD-92 — Tareas

> **SDD:** [SDD-92 — Publicar en cualquier sitio: páginas estáticas que se bastan solas, `fudic deploy` y Cloudflare](./SDD-92-publicar-en-cloudflare.md)
> **Paquetes:** `@fudic/vite` · `@fudic/transport` · `@fudic/server` · `@fudic/deploy` (nuevo) ·
> `@fudic/cloudflare` (nuevo) · `@fudic/config` · `@fudic/cli` · `@fudic/mcp` · `@fudic/diagnostics` ·
> la web de fudic · documentación y un tutorial
> **Rama:** propia desde `main`, en un worktree aislado; commit y push por fase.
> **Progreso:** 43 / 49 — `Listo` (2026-12-10).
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
  Cloudflare, arreglado) y el HTML sin `ETag` (la zona de `workers.dev`; el `304` se mide en el
  dominio propio). Revisando lo publicado, dos más, arreglados: los mapas del runtime salían
  siempre (ahora, `build.sourcemap` de la app, y en la huella) y el grupo fundía el runtime de
  los ejemplos (ahora, solo de su carpeta común).
> **Aparcadas** (Pedro, 2026-12-17): 45 y 46 esperan al dominio propio; la fase 7 va antes.

- [ ] **45. `examples/basic` publicado para medir y borrado después** (Pedro, 2026-12-11): solo
  para lo que no se ve en local (`request.signal`, criterio 37). El plan lo decide Pedro al
  publicar; medido, se borra. Su suite corre contra `wrangler dev` (tarea 41).
- [ ] **46. Lo que solo se ve publicado**: `request.signal` (37), el secreto en dos despliegues (38),
  el `103` en un dominio propio (39), Observatory A+ (40), HSTS y `FUD1604` (41), la CPU del Worker
  en el plan gratuito (42). Lo que falle se arregla aquí y se vuelve a medir.

## Fase 7 — Documentación y cierre

- [x] **47. La documentación** con la skill `capitulo-web`: la página `ssg` con su CSP en `<meta>`
  (`docs/security/csp` y el build), publicar con `fudic deploy`, Cloudflare. Hecho (2026-12-17):
  capítulo «Publicar» (`/docs/deploy`, `/docs/deploy/connectors`, `/docs/deploy/connectors/cloudflare`,
  con Conectores como apartado, Pedro), `cli/deploy` nueva, y al día `csp`, `headers`, `vite/build`
  (cómo se configuran los source maps), `server/running`, `configuration/generated`, `cli/add|new|build|preview`;
  sección MCP (`tools/add|new|status`) y la guía del MCP (`packages/mcp/guide`, en y es).
- [ ] **48. El tutorial `cloudflare`** con la skill `tutorial-web` y ejecuciones reales (criterio 43).
  **Notas para la siguiente sesión** (Pedro lo pidió expresamente: la pausa de tutoriales no aplica):
  - Ya creado con la CLI: `web/apps/tutorials/src/routes/cloudflare.fud` (esqueleto vacío) y su
    `cloudflare.test.ts`. Falta escribirlo copiando `workspace.fud` como modelo.
  - Título «Publicar en Cloudflare», nivel `intermediate`, categoría Proyecto y build, **entre
    `baseline` y `workspace`**: tocar `projectNav` en `src/snippets/tutorials.fud`, el `pager` de
    `baseline` (next) y de `workspace` (prev), y la tarjeta `project` de `src/routes/index.fud`
    (3 tutoriales, resumen con «publicarla en Cloudflare»).
  - Pasos: 1. `npx @fudic/cli new my-app` y `cd my-app`; 2. `npx fudic add cloudflare`;
    3. `npx fudic build` (la página sale terminada con su CSP en `<meta>`, el grupo preparado en
    `.fudic/cloudflare/my-app`); 4. `npx fudic preview` + `curl -I` (200 con `etag` y la cabecera
    `script-src 'self' 'sha256-…' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`)
    y el `304` con `If-None-Match`; 5. `npx wrangler login` y `npx fudic deploy --dry-run`, y que
    `fudic deploy` publica y da la URL (sin salida inventada: no se publicó `my-app`).
  - Salidas reales ya sacadas de una ejecución con los paquetes finales, en el scratchpad de la
    sesión anterior (`tut5/`: `add.log`, `adddry.log`, `build.log`, `dry.log`). Si ya no están,
    repetir: `pnpm -r --filter "./packages/**" pack`, app con `node packages/cli/dist/bin.js new my-app
    --no-install --no-git`, `pnpm-workspace.yaml` con overrides a los tarballs, `pnpm install`,
    `npx fudic add cloudflare`, y dejar el `pnpm-workspace.yaml` solo con su `allowBuilds`.
    En Windows `fudic preview` deja huérfanos el proxy (4173) y `workerd`: pararlos por PID.
  - Solución en `tutorials/cloudflare/` (sin `node_modules`, `dist`, `.fudic`, `pnpm-lock.yaml`);
    lleva `wrangler.jsonc`, `worker-configuration.d.ts`, el `.gitignore` con `.dev.vars*` y `.wrangler/`.
  - Al acabar: vitest y build de `web/apps/tutorials`, `anchors.cjs` (`broken: 0`), Lighthouse,
    `docs/web/tutorial/README.md` (§3.15 fila nueva y registro §7).
  - **Además**: rehacer el tutorial `csp` (`tutorials/csp/`, `web/apps/tutorials/src/routes/csp.fud`):
    enseña la CSP de una página estática en la cabecera, y desde SDD-92 va en su `<meta>`, con la
    cabecera estricta compartida. Revisar también `observatory` y `security-headers` por lo mismo.
- [ ] **49. Las suites y el cierre**: `@fudic/deploy` y `@fudic/cloudflare` al 100 %; el resto sin
  bajar y lo nuevo al 100 %; `pnpm typecheck` y `pnpm build`; los hallazgos en
  `hallazgos-fudic.md`; `INDEX.md` y el SDD en `Hecho`.
  **Notas**: todo lo de 2026-12-17 está en §8.2 de la SDD (orden de `_headers`, mapas del runtime
  por `build.sourcemap` y en la huella, runtime fundido solo de la carpeta común, `'unsafe-inline'`
  en la plantilla, cabecera estricta de las páginas terminadas, Wrangler sin `peer`, rutas
  relativas en las salidas, `.gitignore`). Suites que se tocaron y pasan en local: `deploy` y
  `cloudflare` al 100 %, `cli`, `vite` (entera), `transport`, `server`, `config`, `diagnostics`,
  `mcp`, `language-server`. Falta la suite completa en el workflow `close` (no en local). La web
  publicada en `fudic.pedrohurt.workers.dev` lleva todo menos los últimos textos de `docs/security/csp`
  y `cli/add` (publicar de nuevo al cerrar). Lighthouse en producción: 0 avisos de CSP y 0 errores de
  consola; Observatory local: la CSP con +10 (la redirección necesita la lista de precarga real,
  que no se pudo bajar en la sesión; comprobarlo en la web de Observatory). Las tareas 45 y 46
  siguen aparcadas hasta el dominio propio.
