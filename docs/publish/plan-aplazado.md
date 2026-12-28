# Plan: terminar el workflow de publicación

**Para publicar no hace falta leer esto:** la guía es [README.md](README.md).

Escrito el 2026-12-24, antes de la 0.1.0, y aplazado. Revisado el 2026-12-28 con la 0.1.0 ya en npm y
en el Marketplace: aquí queda lo hecho, lo que se hace ahora y lo que sigue aplazado.

- [Qué se hace ahora](#1-qué-se-hace-ahora): un solo pull request.
- [Después de fusionar](#2-después-de-fusionar)
- [Aplazado](#3-aplazado), hasta que haya contribuidores o una versión que rompa algo.
- [Ya hecho](#4-ya-hecho)
- [Decisiones](#5-decisiones)

**No se saca una versión por esto.** Solo cambia cómo se publica; la 0.1.1 saldrá cuando haya algo que
contar al usuario.

## 1. Qué se hace ahora

Todo en la rama `worktree-publish-packages`, y **un pull request al final**, no uno por fase.

### `close` en los pull requests

- [ ] **T01. `close` salta en los pull requests hacia `main`** y pasa lo afectado. Sustituye al push a
  `sdd-*` y `bug-*`, para no ejecutar lo mismo dos veces. A mano sigue pasando todo.
- [ ] **T02. Un PR solo de documentos también termina en verde.** Hoy `close` ignora esos cambios. Si es
  obligatorio y no se ejecuta, GitHub lo espera para siempre y el PR no se puede fusionar. Se quita el
  filtro: sin paquetes afectados, `close` acaba enseguida.
- [ ] **T03. Las normas del repo lo cuentan.** `CLAUDE.md` y las skills `implementar`,
  `arreglar-hallazgos`, `capitulo-web` y `tutorial-web`: el PR se abre como borrador con el primer push,
  y el cierre es fusionarlo.

### `release.yml`

- [ ] **T04. No se publica sin la suite completa en verde** sobre ese mismo commit. Propuesta: que
  `release` ejecute `close` entero como primer paso, en vez de fiarse de que alguien lo lanzó antes.
- [ ] **T05. Se prueba lo mismo que se publica.** Hoy `verify:generated` empaqueta los suyos y `release`
  vuelve a empaquetar después. Los `.tgz` se hacen una vez, y con esos se pasan `verify:generated` y
  `verify:tutorials`, que hoy no está en el workflow.
- [ ] **T06. Pedro aprueba antes de publicar**, en GitHub, con todo ya probado. La aprobación va en un
  paso propio, y los que publican no cambian: npm y el Marketplace tienen la confianza configurada sin
  entorno.
- [ ] **T07. Después de publicar, se prueba desde npm** en una carpeta limpia: instalar la CLI,
  `fudic new`, tests y build. npm tarda unos minutos en servir un paquete: se espera y se reintenta.
- [x] **T08. La extensión no termina en verde hasta que el Marketplace valida las seis plataformas.** El
  2026-12-24 aceptó cinco y no las publicó, con el workflow en verde.

### La extensión

- [ ] **T09. Probar cada paquete en su sistema** antes de publicarlo: Windows, Linux y macOS, en `x64` y
  `arm64`. El servidor arranca, analiza un `.fud` y lo formatea. Si falta un binario, la extensión se
  instala igual y falla en silencio.

### Los paquetes

- [ ] **T10. Versión mínima de Node** (`engines`) en los 31 de npm, la misma que pide el repo. Hoy no la
  declara ninguno. Llega al usuario con la próxima versión.

### Cierre

- [ ] **T11. La guía** ([README.md](README.md)) cuenta el proceso nuevo: qué pasos desaparecen, dónde se
  aprueba y cuánto tarda.
- [ ] **T12. `release` ejecutado sin publicar** desde la rama, y `close` completo, los dos en verde.

**Hecho cuando** T12 está en verde y Pedro fusiona el pull request. Lo que solo ocurre al publicar de
verdad (T06 y T07) se estrena con la 0.1.1.

## 2. Después de fusionar

- [ ] **T13. Reglas de `main` en GitHub**, con permiso de Pedro. Necesita T01 y T02 en `main`. Pull
  request obligatorio, `close` obligatorio, sin push directo, sin push forzado, sin borrado y sin
  excepción para administradores.
  - Aprobaciones obligatorias: **cero**. GitHub no deja aprobar un PR propio, y con una Pedro no podría
    fusionar los suyos.
  - Solo «merge commit», como hasta ahora, y borrar la rama al fusionar.
- [ ] **T14. Confianza de npm**, con `scripts/trust-npm.mjs`. **Justo antes de pulsar el botón por
  primera vez:** si en dos días no se publica nada, npm la anula. La activa Pedro o `alvxrog`.

## 3. Aplazado

| Qué | Cuándo se retoma |
|---|---|
| Changesets, y una nota obligatoria en cada PR | Con contribuidores. Hasta entonces bastan `set-version.mjs` y las notas que genera GitHub |
| Un `CHANGELOG.md` | Con lo anterior |
| Que las 14 constantes de versión salgan del `package.json` | Si `set-version.mjs` falla con alguna. Hoy las cambia todas |
| Que las librerías pidan `^0.1.0` en vez de la versión exacta | Antes de que alguien publique una librería hecha con fudic |
| El editor por delante del proyecto (abajo) | Antes de la 0.2.0 |
| Versiones de prueba en npm, con la etiqueta `next` | Cuando haga falta probar algo con usuarios. El Marketplace no admite `0.2.0-next.1` |
| Decir en cada README si el paquete es para el usuario o una pieza interna | Sin fecha |
| Prohibir en npm la publicación con token, y marcar `@fudic/core@0.0.1` como obsoleto | Cuando el botón haya publicado una versión en npm |
| Desplegar la web con cada versión, y enlazar en ella la extensión del Marketplace | Con la próxima versión |
| Skill `publicar` | Si la guía se queda corta |

**El editor por delante del proyecto.** La extensión se actualiza sola y lleva dentro su propio
compilador; el proyecto fija el suyo. Con la extensión en `0.2.0` y el proyecto en `0.1.0`, el editor
puede dar por buena una sintaxis que el build rechaza. Con `0.1.x` el riesgo es pequeño. Hay dos salidas:
que la extensión use el servidor instalado en el proyecto, como ya hace con TypeScript, o que avise cuando
las versiones no coinciden.

## 4. Ya hecho

- [x] Los 31 paquetes `@fudic/*` y la extensión, en la `0.1.0`, con el mismo número.
- [x] `scripts/set-version.mjs`: un comando cambia la versión en todas partes, tutoriales incluidos.
- [x] README y licencia en los 31. `release` falla si a alguno le faltan.
- [x] Solo se publica lo de `packages/`: `publish-npm.mjs` rechaza lo privado y lo que no sea `@fudic/*`.
- [x] `release.yml`: a mano, solo desde `main`, sin tokens guardados. Publica en npm por orden de
  dependencias, después la extensión, y crea el tag y la versión en GitHub.
- [x] Si se corta a la mitad, se relanza y salta lo ya publicado.
- [x] La extensión, un paquete por plataforma, con los binarios de esa plataforma comprobados.
- [x] Publisher `fudic` y su *Trusted Publishing* en el Marketplace.
- [x] Qué hacer si algo falla o una versión sale mal: en la [guía](README.md#si-algo-falla).

## 5. Decisiones

| Decisión | Estado |
|---|---|
| Un solo número de versión para los paquetes y la extensión | Cerrada: así salió la 0.1.0 |
| `0.1.x` no rompe nada; `0.2.0` puede romper | Cerrada: está en la guía |
| Se publica a mano desde GitHub Actions, sin tokens | Cerrada. Falta la aprobación (T06) |
| El identificador de la extensión es `fudic.fudic-vscode` | Cerrada: publicado, ya no se puede cambiar |
| En `main` se entra solo por pull request con `close` en verde, también los administradores | Cerrada el 2026-12-24. Falta activarla (T13) |
| Un pull request para todo el apartado 1 | Cerrada el 2026-12-28 |
| Sin Changesets por ahora | Cerrada el 2026-12-28 |

## 6. Fuentes

- npm, *trusted publishing*: <https://docs.npmjs.com/trusted-publishers>
- npm, `npm trust`: <https://docs.npmjs.com/cli/v11/commands/npm-trust>
- VS Code, publicar extensiones: <https://code.visualstudio.com/api/working-with-extensions/publishing-extension>
