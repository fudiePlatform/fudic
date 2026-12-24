# Publicar fudic: paquetes en npm y extensión en el Marketplace

**Estado:** §0 en marcha; el resto, aplazado hasta después de publicar.
**Fecha:** 2026-12-24

Este documento reúne todas las tareas para pasar de «fudic se prueba con Verdaccio» a «fudic se
instala desde npm y la extensión desde VS Code», y para que cada versión siguiente salga igual.

## 0. Ahora: publicar la 0.1.0

Pedro, 2026-12-24: lo urgente es estar publicados. Se hace a mano y por el camino corto. **Todo lo que
hay a partir del §1 queda para después de publicar** y se volverá a pensar entonces.

- [x] `0.1.0` en los paquetes, la extensión, los tutoriales y la web, con `scripts/set-version.mjs`.
- [x] Las librerías que crea `fudic new` piden `^0.1.0`, para que no se queden fuera con la 0.1.1.
- [x] `@web/ui` y `@fudic/tsconfig` son privados: se publican **31** paquetes. El segundo solo lo usa
  este repo.
- [x] `close` completo y el empaquetado en verde. Prueba los paquetes en proyectos recién creados y deja
  para descargar los 31 y la extensión de cada plataforma.
- [ ] **Pedro:** `npm login --registry=https://registry.npmjs.org/`, y `node scripts/publish-npm.mjs <carpeta> --publish`. Sin `--publish` solo
  dice lo que haría. Si se corta, se repite y sigue donde estaba.
- [ ] **Pedro:** crear el publisher `fudic` en <https://marketplace.visualstudio.com/manage> y subir ahí
  los seis `.vsix`. El identificador queda en `fudic.fudic-vscode`, y ya no se podrá cambiar.
- [ ] Probar como un usuario: instalar la CLI desde npm, `fudic new`, y la extensión desde VS Code.
- [ ] Fusionar esta rama y desplegar la web.

**Las siguientes versiones, desde GitHub.** `release.yml` lo hace todo sin tokens ni códigos: empaqueta,
prueba, publica en npm y en el Marketplace, y crea el tag. Escrito; se estrena con la 0.1.1.

- [ ] Fusionar esta rama: GitHub solo ofrece el botón si el workflow está en `main`.
- [ ] **Pedro, justo antes de la 0.1.1:** `node scripts/trust-npm.mjs --yes`, con los 31 ya en npm. La
  confianza caduca si no se publica con ella en dos días.
- [ ] **Pedro:** en el publisher del Marketplace, página *Trusted Publishing*: repositorio
  `fudiePlatform/fudic`, workflow `release.yml`, sin entorno.

Después, cada versión son tres pasos: `node scripts/set-version.mjs X.Y.Z` y fusionar, `close` completo en
verde, y lanzar `release` en `main` con `publish` marcado.

## 1. De dónde partimos

- 32 paquetes `@fudic/*` publicables, todos en `0.0.1`. En npm solo existe `@fudic/core@0.0.1`,
  publicado para reservar el nombre.
- La extensión (`packages/vscode`) no está en el Marketplace, y se empaqueta solo para la máquina
  que la construye.
- Los paquetes se piden entre sí con `workspace:*`, que al empaquetar se convierte en la versión
  exacta.
- La versión está escrita a mano en 14 constantes de `packages/*/src` y 947 veces en `tutorials/`.
- `main` no tiene ninguna protección. El workflow `close` salta con un push a `sdd-*` o `bug-*`, o a
  mano; nunca con un pull request.

**Lo que no se publica nunca:** `examples/*` (`examples/basic` incluido), `web/`, `tutorials/` y las
apps de prueba de `packages/*/test`. Se publica solo lo que está en `packages/`, y la extensión va al
Marketplace, no a npm. Hoy todos los ejemplos son `private`; de la web falta `@web/ui`
(`web/libs/ui`), que npm aceptaría.

## 2. Decisiones

Todas son propuestas hasta que Pedro las cierre.

| # | Decisión | Propuesta | Cerrada |
|---|---|---|---|
| D1 | Número de versión | Uno solo para los 32 paquetes y la extensión | [ ] |
| D2 | Primera versión real | `0.1.0` | [ ] |
| D3 | Qué significa cada número antes de la 1.0 | `0.1.x` no rompe nada; `0.2.0` puede romper, con nota de cómo migrar | [ ] |
| D4 | Herramienta | Changesets en modo `fixed`, solo para calcular la versión y escribir los cambios. Publicar va aparte | [ ] |
| D5 | Librerías de componentes hechas con fudic | Su plantilla pide `^0.1.0` en vez de la versión exacta, y añade `@fudic/compiler`. Las apps siguen con la exacta | [ ] |
| D6 | Entrar en `main` | Solo por pull request con `close` en verde, también para los administradores | [x] 2026-12-24 |
| D7 | Cómo se publica | A mano desde GitHub Actions, con la aprobación de Pedro y sin tokens guardados | [ ] |
| D8 | Identificador de la extensión, **que no se puede cambiar después** | `fudic.fudic` (hoy sería `fudic.fudic-vscode`) | [ ] |
| D9 | Versiones de prueba | En npm, con la etiqueta `next`. En el Marketplace no: no admite `0.2.0-next.1` | [ ] |
| D10 | El editor va por delante del proyecto (§5) | Aceptarlo en la 0.1 y documentarlo; resolverlo antes de la 0.2.0 | [ ] |
| D11 | Cuándo se despliega la web | Con cada versión, para que no documente algo que aún no está en npm | [ ] |

## 3. Cómo se trabaja

Esto lo implementan varias sesiones de Claude Code, y ninguna recuerda lo que habló otra. Estas
normas valen para todas las fases, de la 0 a la 6. **Lo que no está escrito en el repo no existe.**

### 3.1 La regla básica

**Un solo worktree para todo, `publish-packages`. Una fase = una rama = un pull request.** Las fases van
de una en una, así que basta con cambiar de rama dentro del mismo worktree: no se crea otro ni se
reinstala todo. Al acabar una fase, la siguiente la hace una sesión nueva, desde `main` ya actualizado.

Dentro de una fase se sigue la skill `implementar`: bucle, commits, tests, cobertura y, si hace falta,
sus dos sesiones (código y tests). Donde la skill y este apartado no coincidan, manda este apartado:

| La skill `implementar` dice | Aquí |
|---|---|
| Una SDD y su Task | Este documento y el fichero de la fase (§3.3) |
| Estado `Listo` | Decisiones de la fase cerradas y su fichero aprobado por Pedro |
| Commit por fase | Commit por tarea, con su casilla marcada dentro |
| Solo empuja la sesión de tests | Igual si hay dos sesiones. Si hay una, empuja ella tras cada commit |
| Merge de Pedro | Pedro fusiona el pull request |

### 3.2 Estado de las fases

La sesión de cada fase actualiza **solo su fila**, y pone en `hecha` la anterior al empezar. Estados: `pendiente`, `diseño`, `en curso`,
`en revisión`, `hecha`.

| Fase | Necesita | Decisiones cerradas antes | Estado | PR |
|---|---|---|---|---|
| 0. `main` por pull request | Este documento en `main` | D6 | pendiente | |
| 1. Una versión | Fase 0 | D1 a D5 | pendiente | |
| 2. Los paquetes | Fase 1 | — | pendiente | |
| 3. Workflow de npm | Fases 1 y 2 | D7, D9 | pendiente | |
| 4. La extensión | Fase 3 | D7, D8 | pendiente | |
| 5. Estreno | Fases 0 a 4 | todas | pendiente | |
| 6. Contarlo | Fase 5 | — | pendiente | |

### 3.3 El fichero de la fase

Las tareas del §4 dicen **qué** hacer, no cómo. Por eso cada fase empieza escribiendo
`docs/publish/fase-N.md`, corto, con:

1. **Diseño:** por cada tarea, qué se cambia, en qué ficheros y cómo se comprueba.
2. **Decisiones técnicas:** las que toma la sesión, con su porqué en una línea.
3. **Diario:** lo que necesita saber quien venga después (§3.6).

Pedro aprueba el diseño antes de que se escriba código. Las casillas se marcan solo en este
documento, para que el progreso esté en un único sitio.

### 3.4 Empezar una fase

1. Leer este documento entero y los `fase-N.md` de las fases que necesita.
2. Comprobar que el PR de esas fases está fusionado, con todas sus casillas marcadas, y que las
   decisiones que pide el §3.2 están cerradas. Si no, parar y decirlo.
3. Comprobar que nadie la tiene ya: `gh pr list`.
4. Entrar en el worktree que ya existe (`EnterWorktree` con la ruta `.claude/worktrees/publish-packages`),
   comprobar que está limpio, `git fetch` y `git switch --no-track -c publish-fase-N origin/main`.
   `pnpm install` solo pone al día lo que haya cambiado.
5. Escribir el diseño, poner la fila en `diseño` y la de la fase anterior en `hecha`, commit, push y **pull request en borrador**. Ese PR
   es lo que indica que la fase está cogida.
6. Esperar a que Pedro apruebe el diseño.

### 3.5 Durante la fase

- **Solo las tareas de la fase.** Si aparece un fallo que impide avanzar, se arregla en ella. Lo que
  pertenezca a otra fase se anota en el diario y no se toca.
- **Una decisión técnica** la toma la sesión y la anota. **Una que cambie el §2, o lo que ve el
  usuario,** se para y se pregunta a Pedro; la respuesta se escribe en el §2.
- **Los tests pesados corren en GitHub**, no en la máquina de Pedro.
- **Nada hacia fuera sin orden expresa de Pedro en esa sesión:** publicar en npm o en el Marketplace,
  crear tags o releases, cambiar las reglas de GitHub, lanzar `release.yml` o desplegar la web. Que la
  tarea esté escrita aquí no es la orden.
- **Ninguna sesión pide ni guarda tokens o contraseñas.** Los pasos con cuenta los hace Pedro (§7).

### 3.6 Parar a medias y retomar

Antes de parar, o si la conversación se alarga demasiado, la sesión deja todo commiteado y empujado, y
escribe en el diario: qué está hecho, qué queda a medias, qué ha descubierto y cuál es el siguiente
paso.

Quien retoma entra en el worktree, en la rama de la fase, lee este documento, el fichero de la fase y el PR, y sigue
por la primera casilla sin marcar. No vuelve a discutir lo ya decidido.

### 3.7 Cerrar una fase

1. Todas las casillas marcadas y el «Hecho cuando» comprobado de verdad. En el PR se pone la prueba:
   el enlace a la ejecución o la salida del comando.
2. `close` completo en verde, lanzado a mano sobre la rama.
3. **Revisión por una sesión nueva**, que no haya escrito el código. Lee el fichero de la fase y el PR,
   y busca fallos y tareas marcadas sin estar hechas. Los arregla la sesión de la fase.
4. Fila en `en revisión` y PR fuera de borrador. **Pedro lo prueba y lo fusiona**; ninguna sesión
   fusiona.
5. La fila pasa a `hecha` en el primer commit de la fase siguiente, una vez fusionado el PR.

Lo que solo se puede comprobar después de fusionar, como las reglas de `main` (T03), se marca en un PR
pequeño de documentos.

### 3.8 Mensajes para arrancar una sesión

Para empezar o retomar una fase:

```text
Lee docs/publish/README.md entero y sigue su apartado 3. Haz la fase N.
Si ya tiene un pull request abierto, retómala donde quedó.
```

Para revisarla:

```text
Lee docs/publish/README.md y docs/publish/fase-N.md. Revisa el pull request de la fase N
según el apartado 3.7. No cambies nada: dime qué falla y qué tarea está marcada sin estar hecha.
```

## 4. Tareas

### Fase 0. `main` solo por pull request

Va primero: todo lo demás entrará ya por este camino.

- [ ] **T01. `close` salta en los pull requests hacia `main`** y pasa lo afectado. Sustituye al push
  a `sdd-*` y `bug-*`, para no ejecutar lo mismo dos veces. A mano sigue pasando todo.
- [ ] **T02. Un PR solo de documentos también termina en verde.** Hoy `close` ignora esos cambios. Si
  es obligatorio y no se ejecuta, GitHub lo espera para siempre y el PR no se puede fusionar. Se
  quita el filtro: sin paquetes afectados, `close` acaba enseguida.
- [ ] **T03. Reglas de `main` en GitHub.** PR obligatorio, check `close` obligatorio, sin push
  directo, sin push forzado, sin borrado y sin excepción para administradores.
  - Aprobaciones obligatorias: **cero**. GitHub no deja aprobar un PR propio, y con una Pedro no
    podría fusionar los suyos.
  - Solo «merge commit», como los merges de ahora, y borrar la rama al fusionar.
- [ ] **T04. Las normas del repo lo cuentan.** `CLAUDE.md` y las skills `implementar`,
  `arreglar-hallazgos`, `capitulo-web` y `tutorial-web`: el PR se abre como borrador con el primer
  push, y el cierre es fusionarlo.

**Hecho cuando** un push directo a `main` se rechaza, y se fusionan un PR de código y otro solo de
documentos.

### Fase 1. Una versión, en un solo sitio

- [ ] **T05. Las 14 constantes dejan de escribirse a mano.** Salen del `package.json` al construir.
  Un test compara cada una con su paquete.
- [ ] **T06. La plantilla de librería** pide `^` de `core`, `dom` y `compiler` (D5). Un test
  comprueba que `FUD0800` salta con una librería generada y un compilador fuera de rango.
- [ ] **T07. Changesets** instalado y configurado con los 32 paquetes en `fixed`. Quedan fuera los
  ejemplos, que también se llaman `@fudic/*`, y la web.
- [ ] **T08. Un comando que sube la versión de todo:** paquetes, extensión, tutoriales y
  `examples/workspace`. La extensión es privada para npm, así que la sube este comando y no Changesets.
- [ ] **T09. Los cambios de cada versión, en un único `CHANGELOG.md`** en la raíz y en la extensión,
  en inglés. No 32 ficheros casi vacíos.
- [ ] **T10. El PR avisa si toca un paquete y no trae nota de cambio.** Se puede declarar «sin nota»
  cuando el usuario no nota nada.

**Hecho cuando** el comando sube a `0.1.0` en una rama de prueba y no queda ningún `0.0.1` del
framework en el repo, salvo en documentos históricos.

### Fase 2. Los paquetes, listos para un desconocido

- [ ] **T11. README de `@fudic/cloudflare` y `@fudic/tsconfig`**, que no tienen. Los otros 30, revisados:
  qué es, cómo se instala, enlace a fudic.dev.
- [ ] **T12. Versión mínima de Node** (`engines`) en los 32. Hoy no la declara ninguno.
- [ ] **T13. Contenido de cada paquete.** Se empaquetan los 32 y se revisa que estén la licencia, los
  tipos y todo lo que nombra `exports`, y que no se cuelen tests ni fuentes. Queda como script para
  cada versión.
- [ ] **T14. Nada más puede publicarse.** `@web/ui` pasa a `private`. El workflow publica una lista
  sacada de `packages/`, no «todo lo que no sea privado», y un test falla si algo del workspace fuera
  de `packages/` deja de ser `private`.
- [ ] **T15. Qué paquetes son para el usuario** y cuáles son piezas internas. Las internas lo dicen en
  la primera línea de su README.

**Hecho cuando** el script de T13 pasa en verde con los 32, y el test de T14 también.

### Fase 3. El workflow de npm

- [ ] **T16. `release.yml`**, a mano y solo desde `main`:
  1. comprueba que esa versión no está publicada y que `close` completo está en verde;
  2. construye y empaqueta **una vez** (`pnpm pack`);
  3. prueba esos mismos ficheros con `verify:generated` y `verify:tutorials`;
  4. espera la aprobación de Pedro;
  5. los publica con `npm publish`, primero las dependencias y la CLI al final;
  6. instala desde npm en una carpeta limpia: `fudic new`, test y build;
  7. crea el tag `vX.Y.Z` y la release de GitHub con sus cambios.
- [ ] **T17. `verify:generated` y `verify:tutorials` aceptan paquetes ya hechos.** Hoy construyen los
  suyos, y se probaría algo distinto de lo que se publica.
- [ ] **T18. Si se corta a la mitad, se relanza.** Salta los paquetes ya publicados y sigue con el resto.
- [ ] **T19. Entorno `release` en GitHub**, con Pedro como aprobador y limitado a `main`.
- [ ] **T20. Ensayo completo contra Verdaccio**, incluido un corte a mitad.
- [ ] **T21. Qué hacer si una versión sale mal:** se marca como obsoleta (`npm deprecate`) y se publica
  la siguiente. Escrito aquí, con los comandos.

**Hecho cuando** el ensayo publica los 32 en Verdaccio, se corta, se relanza y termina bien.

### Fase 4. La extensión

- [ ] **T22. Crear el publisher `fudic`** en el Marketplace. Lo hace Pedro. No aparece ninguno público
  con ese nombre, pero solo se sabe si está libre al crearlo.
- [ ] **T23. Identificador definitivo (D8).** Si es `fudic.fudic`, el paquete de la extensión pasa a
  llamarse `fudic`, como ya se llama la raíz del repo: hay que renombrar la raíz y los comandos que
  usan `fudic-vscode`.
- [ ] **T24. Subir `@vscode/vsce` de la 3.9.2 a la 4**, necesaria para publicar sin token. Revisar
  también `vsce-sign`, que hoy no se construye a propósito porque nunca publicábamos.
- [ ] **T25. Un paquete por plataforma:** `win32`, `linux` y `darwin`, cada una en `x64` y `arm64`. El
  parser y el formateador son binarios nativos.
- [ ] **T26. Probar cada paquete instalado en su sistema:** el servidor arranca, analiza un `.fud` y lo
  formatea. Si falta un binario, la extensión se instala igual y falla en silencio.
- [ ] **T27. Publicarla desde `release.yml`**, después de npm y con la misma aprobación. Policy de
  *Trusted Publishing* en el publisher, apuntando a este repo y a ese workflow.
- [ ] **T28. La ficha del Marketplace:** descripción, categorías, palabras clave, capturas y enlaces a
  fudic.dev.

**Hecho cuando** los seis paquetes están construidos y probados en GitHub, sin publicar.

### Fase 5. Estreno

El orden importa: la confianza de npm caduca si no se publica con ella **en dos días**. Con las fases
0 a 4 terminadas:

- [ ] **T29. Cuenta de npm.** Doble factor activado y repaso de quién puede publicar: `@fudic/core`
  tiene dos mantenedores.
- [ ] **T30. Reservar los 31 nombres que faltan** con un `0.0.1` vacío. npm solo deja activar la
  confianza en paquetes que ya existen. Lo hace Pedro, con su sesión y un script preparado.
- [ ] **T31. Activar la confianza en los 32** con `npm trust`, apuntando a `release.yml` y al entorno
  `release`, y con permiso para `npm publish`: por defecto solo permite dejar la versión en espera.
- [ ] **T32. Publicar la `0.1.0`** en npm y en el Marketplace.
- [ ] **T33. Cerrar la puerta.** Prohibir la publicación con token en los 32 y marcar los `0.0.1` como
  obsoletos.

**Hecho cuando** alguien sin este repo instala la CLI desde npm y la extensión desde VS Code, y
completa el primer tutorial.

### Fase 6. Contarlo y mantenerlo

- [ ] **T34. La web:** instalación desde npm, enlace a la extensión, cambios por versión y qué promete
  cada número (D3).
- [ ] **T35. Desplegar la web con cada versión (D11).**
- [ ] **T36. Skill `publicar`**, con los pasos de una versión de principio a fin.
- [ ] **T37. La CLI global de Pedro** se instala desde npm. Verdaccio queda para probar lo no publicado.

## 5. El editor por delante del proyecto

La extensión se actualiza sola y lleva dentro su propio compilador. El proyecto fija el suyo. Con la
extensión en `0.2.0` y el proyecto en `0.1.0`, el editor puede dar por buena una sintaxis que el
build rechaza.

Con `0.1.x` el riesgo es pequeño, y desaparece al actualizar el proyecto. Antes de la `0.2.0` hay que
elegir entre dos salidas: que la extensión use el servidor instalado en el proyecto, como ya hace con
TypeScript, o que avise cuando las versiones no coinciden.

## 6. Cómo será una versión normal

1. Cada PR que cambia algo para el usuario trae su nota.
2. Para publicar, se ejecuta el comando de T08 en una rama y se abre el PR de la versión. Al cambiar
   los 32 paquetes, `close` lo pasa todo.
3. Pedro lo fusiona, lanza `release` y aprueba.
4. npm, extensión, tag, release de GitHub y web salen de ahí.

El PR de la versión lo abrimos nosotros y no un bot: los PR que abre un workflow con el token normal
de GitHub no lanzan otros workflows, y `close` no se ejecutaría.

## 7. Solo puede hacerlo Pedro

- Activar las reglas de `main` (T03), o autorizar que se activen por él.
- Crear el publisher y su policy (T22, T27).
- Reservar los nombres y activar la confianza en npm (T29 a T31, T33).
- Aprobar cada publicación.

## 8. Fuentes

Consultadas el 2026-12-24.

- npm, *trusted publishing*: <https://docs.npmjs.com/trusted-publishers>
- npm, `npm trust`: <https://docs.npmjs.com/cli/v11/commands/npm-trust>
- VS Code, publicar extensiones: <https://code.visualstudio.com/api/working-with-extensions/publishing-extension>
- Changesets 3, cambios: <https://github.com/changesets/changesets/blob/main/packages/cli/CHANGELOG.md>
