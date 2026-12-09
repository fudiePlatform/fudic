# Encargo de cada agente que rehace una tanda de tutoriales

Lo lee el agente que lanza la sesión coordinadora (ver [rehacer.md](rehacer.md)). `<scratchpad>` es
la carpeta temporal de la sesión que lo lanza; la sesión la sustituye al escribir el encargo.

Repo: `c:/Users/Home/Documents/Cursos 2026/fudic/.claude/worktrees/web-publica` (rama `web-publica`).
Fudic es un framework de UI sobre Declarative Shadow DOM con su CLI `fudic`.

## Contexto

Los tutoriales (`web/apps/tutorials/src/routes/<slug>.fud`) y sus soluciones (`tutorials/<slug>/`)
se escribieron el 25–26 de noviembre. Desde entonces se cerraron ~130 hallazgos del framework y ~44
de la CLI. La solución nació del `fudic new` viejo (CSP vieja, sin `src/brand/`, `sw.json` que ya
no se escribe, «Home» vacío) y algunos pasos llevan rodeos de hallazgos ya resueltos o citan
salidas que han cambiado. Además, cada solución pasa a ser el **respaldo** de que los hallazgos que
toca están resueltos: `scripts/verify-tutorials.mjs` la instala desde un registro local y la
comprueba.

## Lee antes de empezar

1. `.claude/skills/tutorial-web/SKILL.md` entero (ejecución real, montaje con tarballs fuera del
   repo, formato de página, escapes). Reglas de prosa: `.claude/skills/capitulo-web/SKILL.md` §2.
2. `docs/web/tutorial/README.md` §2 y §5.
3. Por tutorial, busca su slug en `docs/web/hallazgos-fudic.md` y `docs/web/hallazgos-cli.md`
   (grep) y lee los hallazgos que lo citan: «Cómo se resolvió en el tutorial» y «Resuelto el …».
   Resuelto → el rodeo sobra y el paso se escribe de la forma directa.
4. El modelo: la última tanda hecha (`git log --oneline -- web/apps/tutorials/src/routes`), con sus
   entradas en `scripts/tutorial-checks.mjs`.

## Montaje

- Los tarballs ya están en `<scratchpad>/fudic-tgz`. **No construyas ni empaquetes.**
- Trabaja en `<scratchpad>/redo/<slug>/`, con el procedimiento de la skill §2.
- Un `npx fudic spec` (u otro comando que lance `pnpm run`) puede escribir un
  `pnpm-workspace.yaml` con `minimumReleaseAgeExclude`: es del montaje, bórralo y no va a la solución.
- `fudic new` crea una página de bienvenida con un contador. Si el tutorial parte de una página
  «Home» simple, usa `npx @@fudic/cli new my-app --bare` y dilo en una frase (como
  `first-component`). Si parte de la bienvenida, cuéntala como `first-app`.
- No dejes copias de seguridad de un `.fud` dentro del proyecto (un `bak.fud`): el índice las toma
  por componentes con el mismo tag.

## Por tutorial

1. Sigue la página paso a paso, literalmente, en un `fudic new` limpio. Cada comando, fichero y
   salida tiene que coincidir con lo de hoy; donde no, corrige la página con la salida real. Solo se
   quita una línea que salga por el montaje, nunca se cambia lo que dice.
2. Donde un paso rodeaba un hallazgo ya resuelto, escríbelo de la forma directa sin cambiar el
   concepto ni el tamaño (3–5 pasos). Si sigue abierto, deja el rodeo.
3. Decidido: `pnpm build`/`pnpm preview` → `npx fudic build`/`npx fudic preview`, salvo que el paso
   necesite `vite preview` a propósito.
4. Sustituye `tutorials/<slug>/` por el proyecto terminado (sin `node_modules`, `dist`, `.git`,
   `.fudic/`, `pnpm-lock.yaml`); borra antes lo viejo. Los `.fudlog` que deja `fudic test` sí van.
   Antes, comprueba que pasa `npx fudic build`, `npx fudic test` y `npx fudic spec` si tiene
   `.fudspec`.
5. En `scripts/tutorial-checks.mjs` (con Edit, formato en su cabecera):
   - `CHECKS['<slug>']`: las peticiones a `fudic preview` que demuestran lo que el tutorial dice
     que se ve (status, textos, cabeceras), con `findings` los hallazgos que respaldan.
   - `BACKED_BY_TESTS['<slug>']`: hallazgos que respalda un test o criterio que el propio tutorial
     escribe y que fallaría sin el arreglo.
   No inventes tests que el tutorial no escribe.
6. Lo que la CLI o el framework hagan mal hoy → hallazgo nuevo en `docs/web/hallazgos-cli.md` o
   `docs/web/hallazgos-fudic.md`. Lee el final del fichero justo antes de escribirlo y sigue su
   formato y numeración. Si uno resuelto vuelve a salir, añádele «Vuelto a comprobar».

## Normas

- Ficheros del repo con Edit/Write. Shell solo para pnpm, npx/node de la CLI, git de lectura, curl
  y copiar la solución.
- Código en inglés; prosa de las páginas en español.
- Solo puertos por defecto (5173, 4173). Comprueba que están libres antes; al acabar, para todo
  servidor tuyo (mira el puerto y mata el proceso: `npx` deja huérfanos). Uno que no arrancaste no
  se toca: dilo.
- **Sin commit ni push.** No toques menú, portada ni registro del README.
- Al final, en `web/apps/tutorials`: `npx vitest run src/routes/<slug>.test.ts` de cada uno, en verde.

## Sin navegador

No uses las herramientas del navegador (Claude in Chrome ni otras de MCP): Pedro no tiene la
extensión, y una llamada te deja parado esperando un permiso. Lo que el tutorial dice que se ve,
compruébalo con `curl` sobre `fudic dev` o `fudic preview`; lo del editor, con
`.claude/skills/tutorial-web/scripts/lsp.mjs`. Si un paso solo se puede ver en un navegador, dilo
en el informe como no comprobado.

## Informe (corto, en español)

Por tutorial: qué cambió en el texto y por qué (salida distinta, o hallazgo nº tal resuelto), qué
comprobaste de verdad y qué no, qué queda sin respaldo automático, y hallazgos nuevos con su número.
