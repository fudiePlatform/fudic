# SDD-89 — Tareas

> **SDD:** [SDD-89 — La guía abierta](./SDD-89-guia-abierta.md)
> **Paquetes:** `@fudic/diagnostics` · `@fudic/config` · `@fudic/resolve` · `@fudic/compiler` ·
> `@fudic/vite` · `@fudic/language-server` · `@fudic/guide` · `@fudic/cli` · `web/` ·
> documentación y el tutorial `style-guide`
> **Rama:** `sdd-89-guia-abierta`, desde `main`.
> **Progreso:** 0 / 22 — `Listo`.

**El orden manda en tres puntos.**

- **Primero lo que lee las piezas y el marcador (fases 1 a 3).** `@fudic/guide` todavía trae su
  fuente y su favicon: nada cambia para quien no use `guide.pieces` ni `fudic:guide`.
- **La web se pasa a la marca antes de vaciar `@fudic/guide` (tarea 12 antes que la 13).** La web
  precarga `@@fudic/guide/fonts/…`: si la fuente se va antes, su build da `FUD0363`.
- **La CLI va después de vaciar la guía (fase 5).** `fudic new` copia la marca de
  `templates/brand/`, que sale de los ficheros que deja la guía.

---

## Fase 1 — Diagnósticos y configuración

- [ ] **1. `FUD1590`–`FUD1594`.**
  - Un fichero por código en `codes/`, con su `.md` de unas cinco líneas y su línea en `index.ts`,
    y el catálogo regenerado (`pnpm --filter @fudic/diagnostics catalog`) (SDD §3.8).
  - `FUD1591` con dos casos (`twice`, `outside-layout`); `FUD1592` nombra la pieza y los dos
    paquetes; `FUD1593` nombra el nombre y las piezas que hay; `FUD1594` dice que se use
    `--project`.
  - El mensaje de `FUD0725` (`problem: "guide"`) pasa a describir `{ "sheet" }` o `{ "pieces" }`.
  - *Depende de:* —.
  - *Paquete:* `diagnostics`.
  - *Ficheros:* `src/codes/FUD1590.ts`–`FUD1594.ts` y sus `.md`, `src/codes/FUD0725.ts`,
    `src/index.ts`, `src/catalog.generated.ts`, `test/branches.test.ts`.
- [ ] **2. `guide.pieces` en `fudic.json`.**
  - `GuideConfig` con `sheet?`, `pieces?` e `icon?` (SDD §3.5). Uno de `sheet` o `pieces`: los dos o
    ninguno es `FUD0725`. `pieces` es una ruta dentro del proyecto, como `sheet`.
  - Los lectores de `config.guide.sheet` (vite, compiler, language-server, cli) dejan de suponer
    que está: `typecheck` lo encuentra.
  - *Depende de:* 1.
  - *Paquete:* `config`.
  - *Ficheros:* `src/read.ts`, su test.

## Fase 2 — Las piezas

- [ ] **3. La guía de una entrada, con sus sustituciones.**
  - `readPackageGuide` lee la guía base, y una función nueva aplica las `guide.pieces` de la cadena
    en su orden (SDD §4.1): un mapa de nombre de fichero a fichero que gana. El aplanado, las piezas
    adoptables y los `reads` salen de ese mapa.
  - Un `@import` de un fichero extraído que no está en la carpeta resuelve en la guía base; un
    `url()` de un fichero extraído, desde su carpeta.
  - La sustitución alcanza el `globalStyles` del paquete de la guía: `base.css` extraído llega a
    cada componente (criterio 11).
  - `FUD0740` para una carpeta `pieces` que no existe; `FUD1590` para un fichero que no sustituye
    nada; `FUD1592` para dos paquetes hermanos que extraen el mismo fichero (una función de
    `@fudic/resolve` dice si un paquete de la cadena depende de otro).
  - *Depende de:* 2.
  - *Paquetes:* `vite`, `resolve`.
  - *Ficheros:* `vite/src/guide.ts`, `vite/src/styles.ts`, `resolve/src/libraries.ts`, sus tests.
- [ ] **4. Los criterios 9 a 14 en un build.**
  - Un proyecto de test con `@fudic/guide` y una carpeta `src/guide` (`input.css`, `tokens.css`,
    `select.css` con su icono, `base.css`, un `guide.css` con `tag.css`), y un workspace con dos
    librerías hermanas. Se comprueba el HTML y el CSS del build.
  - *Depende de:* 3.
  - *Paquete:* `vite`.
  - *Ficheros:* `test/guide-pieces.test.ts` y su fixture.
- [ ] **5. Las piezas en el editor.**
  - El completado de tokens y de nombres de pieza, e ir a la definición desde
    `shadowrootadoptedstylesheets`, leen el fichero que gana. `FUD1590` y `FUD1592` salen en el
    `fudic.json` del proyecto (SDD §4.3).
  - *Depende de:* 3.
  - *Paquete:* `language-server`.
  - *Ficheros:* `src/project-config.ts`, `src/services/guide-pieces.ts` y los del completado de
    estilos, sus tests.

## Fase 3 — El marcador, la fuente y las early hints

- [ ] **6. El marcador `fudic:guide`.**
  - `guideMarkerForm` al lado de `runtimeMarkerForm`: `fudic:guide` y `fudic:guide?inline`, y nada
    más (SDD §3.6). `FUD1591` para dos en una página compuesta o uno fuera del `<head>` de un layout.
  - *Depende de:* 1.
  - *Paquete:* `compiler`.
  - *Ficheros:* `src/emit/parts.ts`, `src/emit/layout.ts`, `src/document/structure.ts`, sus tests.
- [ ] **7. La guía en su sitio, enlazada o en línea.**
  - El emit pone la guía donde está el marcador: `<link>` o `<style nonce>`, con los `url()`
    reescritos a la URL pública con `base`. Sin marcador, como hoy (los goldens no cambian).
  - Con la guía en línea, la necesidad `{ "loads": "inline-style", "piece": "the style guide" }`
    va a `.fudic/csp-needs.json`.
  - *Depende de:* 6.
  - *Paquetes:* `compiler`, `vite`.
  - *Ficheros:* `compiler/src/emit/page-sheets.ts`, `compiler/src/emit/layout.ts`,
    `vite/src/plugin.ts`, sus tests y los goldens de una ruta con cada forma.
- [ ] **8. La poda de `@font-face` mira toda la página.**
  - Las familias vivas salen de todas las hojas de documento de la página, no de cada una por
    separado (SDD §4.2, criterio 5).
  - *Depende de:* —.
  - *Paquete:* `compiler`.
  - *Ficheros:* `src/emit/prune.ts`, `src/emit/page-sheets.ts`, sus tests.
- [ ] **9. La early hint de la fuente.**
  - `EarlyHint` con `type?` y `crossorigin?`; el emit recoge los `<link rel="preload" as="font">`
    del `<head>` compuesto, y `linkValue` los escribe (SDD §3.4).
  - *Depende de:* —.
  - *Paquetes:* `compiler`, `vite`.
  - *Ficheros:* `compiler/src/emit/page-sheets.ts`, `vite/src/hints.ts`, sus tests.
- [ ] **10. `FUD1591` en el editor.**
  - El language server lo dice como el build, sobre el marcador.
  - *Depende de:* 6.
  - *Paquete:* `language-server`.
  - *Ficheros:* lo que ya publica los diagnósticos del compilador; su test.

## Fase 4 — `@fudic/guide` sin marca, y la web

- [ ] **11. La plantilla de la marca.**
  - `packages/cli/templates/brand/`: `favicon.svg` (el `logo.svg` de hoy), `fonts.css` (los dos
    `@font-face` de `tokens.css`, con `url(./fonts/…)`), `fonts/inter-tight-wght-400-600.woff2` y
    `fonts/OFL-InterTight.txt`. Copiados de `@fudic/guide`, que los pierde en la tarea 13.
  - *Depende de:* —.
  - *Paquete:* `cli`.
  - *Ficheros:* `templates/brand/*`, `package.json` (`files`).
- [ ] **12. La marca de la web en `web/libs/ui`.**
  - `web/libs/ui/src/brand/` con la marca, exportada en su `package.json`. Los layouts de las tres
    apps la enlazan con `@@web/ui/brand/…` (o relativo, dentro de `libs/ui`) y usan
    `fudic:guide?inline`. Ningún enlace a `@fudic/guide/fonts` ni que cruce paquetes por disco.
  - Se comprueba con `pnpm build` y `pnpm preview` desde `web/`: las tres apps responden `200`, con
    la fuente, el favicon y la guía en línea (criterio 19).
  - *Depende de:* 7, 8, 9, 11.
  - *Ficheros:* `web/libs/ui/src/brand/*`, `web/libs/ui/package.json`, los layouts de
    `web/libs/ui/src/layouts/` y los de las apps que los tengan.
- [ ] **13. `@fudic/guide` sin marca.**
  - Fuera `fonts/`, `logo.svg`, los `@font-face` de `tokens.css` y `guide.icon`; `files` y
    `exports` sin ellos; el README como dice el SDD §3.1 (criterio 1).
  - *Depende de:* 12.
  - *Paquete:* `guide`.
  - *Ficheros:* `packages/guide/*`.
- [ ] **14. Lo que esperaba la marca dentro de la guía.**
  - Los tests de `vite`, `compiler` y `workbench` que contaban con el favicon o la fuente de
    `@fudic/guide` pasan a contar con su ausencia, o con una marca en su fixture.
  - *Depende de:* 13.
  - *Paquetes:* los que fallen en `pnpm test`.

## Fase 5 — La CLI

- [ ] **15. `fudic new` con la marca.**
  - `src/brand/` desde `templates/brand/` y el layout del SDD §3.2, con `fudic:guide?inline`
    (criterios 2, 3 y 4). El snapshot de `new-compat` se regenera.
  - *Depende de:* 11, 13.
  - *Paquete:* `cli`.
  - *Ficheros:* `src/plans/scaffold.ts`, `src/plans/new.ts`, `templates/layout*.fud`, sus tests.
- [ ] **16. `fudic new --workspace` con `libs/brand`.**
  - `libs/brand` con su `package.json` (exports, dependencia de `@fudic/guide`), su `fudic.json`
    con `guide.pieces` y `src/guide/.gitkeep`. Cada app y librería que crea la CLI, en ese momento o
    después con `g app` / `g lib`, depende de `@<scope>/brand`, y sus layouts la enlazan con
    `@@<scope>/brand/…` (criterios 6 y 7).
  - *Depende de:* 15.
  - *Paquete:* `cli`.
  - *Ficheros:* `src/plans/workspace.ts`, `src/plans/app.ts`, `src/plans/lib.ts`, sus tests.
- [ ] **17. `fudic guide list`.**
  - El comando, su ayuda, la salida del SDD §4.4 y `--json` (criterio 8).
  - *Depende de:* 3.
  - *Paquete:* `cli`.
  - *Ficheros:* `src/args.ts`, `src/run.ts`, `src/plans/guide-list.ts`, `src/help/*`, sus tests.
- [ ] **18. `fudic guide eject`.**
  - Las piezas nombradas o `--all`, con lo que nombran sus `url()`; el fichero que gana hoy; la
    carpeta del proyecto, la librería del workspace con `guide.pieces` o `--project`; `guide.pieces`
    en el `fudic.json` si no tiene `guide`; colisión sin `--force`; `--dry-run`; `FUD1593` y
    `FUD1594` (criterios 9, 10, 12, 14, 15 y 16).
  - *Depende de:* 3, 17.
  - *Paquete:* `cli`.
  - *Ficheros:* `src/plans/guide.ts`, `src/plans/guide-files.ts`, `src/args.ts`, `src/run.ts`,
    `src/help/*`, sus tests.
- [ ] **19. `g guide` y `add <guía>`.**
  - `g guide` es `guide eject --all` y no toca el `package.json`; `fudic add <guía>` sigue
    cambiando `@fudic/guide` por la otra guía (SDD §8.1.5). `templates/guide/` desaparece si ya no
    lo usa nadie.
  - *Depende de:* 18.
  - *Paquete:* `cli`.
  - *Ficheros:* `src/plans/guide.ts`, `src/plans/add.ts`, `templates/guide/*`, sus tests.

## Fase 6 — Documentación y cierre

- [ ] **20. La documentación y el tutorial.**
  - La marca (con el recorte de una fuente), `fudic guide list` y `eject`, el orden de las piezas,
    el marcador y la early hint de la fuente, en las páginas de la guía de estilos y de la CLI
    (`new`, `generate guide`, `guide` nueva). El tutorial `style-guide` rehecho, con su solución en
    `tutorials/style-guide/` sacada de una ejecución real (SDD §4.5).
  - *Depende de:* 15–19.
  - *Ficheros:* `web/apps/site/src/routes/docs/…`, `web/apps/tutorials/src/routes/style-guide.fud`,
    `tutorials/style-guide/`.
- [ ] **21. Los hallazgos y el índice.**
  - «Resuelto el …» en los hallazgos 4 y 108 y en el CLI-23, y sus filas en
    `hallazgos-por-paquete.md` y la tabla «Avance». El SDD a `Hecho` y su fila de `INDEX.md`.
  - *Depende de:* 20.
  - *Ficheros:* `docs/web/hallazgos-fudic.md`, `docs/web/hallazgos-cli.md`,
    `docs/web/hallazgos-por-paquete.md`, `docs/sdd/INDEX.md`, este fichero.
- [ ] **22. El cierre.**
  - `pnpm typecheck`, `pnpm test`, `pnpm build` (con los ejemplos y la web) y la cobertura de cada
    paquete tocado: al 100 los que nacieron al 100, y `compiler` y `vite` sin bajar de lo que tenían
    (criterio 20). Las coberturas de una en una: bajo carga fallan por tiempo dos tests que no
    tienen que ver.
  - *Depende de:* todas.
