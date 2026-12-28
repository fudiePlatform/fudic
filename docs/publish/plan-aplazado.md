# Plan: terminar el workflow de publicación

**Para publicar no hace falta leer esto:** la guía es [README.md](README.md).

Escrito el 2026-12-24, antes de la 0.1.0, y aplazado. Retomado y hecho el 2026-12-28, con la 0.1.0 ya en
npm y en el Marketplace. Aquí queda lo que falta por activar, lo aplazado y lo decidido.

- [Al fusionar](#1-al-fusionar): lo que falta.
- [Aplazado](#2-aplazado), hasta que haya contribuidores o una versión que rompa algo.
- [Hecho](#3-hecho)
- [Decisiones](#4-decisiones)

## 1. Al fusionar

- [ ] **T13. Reglas de `main` en GitHub**, con permiso de Pedro. Pull request obligatorio, `close`
  obligatorio, sin push directo, sin push forzado, sin borrado y sin excepción para administradores.
  - Aprobaciones obligatorias: **cero**. GitHub no deja aprobar un PR propio, y con una Pedro no podría
    fusionar los suyos.
  - Solo «merge commit», como hasta ahora, y borrar la rama al fusionar.
- [ ] **T14. El entorno `release`**, con Pedro como quien da el OK y solo para `main`. Sin él, *release*
  se niega a publicar.
- [ ] **T15. Confianza de npm**, con `scripts/trust-npm.mjs`. **Justo antes de pulsar el botón por
  primera vez:** si en dos días no se publica nada, npm la anula. La activa Pedro o `alvxrog`.

El OK y la publicación en npm desde GitHub se estrenan con la 0.1.1: solo ocurren al publicar de verdad.

## 2. Aplazado

| Qué | Cuándo se retoma |
|---|---|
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

## 3. Hecho

- [x] `close` corre en los pull requests hacia `main` con lo afectado, y en verde si solo cambian `docs/`.
- [x] `release` pasa la suite completa y prueba los mismos ficheros que publica: los proyectos de
  `fudic new`, los tutoriales y la extensión en sus ocho plataformas.
- [x] La extensión también para Alpine, x64 y ARM: es la que VS Code instala en un dev container de Alpine.
- [x] Se para a esperar el OK, publica, y comprueba que se instala desde npm y que el Marketplace ha
  validado todas las plataformas. El 2026-12-24 aceptó cinco y no las publicó, con el workflow en verde.
- [x] Las comprobaciones de los tutoriales, al día: 14 estaban desfasadas porque no corrían en GitHub.
- [x] Los 31 paquetes dicen qué Node necesitan. Lo pone `.pnpmfile.mjs` al empaquetar.
- [x] README y licencia en los 31. `release` falla si a alguno le faltan.
- [x] Changesets: cada PR trae su nota, y `pnpm release:version` calcula el número, lo cambia en todas
  partes y escribe `CHANGELOG.md`. Se ve en GitHub y en la pestaña *Changelog* de la extensión.
- [x] Solo se publica lo de `packages/`: `publish-npm.mjs` rechaza lo privado y lo que no sea `@fudic/*`.
- [x] Sin tokens guardados, y si se corta a la mitad se relanza y salta lo ya publicado.
- [x] Publisher `fudic` y su *Trusted Publishing* en el Marketplace.

## 4. Decisiones

| Decisión | Estado |
|---|---|
| Un solo número de versión para los paquetes y la extensión | Cerrada: así salió la 0.1.0 |
| `0.1.x` no rompe nada; `0.2.0` puede romper | Cerrada: está en la guía |
| Se publica a mano desde GitHub Actions, sin tokens y con el OK de Pedro | Cerrada |
| El OK va en un paso propio y los que publican no llevan entorno | Cerrada: npm y el Marketplace tienen la confianza configurada sin entorno |
| El identificador de la extensión es `fudic.fudic-vscode` | Cerrada: publicado, ya no se puede cambiar |
| En `main` se entra solo por pull request con `close` en verde, también los administradores | Cerrada el 2026-12-24. Falta activarla (T13) |
| Changesets para las notas y el número, con un solo `CHANGELOG.md` para todo | Cerrada el 2026-12-28 |

## 5. Fuentes

- npm, *trusted publishing*: <https://docs.npmjs.com/trusted-publishers>
- npm, `npm trust`: <https://docs.npmjs.com/cli/v11/commands/npm-trust>
- VS Code, publicar extensiones: <https://code.visualstudio.com/api/working-with-extensions/publishing-extension>
