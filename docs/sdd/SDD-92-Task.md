# SDD-92 — Tareas

> **SDD:** [SDD-92 — Publicar en Cloudflare: `fudic deploy` y sus adaptadores](./SDD-92-publicar-en-cloudflare.md)
> **Paquetes:** `@fudic/deploy` (nuevo) · `@fudic/cloudflare` (nuevo) · `@fudic/config` · `@fudic/vite` ·
> `@fudic/cli` · `@fudic/mcp` · `@fudic/diagnostics` · documentación y un tutorial
> **Rama:** propia desde `main`, en un worktree aislado; commit y push por fase.
> **Progreso:** 3 / 41 — `Listo` (2026-12-10).
>
> **Orden.** Primero lo común a cualquier adaptador (fase 1), probado con un adaptador de prueba
> que no sabe de ninguna plataforma; después Cloudflare (fases 2 a 5). Un segundo adaptador
> encuentra hecha la fase 1 y repite el equivalente de las fases 2 a 5. Las tareas que tenían una
> parte de cada se partieron en dos.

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

## Fase 1 — Lo común a todo adaptador

- [ ] **4. `@fudic/deploy`**, paquete nuevo con umbrales al 100 % en las cuatro métricas y
  `coverage.include: ['src/**/*.ts']`: `Adapter` (con su `schema`), `BuiltApp`, `DeployUnit`,
  `FileKind`, `adapterFor` (`FUD0447`, `FUD1615`), `deployUnits` por `group`. Un adaptador de
  prueba en sus tests, que sirve a las tareas de esta fase.
- [ ] **5. `deploy` en el esquema de `@fudic/config`** (§3.1): `target` y `group` (por defecto, el
  `id`); la sección `deploy.<target>` validada con el `schema` de su adaptador, `FUD0725` en las
  dos; su lector y sus tests (criterio 1).
- [ ] **6. Los códigos comunes en `@fudic/diagnostics`**: `FUD1610`, `FUD1614` y `FUD1615`, cada
  uno con su fichero, su `.md` y su línea en `index.ts`.
- [ ] **7. `.fudic/edge/deploy.json`** desde el plugin de Vite (§3.4): base, dist, `server.mjs`,
  cabeceras de los estáticos, si recibe ficheros y su mayor cuerpo, el prefijo del runtime.
- [ ] **8. `assetLayout`** (§4.3): cada `dist` bajo su `base`, el runtime fundido, la unión del
  runtime de todo el workspace, el `FileKind` de cada fichero, `FUD1614` (criterios 5, 8, 9).
- [ ] **9. `resolvedAssetHeaders`** (§4.4): las reglas de `assets.headers` de cada app con su
  `base` delante y "la más específica gana, cabecera a cabecera" ya resuelto, sin formato de
  ninguna plataforma.
- [ ] **10. El build y el dev preguntan al adaptador**: los imports que el build del servidor deja
  fuera (`Adapter.external`) y los alias de dev y de `@fudic/testing` (`Adapter.devAliases`),
  probados con el adaptador de prueba.
- [ ] **11. `fudic deploy`** con `--project` y `--dry-run`, por grupos; `FUD1610`; su ayuda.
- [ ] **12. `fudic add <destino>`** con `--group`, y `--project` en un workspace: escribe `deploy`
  y lo que diga el `scaffold` del adaptador.
- [ ] **13. `fudic new --target <destino>`**: `AVAILABLE_TARGETS` sale de los adaptadores; el
  snapshot de `new` y su ayuda.
- [ ] **14. `fudic build` y `fudic preview` con adaptador**: `prepare` de cada grupo con `deploy`
  en el build; en `preview`, el `preview` del adaptador detrás del proxy de BUG-50, dos apps de un
  grupo en un puerto (§4.12).
- [ ] **15. El MCP**: `fudic_status` con el destino y el grupo de cada app; `fudic_add` con los
  destinos; `fudic_new` con `--target` (criterio 27).
- [ ] **16. La guía del MCP, lo común**: capítulo de publicar (`deploy`, `group`, `fudic deploy`),
  en inglés y en español, con ejemplos que compilan.

## Fase 2 — Cloudflare: lo que corre en el Worker (`@fudic/cloudflare/worker`)

- [ ] **17. `@fudic/cloudflare`**, paquete nuevo con umbrales al 100 %; la parte de
  `@fudic/cloudflare/worker` se prueba en `workerd` y cuenta en la cobertura.
- [ ] **18. `createWorker`** (§4.2): la app por el `base` más largo; `fetch`, luego los estáticos
  con `staticHeaders` encima, luego `notFound`; el servidor una vez por isolate; `prerendered` por
  `env.ASSETS`; el secreto de `process.env`; `onWarning` sin `FUD1604` (criterio 22).
- [ ] **19. `r2Spool`** (§4.6): partes de 10 MB, el `File` que lee de R2 al usarse (`stream`,
  `arrayBuffer`, `text`, `slice`), `release` también tras un error a mitad (criterio 19).
- [ ] **20. `@fudic/cloudflare/dev`**: `env` de `getPlatformProxy` con el fichero de Wrangler de la
  app (criterio 20).

## Fase 3 — Cloudflare: el adaptador en Node (`@fudic/cloudflare`)

- [ ] **21. Los códigos de Cloudflare en `@fudic/diagnostics`**: `FUD1611`–`FUD1613` y
  `FUD1616`–`FUD1619`, con su fichero, su `.md` y su línea en `index.ts`.
- [ ] **22. El `schema` de `deploy.cloudflare`**: `limits` (`body`, `workerSize`, `files`) con los
  valores de los planes gratuitos por defecto.
- [ ] **23. `_headers` desde `resolvedAssetHeaders`** (§4.4): `**` → `*`, `! Nombre` donde una
  regla más específica gana, un valor vacío como `! Nombre`, `FUD1612` (criterio 7).
- [ ] **24. `prepare`** (§3.6): `worker.mjs`, `wrangler.json` como el del desarrollador más las
  claves de fudic (`FUD1611`, criterio 4), `run_worker_first` desde los `FileKind` (§4.1),
  `assets/` con su `_headers`, el binding de subidas solo si alguna app recibe ficheros.
- [ ] **25. Los límites en el build**: `FUD1613` con el campo y los valores, `FUD1618` por número de
  ficheros o por uno de más de 25 MiB (criterios 10, 13).
- [ ] **26. El empaquetado de Wrangler** (`--dry-run --outdir`): `FUD1616` con fichero y línea de
  `src/server` por el mapa, `FUD1617` con el tamaño comprimido (criterios 11, 12).
- [ ] **27. `preview`**: `wrangler dev` con lo preparado, en el puerto que le den.
- [ ] **28. `deploy`**: el bucket (`r2 bucket list`/`create`), el secreto (`secret list`;
  `--secrets-file` temporal que se borra; uno existente no se toca), `wrangler deploy`, sus URLs,
  `FUD1619` (criterios 26, 29).
- [ ] **29. `scaffold`**: el fichero de Wrangler (`compatibility_date` del día,
  `observability.enabled`), `@fudic/cloudflare` y `wrangler` con versión exacta, los tipos en el
  `tsconfig.json` (criterios 24, 25).
- [ ] **30. `external` y `devAliases` de Cloudflare**: `cloudflare:*` fuera del build del servidor y
  `cloudflare:workers` como `@fudic/cloudflare/dev` en dev y en los tests (criterios 20, 21).
- [ ] **31. `worker-configuration.d.ts`**: `wrangler types` cuando cambia el fichero de Wrangler,
  en el build y en dev (criterio 14).
- [ ] **32. La guía del MCP, Cloudflare**: el fichero de Wrangler, R2, `process.env` y
  `cloudflare:workers`, en inglés y en español.

## Fase 4 — Cloudflare: los ejemplos, en `workerd`

- [ ] **33. `examples/basic` con `deploy`**: se construye con `fudic build`; proyecto `cloudflare`
  en su Playwright contra `fudic preview`; el test de cancelación mira el bucket en ese proyecto
  (criterios 15–18).
- [ ] **34. `examples/workspace`** en las dos formas, un grupo para las dos apps y uno para cada
  una, con su suite (criterio 23).
- [ ] **35. Un proyecto nuevo** con `fudic new demo --target cloudflare`: build y preview sin tocar
  nada (criterio 24).

## Fase 5 — Cloudflare: el despliegue real (con Pedro y su cuenta)

- [ ] **36. `fudic deploy` de `examples/basic`** y la suite contra la URL pública, con el `413` de
  Cloudflare en la subida de 200 MB (criterio 28).
- [ ] **37. Lo que solo se ve desplegado**: el secreto en dos despliegues (29), `request.signal` con
  `/espera` (30), el `103` en un dominio propio con Early Hints (31), Observatory (32), HSTS y
  `FUD1604` (33). Lo que falle se arregla aquí y se vuelve a medir.

## Fase 6 — Documentación y cierre

- [ ] **38. La documentación**: el capítulo "Publicar en Cloudflare" con la skill `capitulo-web`;
  `docs/security/csp` (el módulo en línea con cargador) y la página del servidor.
- [ ] **39. El tutorial `cloudflare`** con la skill `tutorial-web` y ejecuciones reales, de
  `fudic new --target cloudflare` a `fudic deploy` (criterio 34).
- [ ] **40. Las suites**: `@fudic/deploy` y `@fudic/cloudflare` al 100 %; `vite`, `cli`, `config`,
  `mcp` y `diagnostics` sin bajar, con el código nuevo al 100 %; `pnpm typecheck` y `pnpm build`.
- [ ] **41. Los hallazgos y el cierre**: los de esta SDD en `hallazgos-fudic.md`, resueltos;
  `INDEX.md` (fila y registro), el SDD en `Hecho`.
