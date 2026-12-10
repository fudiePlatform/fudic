# SDD-92 — Tareas

> **SDD:** [SDD-92 — Publicar en Cloudflare: `fudic deploy` y sus adaptadores](./SDD-92-publicar-en-cloudflare.md)
> **Paquetes:** `@fudic/deploy` (nuevo) · `@fudic/cloudflare` (nuevo) · `@fudic/config` · `@fudic/vite` ·
> `@fudic/cli` · `@fudic/mcp` · `@fudic/diagnostics` · documentación y un tutorial
> **Rama:** propia desde `main`, en un worktree aislado; commit y push por fase.
> **Progreso:** 3 / 38 — `Listo` (2026-12-10).

---

## Fase 0 — Lo que salió al medir (hecho en la sesión de la SDD)

- [x] **1. `setSourceMapsEnabled` dentro de un `try`** (`@fudic/vite`, `api-root.ts`), con su test
  en `api-units.test.ts` (un `process` que lanza, como el de Cloudflare).
- [x] **2. El módulo en línea de una página estática** (`@fudic/transport`, `static-page.ts`): un
  cargador que crea el módulo con su texto, por `createScript`; hash del texto y del cargador;
  `async = false` antes de los atributos. Tests en `static-page.test.ts`, el fichero al 100 %;
  probado en Chrome, Edge y Firefox con `/vivo`.
- [x] **3. Los e2e de `examples/basic`**: cabeceras (el nonce en `/sesion/luis`; la estática, con
  hashes, `ETag` y `304`) y `forms` (la cuenta de envíos se espera: BUG-62 repite el que llega
  antes que las reglas). 12 de 12 en Node y en el Worker, con la máquina cargada.

## Fase 1 — El contrato y la configuración

- [ ] **4. `@fudic/deploy`**, paquete nuevo con umbrales al 100 % en las cuatro métricas y
  `coverage.include: ['src/**/*.ts']`: `Adapter` (con su `schema`), `BuiltApp`, `DeployUnit`,
  `FileKind`, `adapterFor`
  (`FUD0447`, `FUD1615`), `deployUnits`.
- [ ] **5. `deploy` en el esquema de `@fudic/config`** (§3.1): `target` y `group`; la sección de
  cada destino validada con el `schema` de su adaptador (la de Cloudflare, `limits` con sus valores
  por defecto); su lector y sus tests (criterio 1).
- [ ] **6. `FUD1610`–`FUD1619` en `@fudic/diagnostics`**: un fichero y su `.md` por código, y su
  línea en `index.ts`.
- [ ] **7. `.fudic/edge/deploy.json`** desde el plugin de Vite (§3.4): base, dist, `server.mjs`,
  cabeceras de los estáticos, si recibe ficheros y su mayor cuerpo, el prefijo del runtime.
- [ ] **8. `assetLayout`** (§4.3): cada `dist` bajo su `base`, el runtime fundido, la unión del
  runtime de todo el workspace, `FUD1614` (criterios 5, 8, 9).
- [ ] **9. `resolvedAssetHeaders` y su traducción a `_headers`** (§4.4): `**` → `*`, el `base`
  delante, `! Nombre` donde una regla más específica gana, un valor vacío como `! Nombre`,
  `FUD1612` (criterio 7).

## Fase 2 — Lo que corre en el Worker (`@fudic/cloudflare/worker`)

- [ ] **10. `@fudic/cloudflare`**, paquete nuevo con umbrales al 100 %; la parte de `@fudic/cloudflare/worker` se
  prueba en `workerd` y cuenta en la cobertura.
- [ ] **11. `createWorker`** (§4.2): la app por el `base` más largo; `fetch`, luego los estáticos
  con `staticHeaders` encima, luego `notFound`; el servidor una vez por isolate; `prerendered` por
  `env.ASSETS`; el secreto de `process.env`; `onWarning` sin `FUD1604` (criterio 22).
- [ ] **12. `r2Spool`** (§4.6): partes de 10 MB, el `File` que lee de R2 al usarse (`stream`,
  `arrayBuffer`, `text`, `slice`), `release` también tras un error a mitad (criterio 19).
- [ ] **13. `@fudic/cloudflare/dev`**: `env` de `getPlatformProxy` con el fichero de Wrangler de la
  app (criterio 20).

## Fase 3 — El adaptador en Node (`@fudic/cloudflare`)

- [ ] **14. `prepare`** (§3.6): `worker.mjs`, `wrangler.json` como el del desarrollador más las
  claves de fudic (`FUD1611`, criterio 4), `run_worker_first` con sus negaciones, `assets/` con su
  `_headers`, el binding de subidas solo si alguna app recibe ficheros.
- [ ] **15. Los límites en el build**: `FUD1613` con el campo y los valores, `FUD1618` por número de
  ficheros o por uno de más de 25 MiB (criterios 10, 13).
- [ ] **16. El empaquetado de Wrangler** (`--dry-run --outdir`): `FUD1616` con fichero y línea de
  `src/server` por el mapa, `FUD1617` con el tamaño comprimido (criterios 11, 12).
- [ ] **17. `preview`**: `wrangler dev` con lo preparado, en el puerto que le den.
- [ ] **18. `deploy`**: el bucket (`r2 bucket list`/`create`), el secreto (`secret list`;
  `--secrets-file` temporal que se borra; uno existente no se toca), `wrangler deploy`, sus URLs,
  `FUD1619` (criterios 26, 29).
- [ ] **19. `scaffold`**: el fichero de Wrangler (`compatibility_date` del día,
  `observability.enabled`), `@fudic/cloudflare` y `wrangler` con versión exacta, los tipos en el
  `tsconfig.json`.

## Fase 4 — El build y el dev (`@fudic/vite`)

- [ ] **20. `cloudflare:*` como import en el build del servidor** (`Adapter.external`).
- [ ] **21. `cloudflare:workers` en dev y en `@fudic/testing`**: el alias de `devAliases` (criterios
  20, 21).
- [ ] **22. `worker-configuration.d.ts`**: `wrangler types` cuando cambia el fichero de Wrangler,
  en el build y en dev (criterio 14).

## Fase 5 — La CLI

- [ ] **23. `fudic deploy`** con `--project` y `--dry-run`, por unidades; `FUD1610`; su ayuda.
- [ ] **24. `fudic add cloudflare`** con `--group`, y `--project` en un workspace (criterio 25).
- [ ] **25. `fudic new --target cloudflare`**; `AVAILABLE_TARGETS` con `cloudflare`; el snapshot de
  `new` y su ayuda (criterio 24).
- [ ] **26. `fudic build`** prepara y comprueba las apps con `deploy`; **`fudic preview`** las sirve
  en `wrangler dev`, detrás del proxy de BUG-50, dos apps de un Worker en un puerto (§4.12).

## Fase 6 — El MCP

- [ ] **27. `fudic_status`** con el destino y el Worker de cada app; **`fudic_add`** con
  `cloudflare`; **`fudic_new`** con `--target cloudflare` (criterio 27).
- [ ] **28. La guía del MCP**: capítulo de publicar, en inglés y en español, con ejemplos que
  compilan.

## Fase 7 — Los ejemplos, en `workerd`

- [ ] **29. `examples/basic` con `deploy`**: se construye con `fudic build`; proyecto `cloudflare`
  en su Playwright contra `fudic preview`; el test de cancelación mira el bucket en ese proyecto
  (criterios 15–18).
- [ ] **30. `examples/workspace`** en las dos formas, un Worker para las dos apps y uno para cada
  una, con su suite (criterio 23).
- [ ] **31. Un proyecto nuevo** con `fudic new demo --target cloudflare`: build y preview sin tocar
  nada (criterio 24).
- [ ] **32. Las suites de `@fudic/deploy` y `@fudic/cloudflare` al 100 %**; las de `vite`, `cli`,
  `config`, `mcp` y `diagnostics` sin bajar, con el código nuevo al 100 %; `pnpm typecheck` y
  `pnpm build`.

## Fase 8 — El despliegue real (con Pedro y su cuenta de Cloudflare)

- [ ] **33. `fudic deploy` de `examples/basic`** y la suite contra la URL pública, con el `413` de
  Cloudflare en la subida de 200 MB (criterio 28).
- [ ] **34. Lo que solo se ve desplegado**: el secreto en dos despliegues (29), `request.signal` con
  `/espera` (30), el `103` en un dominio propio con Early Hints (31), Observatory (32), HSTS y
  `FUD1604` (33). Lo que falle se arregla aquí y se vuelve a medir.

## Fase 9 — Documentación y cierre

- [ ] **35. La documentación**: el capítulo "Publicar en Cloudflare" con la skill `capitulo-web`;
  `docs/security/csp` (el módulo en línea con cargador) y la página del servidor.
- [ ] **36. El tutorial `cloudflare`** con la skill `tutorial-web` y ejecuciones reales, de
  `fudic new --target cloudflare` a `fudic deploy` (criterio 34).
- [ ] **37. Los hallazgos** de esta SDD en `hallazgos-fudic.md`, resueltos.
- [ ] **38. Cierre.** `INDEX.md` (fila y registro), el SDD en `Hecho`.
