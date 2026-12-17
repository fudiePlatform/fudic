# SDD-94 — Tareas

> **SDD:** [SDD-94 — El contrato de un conector: un nombre, una versión, su referencia y un conector de ejemplo](./SDD-94-el-contrato-de-un-conector.md)
> **Paquetes:** `@fudic/deploy` · `@fudic/cloudflare` · `@fudic/cli` · `@fudic/mcp` · `@fudic/diagnostics` ·
> `@fudic/vite` · `examples/connector-folder` (nuevo) · la web de fudic
> **Rama:** propia, en un worktree aislado: desde `main` si SDD-92 ya está fundida, si no desde su
> rama; commit y push por fase.
> **Progreso:** 20 / 20 — `Hecho` (2026-12-17).
>
> **Orden.** Primero el contrato con su nombre y su número (fase 1), porque todo lo demás lo usa.
> Después lo que se añade: entornos, deshacer y `--json` (fase 2). Después el conector de ejemplo
> (fase 3), que la documentación enseña (fase 4). Lo que necesita la cuenta de Pedro va al final
> (fase 5).

---

## Fase 1 — Un nombre y un número

- [x] **1. `Connector` en `@fudic/deploy`** (§3.1): el tipo, `CONTRACT = 1`, `DeployOptions`;
  `adapter*` desaparece sin alias. Sus tests renombrados.
- [x] **2. `@fudic/deploy/host`** (§3.2): lo que solo usa fudic, en su entrada; la principal, solo lo
  de §3.1 (criterio 1).
- [x] **3. `connectorFor`** (§4.1): nombre y versión del paquete, y `FUD1630` en los tres casos, con
  paquetes de prueba (criterio 2).
- [x] **4. Los diagnósticos**: `FUD1630` y `FUD1631` con su fichero, su `.md` y su línea en
  `index.ts`; «connector» en `FUD0447`, `FUD0725` y `FUD1615`.
- [x] **5. Los que lo usan**: `@fudic/cloudflare` exporta `connector` con `contract`; la CLI, el
  plugin de Vite y el MCP importan de `/host`; ningún `adapter` queda en el repo (criterio 1).
- [x] **6. Lo que se carga, dicho** (§3.3): conector y versión en `build`, `preview` y `deploy`; la
  línea de `fudic add` para uno que no es de fudic (criterio 3).

## Fase 2 — Entornos, deshacer y `--json`

- [x] **7. `fudic deploy --env` y `--json`** (§3.3, §4.2): el flag, su ayuda, `options.env`, y el
  JSON de §3.3 también con `--dry-run` y con error (criterio 4).
- [x] **8. `version` y `undo`** en `DeployResult`, enseñados tras publicar.
- [x] **9. Cloudflare por entornos** (§3.4, §4.3): el bloque `env.<name>` completo en
  `wrangler.json`, `FUD1611` dentro de cada `env`, `--env` a Wrangler, secreto y bucket por
  entorno, `FUD1631`; empaquetado con `--dry-run --outdir` (criterio 5).
- [x] **10. Cloudflare: `version` y `undo`** del id que imprime Wrangler.

## Fase 3 — `examples/connector-folder`

- [x] **11. El paquete** con umbrales al 100 % y `coverage.include: ['src/**/*.ts']`: `prepare`,
  `preview`, `deploy` (versiones, `current`, entornos, secreto una vez, `undo`, `dryRun`),
  `scaffold`, `external`, `devAliases`, el `maxFiles` con `FUD1622`; tests con un `DeployIo` falso.
- [x] **12. Su app de prueba de punta a punta** (criterio 7): `add`, `build`, `preview` con `200`,
  `ETag`, `304` y una ruta de servidor; `deploy` dos veces, `--env`, `undo`, `--dry-run`; en el
  workflow `close`.

## Fase 4 — La documentación

- [x] **13. `/docs/reference/deploy`** con la skill `capitulo-web` (§4.4): cada exportación con sus
  campos y un ejemplo; en el índice de la referencia; su test contra las exportaciones del paquete
  (criterio 8).
- [x] **14. «Escribir un conector», rehecha** con la skill `capitulo-web`: el ejemplo fichero a
  fichero, sus tests, la app de prueba con salidas reales, «Versiones del contrato» y «Lo que un
  conector puede hacer»; el test que compara cada bloque con su fichero (criterio 9).
- [x] **15. «Conectores», «Cloudflare» y `cli/deploy`**: `--env`, deshacer, `--json`, lo que un
  conector puede hacer; en «Cloudflare», entornos y `wrangler rollback`.
- [x] **16. La guía del MCP** (en y es) y `tools/add|new|status`: «connector».
- [x] **17. Lighthouse 100** en lo nuevo y lo rehecho (criterio 11).

## Fase 5 — Con Pedro y su cuenta

- [x] **18. `.github/workflows/deploy-web.yml`**, a mano: instala, `fudic deploy --json` con
  `CLOUDFLARE_API_TOKEN` y `curl` a cada URL. Corrido de verdad; sale tal cual en «Cloudflare»
  (criterio 10). Hecho (2026-12-17): run 50162971871 en verde, publica
  `https://fudic.pedrohurt.workers.dev` (versión `8fcb7484-e903-400f-a121-d58735f4b8b8`) y la URL
  responde. Salieron dos fallos del workflow, propios del monorepo: `pnpm install` no enlaza el
  `fudic` de una CLI sin `dist` (ahora `pnpm rebuild --filter web` tras el build) y, con `--json`,
  un `Publish` fallido dejaba el log vacío (el JSON se imprime siempre). En «Cloudflare», la
  plantilla del token pide una zona: sin dominio propio, se borra su política de zona.
- [x] **19. Staging y deshacer, publicados** (criterio 6): la web en `--env staging`, su Worker y su
  secreto, la de por defecto sin cambios; `undo` ejecutado vuelve a la versión anterior. Lo que
  salga, en las páginas de la fase 4.
- [x] **20. Las suites y el cierre**: el workflow `close` completo en verde, `pnpm typecheck` y
  `pnpm build`; los hallazgos en `hallazgos-fudic.md`; el índice y el registro de progreso. Hecho
  (2026-12-17): `close` con `scope=all` en verde (run 50141599111, sobre 05aa3f50). Frente a la base
  (run 50076033487), `vite`, `compiler` y `transport` iguales y `cli` sube (líneas 98,59→98,66,
  ramas 96,63→96,82); `fudic-connector-folder` al 100. El hallazgo 154, arreglado y anotado. **La
  SDD sigue en `Listo`**: pasa a `Hecho` con la tarea 18, que solo corre con el workflow en `main`.
