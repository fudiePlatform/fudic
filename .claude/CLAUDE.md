# CLAUDE.md

Guía para Claude Code al trabajar en este repositorio. Léela antes de tocar código
o specs.

## Qué es este proyecto

**fudic** es un Backend for Frontend (BFF) construido sobre Web Components y **Declarative Shadow DOM**
(DSD). Esa es su categoría en toda superficie pública; «framework de UI», en ninguna. La
pieza central es un **compilador de ficheros `.fud`**: componentes de fichero único
escritos en una **sintaxis estilo Razor adaptada a JS/TS** que compilan a salida basada
en estándares (nivel 1 = HTML con DSD inline puro, cero JS; los niveles superiores
añaden SSR e hidratación en cliente más adelante).

Un fichero `.fud` mezcla HTML, CSS con scope (un único `<style>` en el `<head>` del
componente; el marcador `host="tag"` lo añade solo la serialización) y construcciones
con prefijo `@`: control de flujo, expresiones y bloques `@code` (`@if`, `@foreach`,
`@(expr)`, `@code { @server / @client }`). Un componente declara su **identidad** con el
estándar DSD: su markup es su propio tag (`prefix-name`) envolviendo un
`<template shadowrootmode>` (decisión 75). Mira `packages/compiler/fixtures/*.fud` para
los ejemplos canónicos (N1–N3 + página) que guían los tests de integración.

El compilador es **LSP-first**: está diseñado desde el primer commit para sustentar un
language server (Volar), no solo un build batch. Esa única decisión moldea cada
invariante de abajo.

## Pila tecnológica

| Pieza | Versión | Rol |
|---|---|---|
| Node.js | `>=22.12.0` (`.nvmrc`) | Runtime |
| pnpm | `11.x` (Corepack, `packageManager`) | **Único** gestor de paquetes — el único lockfile es `pnpm-lock.yaml` |
| TypeScript | `5.9.x` | Tipado estricto (ver abajo); alineado con el minor de Volar |
| Vite | `8.0.x` | Bundler / dev server **solamente** — nunca el parser |
| Vitest + `@vitest/coverage-v8` | `4.1.x` | Tests + cobertura |
| `oxc-parser` | última estable `0.x` | Parser JS/TS nativo (NAPI); dependencia de **runtime** del compilador |

TypeScript está en modo máximo estricto (`tsconfig.base.json`, compartido por todos los
paquetes): `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
`verbatimModuleSyntax`, `isolatedModules`, `noImplicitOverride`,
`noFallthroughCasesInSwitch`. Son **contrato, no preferencia** — no los relajes. En
particular, con `exactOptionalPropertyTypes` un campo `{ x?: T }` es *ausente o T*,
nunca `T | undefined`; omite los campos opcionales, no les asignes `undefined`.

## Estructura del repositorio

```
/
├── package.json            # raíz del workspace (privado): engines, scripts con fan-out pnpm -r
├── pnpm-workspace.yaml      # packages: ['packages/*'] + onlyBuiltDependencies: [oxc-parser]
├── tsconfig.base.json       # config TS estricta compartida; cada paquete la extiende
├── docs/
│   ├── sdd/                 # los documentos de especificación que guían la implementación (ver abajo)
│   │   ├── INDEX.md         # índice maestro + grafo de dependencias + registro de progreso
│   │   └── SDD-NN-*.md
│   └── gramar/
│       └── gramatica-v1-decisiones.md   # decisiones de gramática v1 numeradas (1–66)
├── packages/                # compiler · dom · ssr · core · transport · vite · cli · formatter
│                            # language-core · language-server · conventions · tsconfig · vscode
│   └── compiler/
│       ├── src/             # código fuente (entrada: src/index.ts)
│       ├── test/            # specs de Vitest (test/**/*.test.ts)
│       └── fixtures/        # ficheros .fud canónicos para tests de integración
└── examples/                # apps ejecutables (`examples/*` está en el workspace)
    └── basic/               # @fudic/example-basic — vite dev / build / preview
```

Los ejemplos consumen los paquetes por su `dist` (como un usuario tras `npm install`), y
`pnpm build` los construye después de los paquetes: si un ejemplo se rompe, el build falla.

## Cómo se organiza el trabajo: flujo SDD

La implementación la guían los **Spec-Driven Documents** bajo `docs/sdd/`. Cada SDD
describe **qué** construir y **cómo verificarlo**, no el código. El flujo:

1. Pedro redacta un SDD (en español, a menudo vía Claude web).
2. Claude Code lo **revisa primero**, buscando errores, contradicciones entre la interfaz
   pública (§3) y los criterios de aceptación (§6), y huecos de diseño. Hay que sacar
   esto a la luz antes de implementar.
3. Una vez corregido y en estado `Listo`, Claude Code lo implementa de forma
   **autocontenida** — las *Dependencias* (§2) y la *Interfaz pública* (§3) de un SDD
   están pensadas para bastar; no deberías necesitar leer SDD hermanos para implementar
   uno.
4. Los **criterios de aceptación** del SDD definen "hecho". La implementación es correcta
   cuando pasan `pnpm typecheck` + los tests de esos criterios.

`docs/sdd/INDEX.md` tiene la tabla maestra, el grafo de dependencias, el camino crítico
y el registro de progreso. Actualiza el registro de progreso y el estado del SDD cuando
una spec aterrice.

## Reglas de oro (aplican a todo SDD)

- **Repo limpio, desde cero.** El prototipo `compiler-master` (2019) aporta *ideas
  validadas* (identidad de nodos para hidratación, patrón visitor, detección
  `hasShadow`) — **nunca código, nunca sus dependencias**.
- **Spans universales.** Todo token y todo nodo del AST lleva un `Span` (offset UTF-16
  `[start, end)`). Sin excepción. Nunca se guardan líneas/columnas — esa conversión es
  un `LineMap` en SDD-13.
- **El parser nunca lanza.** Ante input roto *emite un `Diagnostic` con su span y
  continúa*. Esto separa un language server de un compilador batch. La forma tipada de
  esta regla es `ParseResult<T> = { value, diagnostics }`.
- **AST navegable por offset desde el primer commit.** El reparseo incremental puede
  diferirse, pero solo si la *forma* del AST ya lo permite (nodos inmutables,
  `ModeStack.clone()`).
- **Oxc se invoca exactamente una vez por fichero.** Los fragmentos JS se acumulan en un
  buffer sintético con tabla de regiones; los spans de error se mapean de vuelta.

## Un fallo que se ve, se arregla

fudic está acabado: la web y los componentes existen para sacar los fallos que quedan. Todo fallo que aparezca
—tuyo, anterior, de otro paquete, de un solo navegador— se arregla, con su causa, su prueba y su PR.

- **En su propia sesión, corta** (Pedro, 2027-01-02). Si no es de lo que se está haciendo, se apunta en
  `docs/fallos-abiertos.md` con su causa y cómo provocarlo, y se sigue. Otra sesión lo arregla y borra su entrada.
- No se pide a Pedro que cierre, apruebe o fusione algo que tiene un fallo apuntado.
- No se le pregunta si se arregla. Solo se le pregunta si hay dos formas de arreglarlo que cambian el producto.
- Un criterio que falla en un navegador es un fallo, aunque `close` no lo mire ahí.

## Gastar poco

- **Una conversación, un trabajo.** Cada paso vuelve a leer todo lo anterior: una conversación larga es lo que más cuesta.
- **Una carpeta, sin worktrees nuevos.** Se trabaja en la carpeta en que se abre la sesión, con `git switch -c <rama> origin/main`:
  un worktree nuevo obliga a instalar y construir todo. Solo se crea si Pedro lo pide.
- **La carpeta se deja limpia al acabar:** lo que está a medias, en un commit de su rama y empujado, sin PR. Si al empezar hay
  ficheros sueltos, se guardan igual en la rama en que están, y se sigue en la misma carpeta.
- **Mientras se hace, solo la prueba que se toca**, y en Chrome. Los tres navegadores, una vez, al final.
- **Nada se sube sin tipos y pruebas en verde:** el push va detrás de ellas con `&&`, nunca en una línea aparte.
- **Leer solo lo que hace falta:** la salida de un comando se filtra antes de imprimirla.

## Convenciones

- **Idioma.** El código (identificadores, comentarios, strings de mensajes de
  diagnóstico) va **siempre en inglés**. Los SDD y los docs de gramática van en
  **español**. La conversación con Pedro es en **español**. No metas español en los
  ficheros de código fuente.
- **Sin separadores Unicode LS/PS.** Nunca escribas los caracteres U+2028 (separador de
  línea) ni U+2029 (separador de párrafo) literales en ningún fichero: VS Code los marca
  como terminadores de línea inusuales. Si hay que nombrarlos (p. ej. en una tabla de
  regex), usa su escape `\u2028` / `\u2029`.
- **Diseño.** **SOLID** estricto, con patrones de diseño donde de verdad apliquen.
- **Formato antes de enseñar o commitear.** Todo `.fud`, `.fudspec` y `.fudapi` creado o cambiado se pasa por la CLI:
  `node packages/cli/dist/bin.js fmt <ruta>`, y después sus pruebas. Solo lo que se toca: formatear un componente en
  `locked` cambia su hash, y eso lo decide Pedro.
- **Versiones exactas.** Ancla las dependencias exactas (sin `^`/`~`). Solo
  `engines.node` usa un rango `>=`.
- **Códigos de diagnóstico.** Formato `FUD` + 4 dígitos (`FUD0001`). Cada SDD reserva su
  propio rango. Un código nuevo es **un fichero nuevo** en `@fudic/diagnostics`
  (`packages/diagnostics/src/codes/FUDnnnn.ts`, una función tipada, con su `FUDnnnn.md` en
  inglés de unas cinco líneas al lado y su línea en `index.ts`). Esa carpeta es el catálogo.
  Ningún otro paquete escribe un `'FUDnnnn'` a mano: llama a la función del código.
- **Commits de git.** Solo asunto + cuerpo. **Sin** `Co-Authored-By`, firmas ni ningún
  trailer de atribución. Commitea/pushea **solo cuando se pida explícitamente**; crea
  antes una rama desde `main`.
- **A `main` se entra por pull request**, con el workflow `close` en verde. Se abre en borrador con
  el primer push de la rama, que es lo que hace correr `close` en cada push. Lo fusiona Pedro.
- **Changelog.** Un cambio que nota quien usa fudic lleva su nota en `.changeset/`, en inglés y escrita
  para esa persona (`.changeset/README.md`). `patch` si no rompe nada, `minor` si hay que cambiar código.

## Restricciones — NO hacer

- **No instalar** `parse5`, `@babel/*` ni `postcss`. El parser HTML, las reglas de
  transición del `@` y el CSS-con-Razor son todos propios, escritos a mano (decisión 38:
  subset HTML estricto, sin error recovery de HTML5). Oxc sustituye a Babel.
- **No usar Vite/Rolldown para parsear `.fud`.** Vite es solo dev server/bundler.
- **No relajar las opciones estrictas de TS** por comodidad.
- **No romper las fronteras de paquetes:** las deps de runtime (p. ej. `oxc-parser`)
  viven en el paquete que las consume; el tooling compartido vive en la raíz. pnpm no
  expone phantom deps — todo import debe corresponder a una dependencia declarada.
- **No dejar que un SDD invada al siguiente.** Respeta el *Fuera de alcance* (§7) de cada
  SDD; implementa solo lo que la spec actual posee.
- **No añadir `package-lock.json` / `yarn.lock`.** pnpm es el único gestor de paquetes.

## Publicar una versión

La guía es [`docs/publish/README.md`](../docs/publish/README.md): léela antes de tocar versiones, npm o el
Marketplace. Publicar siempre lo ordena Pedro.

## Comandos

Ejecuta desde la raíz del repo (los scripts raíz hacen fan-out con `pnpm -r`), o acota
con `pnpm --filter @fudic/compiler <script>`:

```sh
pnpm install      # instala deps del workspace (debe resolver el binario nativo de oxc-parser)
pnpm typecheck    # tsc --noEmit estricto en todos los paquetes
pnpm test         # vitest run
pnpm build        # tsc -p tsconfig.build.json
```

Extras por paquete: `test:watch`, `coverage`.

## Cobertura: el código nuevo nace al 100 %

**Todo paquete nuevo se configura con `thresholds` al 100 en las cuatro métricas**
—`lines`, `functions`, `branches`, `statements`— desde su primer commit. No es una meta a
la que se llega al final: es la condición bajo la que se escribe. Un umbral que se sube
*después* obliga a inventar tests para código que ya nació sin ellos; uno que está desde el
principio hace que el código se escriba probable — menos ramas muertas, menos parámetros
que nadie usa, menos `catch` decorativos. La cobertura no es la nota del test, es una nota
sobre el **diseño** del código.

Reglas que hacen que el número signifique algo:

- **Las cuatro métricas, no tres.** Dejar `branches` por detrás es dejar sin probar
  exactamente los caminos de error, que en un compilador son la mitad del producto.
- **`coverage.include: ['src/**/*.ts']`.** Sin esto, un fichero que ningún test importa
  simplemente no cuenta —y la cobertura sube al borrar tests—. El denominador es el paquete
  entero, no lo que los tests decidieron mirar. Los helpers de `test/` quedan fuera.
- **Nada de `/* v8 ignore */` para llegar al número.** Si una rama no se puede provocar, o
  sobra código o falta un test. El `ignore` solo se admite con un comentario que explique
  por qué la rama es inalcanzable.
- **Un SDD no se cierra por debajo de su umbral.** Igual que `pnpm typecheck`: no es
  negociable al final, cuando siempre hay prisa.

**Deuda heredada.** `@fudic/compiler`, `@fudic/transport` y `@fudic/vite` nacieron con un
suelo de 80/80/75 y hoy están por debajo del 100 (ramas: 95,6 / 83,8 / 83,1). Se saldan
cuando el framework esté terminado, en su propia tanda. Esa deuda **no rebaja el listón de
lo nuevo**: no se toma como precedente ni se cita para justificar un umbral menor.
