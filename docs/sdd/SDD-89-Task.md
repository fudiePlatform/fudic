# SDD-89 — Tareas

> **SDD:** [SDD-89 — La guía abierta](./SDD-89-guia-abierta.md)
> **Paquetes:** `@fudic/diagnostics` · `@fudic/config` · `@fudic/resolve` · `@fudic/compiler` ·
> `@fudic/vite` · `@fudic/language-server` · `@fudic/guide` · `@fudic/cli` · `web/` ·
> documentación y el tutorial `style-guide`
> **Rama:** `sdd-89-guia-abierta`, desde `web-publica`, en el mismo worktree; al cerrar se mergea
> en `web-publica`. Commit y push por fase.
> **Progreso:** 22 / 24 — `En curso`. Implementación, tests (fases 1–6, en verde), documentación y tutorial hechos. Tarea 23: hallazgos resueltos; falta el SDD a `Hecho` en el cierre. El cierre (24) lo hace otra sesión: ver «Para el cierre».

**Dos sesiones.** Esta sesión implementa y no se para entre fases; la sesión de tests escribe
los tests de cada fase en cuanto la fase tiene commit, sobre los criterios del SDD (§6). Cada
tarea dice qué tienen que probar sus tests. Los bugs que encuentre la sesión de tests los
arregla la implementación. La tarea queda `[x]` cuando su código está commiteado; la línea
**Progreso** dice además hasta dónde llegan los tests. El cierre (tarea 24) lo hace la implementación.

**El orden manda en tres puntos.**

- **Primero lo que lee las piezas y el marcador (fases 1 a 3).** `@fudic/guide` todavía trae su
  fuente y su favicon: nada cambia para quien no use `guide.pieces` ni `fudic:css`.
- **La web se pasa a la marca antes de vaciar `@fudic/guide` (tarea 11 antes que la 12).** La web
  precarga `@@fudic/guide/fonts/…`: si la fuente se va antes, su build da `FUD0363`.
- **La CLI va después de vaciar la guía (fase 5).** `fudic new` copia la marca de
  `templates/brand/`, que sale de los ficheros que deja la guía.

**Un motor, dos clientes (SDD §4.6).** Qué fichero de la guía gana para un proyecto vive en
`@fudic/resolve`, del que dependen `vite`, `cli` y `language-server`. Lo que necesita leer CSS
(`paints`, piezas adoptables) lo calcula el cliente con `@fudic/compiler`.

---

## Fase 1 — Diagnósticos y configuración

- [x] **1. `FUD1590`–`FUD1595`.**
  - Un fichero por código en `codes/`, con su `.md` de unas cinco líneas y su línea en `index.ts`,
    y el catálogo regenerado (`pnpm --filter @fudic/diagnostics catalog`) (SDD §3.8).
  - `FUD1591` con dos casos (`twice`, `outside-layout`) y el marcador `fudic:css`; `FUD1592`
    nombra el fichero y los dos paquetes; `FUD1593` nombra el nombre y las piezas que hay;
    `FUD1594` dice que se use `--project`; `FUD1595` dice que se den nombres o `--all`.
  - El mensaje de `FUD0725` (`problem: "guide"`) pasa a describir `{ "sheet" }` o `{ "pieces" }`.
  - *Tests:* cada código y cada caso, en `test/branches.test.ts`.
  - *Paquete:* `diagnostics`.
- [x] **2. `guide.pieces` en `fudic.json`.**
  - `GuideConfig` con `sheet?`, `pieces?` e `icon?` (SDD §3.5). Uno de `sheet` o `pieces`: los dos o
    ninguno es `FUD0725`. `pieces` es una ruta dentro del proyecto, como `sheet`.
  - Los lectores de `config.guide.sheet` (vite, compiler, language-server, cli) dejan de suponer
    que está: `typecheck` lo encuentra.
  - *Tests:* `pieces` solo, `sheet` solo, los dos, ninguno, ruta fuera del proyecto (criterio 13).
  - *Paquete:* `config`.

## Fase 2 — Las piezas

- [x] **3. El motor: qué fichero gana.**
  - En `@fudic/resolve`: dada la cadena de una entrada, la guía base (el paquete con
    `guide.sheet`) y un mapa de nombre de fichero a fichero que gana, aplicando las
    `guide.pieces` en el orden de la cadena (SDD §4.1). Una función dice si un paquete de la
    cadena depende de otro.
  - `FUD0740` para una carpeta `pieces` que no existe; `FUD1590` para un fichero que no sustituye
    nada ni lo importa un `guide.css` extraído; `FUD1592` para dos paquetes hermanos que extraen
    el mismo fichero (gana el último de la cadena).
  - *Tests:* app sobre librería sobre guía; hermanas; carpeta que falta; fichero huérfano; pieza
    nueva importada por un `guide.css` extraído (criterios 12–14).
  - *Paquete:* `resolve`.
- [x] **4. El build con las piezas.**
  - `vite` usa el motor: el aplanado resuelve cada `@import` al fichero que gana (un `@import` de un
    extraído que no está en la carpeta, en la guía base); un `url()` de un extraído, desde su
    carpeta; las piezas adoptables y los ficheros vigilados salen del mapa. La sustitución alcanza
    el `globalStyles` del paquete de la guía (`base.css`).
  - *Tests:* un proyecto con `@fudic/guide` y `src/guide` (`input.css`, `tokens.css`, `select.css`
    con su icono, `base.css`, un `guide.css` con `tag.css`) y un workspace con dos librerías
    hermanas; se comprueba el HTML y el CSS del build (criterios 9–14).
  - *Paquete:* `vite`.
- [x] **5. Las piezas en el editor.**
  - El completado de tokens y de nombres de pieza, e ir a la definición desde
    `shadowrootadoptedstylesheets`, leen el fichero que gana. `FUD1590` y `FUD1592` salen en el
    `fudic.json` del proyecto (SDD §4.4).
  - *Tests:* criterio 21 (la parte de piezas).
  - *Paquete:* `language-server`.

## Fase 3 — La hoja de la página

- [x] **6. El marcador `fudic:css`.**
  - `cssMarkerForm` al lado de `runtimeMarkerForm`: `fudic:css` y `fudic:css?inline`, nada más
    (SDD §3.6); otro `href` que empiece por `fudic:css` es `FUD0363`. `FUD1591` para dos en una
    página compuesta o uno fuera del `<head>` de un layout, en el build y en el editor.
  - *Tests:* criterio 20 y `FUD1591` en el editor (criterio 21).
  - *Paquetes:* `compiler`, `language-server`.
- [x] **7. Juntar la hoja de la página.**
  - Con el marcador, la guía y las hojas de documento del layout y de la ruta, podadas cada una,
    se concatenan en el orden de SDD §4.3: lo que entra (`<link>`, `<style>`, `media` envuelto en
    `@media`), lo que se queda aparte (otro origen, `public/`, otros atributos), el `?inline`
    propio que deja de decidir, y `css: "link"` que no saca los `<style>` juntados.
  - `fudic:css`: un `<link>` a un asset con hash (`<ruta>-<hash>.css`). `fudic:css?inline`: un
    `<style>` con nonce, `url()` reescritos con `base`, y la necesidad
    `{ "loads": "inline-style", "piece": "the page's stylesheet" }` en `.fudic/csp-needs.json`.
  - En desarrollo se poda y se junta como en el build; sin host que pode (render suelto), cada hoja
    en su elemento, en ese orden, en el sitio del marcador.
  - Sin marcador, como hoy: los goldens no cambian. `FUD0852` y `SheetUse`, por hoja de origen.
  - *Tests:* criterios 18 y 19, una ruta en desarrollo (la misma hoja juntada) y un render sin poda.
  - *Paquetes:* `compiler`, `vite`.
- [x] **8. La poda de `@font-face` mira toda la página.**
  - Las familias vivas salen de todas las hojas de documento de la página, no de cada una por
    separado, con marcador y sin él (SDD §4.2).
  - *Tests:* criterio 5.
  - *Paquete:* `compiler`.
- [x] **9. Las early hints.**
  - `EarlyHint` con `as: 'font'`, `type?` y `crossorigin?`; el emit recoge los
    `<link rel="preload" as="font">` del `<head>` compuesto, y `linkValue` los escribe. Orden: la
    hoja (si va enlazada; la juntada con `fudic:css`), las fuentes, los módulos. Ni favicon ni
    manifest (SDD §3.4).
  - *Tests:* criterio 3 (la parte de la hint) y el 18 (la hint de la hoja juntada, ninguna en
    línea).
  - *Paquetes:* `compiler`, `vite`.

## Fase 4 — `@fudic/guide` sin marca, y la web

- [x] **10. La plantilla de la marca.**
  - `packages/cli/templates/brand/`: `favicon.svg` (el `logo.svg` de hoy), `fonts.css` (los dos
    `@font-face` de `tokens.css`, con `url(./fonts/…)`), `fonts/inter-tight-wght-400-600.woff2` y
    `fonts/OFL-InterTight.txt`. Copiados de `@fudic/guide`, que los pierde en la tarea 12.
  - *Paquete:* `cli`.
- [x] **11. La marca de la web en `web/libs/ui`.**
  - `web/libs/ui/src/brand/` con la marca, exportada en su `package.json`. Los layouts de las tres
    apps la enlazan (por nombre de paquete o relativo dentro de `libs/ui`) y usan
    `fudic:css?inline`. Ningún enlace a `@fudic/guide/fonts` ni que cruce paquetes por disco.
  - Se comprueba con `pnpm build` y `pnpm preview` desde `web/`: las tres apps responden `200`, con
    la fuente, el favicon y la hoja en línea (criterio 25).
- [x] **12. `@fudic/guide` sin marca.**
  - Fuera `fonts/`, `logo.svg`, los `@font-face` de `tokens.css` y `guide.icon`; `files` y
    `exports` sin ellos; el README como dice el SDD §3.1 (criterio 1).
  - *Paquete:* `guide`.
- [x] **13. Lo que esperaba la marca dentro de la guía.**
  - Los tests de `vite`, `compiler` y `workbench` que contaban con el favicon o la fuente de
    `@fudic/guide` pasan a contar con su ausencia, o con una marca en su fixture. Es de la sesión
    de tests; la implementación arregla el código si algo falla por él.

## Fase 5 — La CLI

- [x] **14. `fudic new` con la marca.**
  - `src/brand/` desde `templates/brand/` y el layout del SDD §3.2, con `fudic:css?inline`. El
    snapshot de `new-compat` se regenera.
  - *Tests:* criterios 2, 3 y 4.
  - *Paquete:* `cli`.
- [x] **15. `fudic new --workspace` con `libs/brand`.**
  - `libs/brand` con su `package.json` (exports, dependencia de `@fudic/guide`), su `fudic.json`
    con `guide.pieces` y `src/guide/.gitkeep`. Cada app y librería que crea la CLI, en ese momento o
    después con `g app` / `g lib`, depende de `@<scope>/brand`, y sus layouts la enlazan con
    `@@<scope>/brand/…`.
  - *Tests:* criterios 6 y 7.
  - *Paquete:* `cli`.
- [x] **16. `fudic guide list`.**
  - El comando, su ayuda, la salida del SDD §4.5 y `--json`.
  - *Tests:* criterio 8.
  - *Paquete:* `cli`.
- [x] **17. `fudic guide eject`.**
  - Las piezas nombradas o `--all`, con lo que nombran sus `url()`; el fichero que gana hoy; la
    carpeta del proyecto, la librería del workspace con `guide.pieces` o `--project`; `guide.pieces`
    en el `fudic.json` si no tiene `guide`; colisión sin `--force`; `--dry-run`; `FUD1593`,
    `FUD1594`.
  - Sin nombres, en una terminal: la lista de `guide list` para elegir varias, con las extraídas
    marcadas; elegir ninguna sale con 0. Sin terminal: `FUD1595`. La lectura de la terminal se
    inyecta, para probarla sin una.
  - *Tests:* criterios 9, 10, 12, 14, 15, 16 y 17.
  - *Paquete:* `cli`.
- [x] **18. `g guide` y `add <guía>`.**
  - `g guide` es `guide eject --all` y no toca el `package.json`; `fudic add <guía>` sigue
    cambiando `@fudic/guide` por la otra guía (SDD §8.1.5). `templates/guide/` desaparece si ya no
    lo usa nadie.
  - *Tests:* criterio 17 con `g guide`; `add` sin cambios.
  - *Paquete:* `cli`.

## Fase 6 — Las acciones del editor

- [x] **19. Extraer una pieza desde su hoja.**
  - La acción «Extraer `<pieza>.css` al proyecto» en una hoja de la guía que gana para el
    proyecto: lo mismo que `eject` de esa pieza, con el mismo motor, y abre la copia (SDD §3.9.1).
  - *Tests:* criterio 22.
  - *Paquete:* `language-server` (y lo que haga falta compartir con `cli`).
- [x] **20. Copiar una pieza a una página.**
  - Sobre un elemento del markup de una ruta o un layout que una pieza pinta: copia las reglas de
    la pieza que gana al `<style>` del `<head>`, y lo crea si no lo hay; `url()` reescritos
    (SDD §3.9.2).
  - *Tests:* criterio 23.
  - *Paquete:* `language-server`.
- [x] **21. Copiar una pieza a un componente, y `FUD1440`.**
  - Sobre un nombre de `shadowrootadoptedstylesheets`: lo quita (y el atributo si queda vacío) y
    copia las reglas al `<style>` del componente, delante de las suyas; lo crea si no lo hay
    (SDD §3.9.3).
  - `FUD1440` no salta por un elemento que el `<style>` propio del componente pinta con un
    selector de tipo en el sujeto de una regla (`guide-adoption.ts`).
  - *Tests:* criterio 24.
  - *Paquetes:* `language-server`, `compiler`.

## Fase 7 — Documentación y cierre

- [x] **22. La documentación y el tutorial.**
  - La marca (con el recorte de una fuente), `fudic guide list` y `eject` (con y sin nombres), las
    acciones del editor, el orden de las piezas, `fudic:css` y las early hints, en las páginas de
    la guía de estilos, de las hojas de la página y de la CLI (`new`, `generate guide`, `guide`
    nueva). El tutorial `style-guide` rehecho, con su solución en `tutorials/style-guide/` sacada
    de una ejecución real (SDD §4.7).
- [ ] **23. Los hallazgos y el índice.**
  - «Resuelto el …» en los hallazgos 4 y 108 y en el CLI-23, y sus filas en
    `hallazgos-por-paquete.md` y la tabla «Avance». El SDD a `Hecho` y su fila de `INDEX.md`.
- [ ] **24. El cierre.**
  - *Para el cierre (2026-12-02).* Cobertura medida por la sesión de tests: diagnostics, config y
    resolve 100×4; compiler 99,60/99,04/99,64/99,82 (suelo 99,61/99,03/99,63/99,82: statements a
    0,01 por ramas defensivas de `rejectMisplacedCss` en `document/structure.ts`); vite
    99,40/96,98/99,55/99,62 (sobre su suelo); language-server 99,94/99,85/100/100, bajo su 100 por
    ramas inalcanzables de `services/guide-actions.ts` (`configText ?? {}`, `packageOf` sin
    `package.json`, `place` indefinido en página y componente): quitarlas o comentarlas; cli
    98,4/96,3 (umbral 80/75), con `brand.ts` al 100 salvo una rama de la línea 135. Fallos ajenos a
    SDD-89 en `pnpm test`: pares de fixes sin crear o rotos (FUD0058, 0096, 0097, 0161, 0295,
    0991, 1154, 1155, 1156, 1445).
  - `pnpm typecheck`, `pnpm test`, `pnpm build` (con los ejemplos y la web) y la cobertura de cada
    paquete tocado: al 100 los que nacieron al 100, y `compiler` y `vite` sin bajar de lo que tenían
    (criterio 26). Las coberturas de una en una: bajo carga fallan por tiempo dos tests que no
    tienen que ver. Merge de `sdd-89-guia-abierta` en `web-publica`.
