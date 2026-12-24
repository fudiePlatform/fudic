# Publicar fudic: paquetes en npm y extensión en el Marketplace

**Estado:** borrador, en revisión con Pedro. Nada de esto está implementado.
**Fecha:** 2026-12-24

Este documento reúne todas las tareas para pasar de «fudic se prueba con Verdaccio» a «fudic se
instala desde npm y la extensión desde VS Code», y para que cada versión siguiente salga igual.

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
| D6 | Entrar en `main` | Solo por pull request con `close` en verde, también para los administradores | [ ] |
| D7 | Cómo se publica | A mano desde GitHub Actions, con la aprobación de Pedro y sin tokens guardados | [ ] |
| D8 | Identificador de la extensión, **que no se puede cambiar después** | `fudic.fudic` (hoy sería `fudic.fudic-vscode`) | [ ] |
| D9 | Versiones de prueba | En npm, con la etiqueta `next`. En el Marketplace no: no admite `0.2.0-next.1` | [ ] |
| D10 | El editor va por delante del proyecto (§4) | Aceptarlo en la 0.1 y documentarlo; resolverlo antes de la 0.2.0 | [ ] |
| D11 | Cuándo se despliega la web | Con cada versión, para que no documente algo que aún no está en npm | [ ] |

## 3. Tareas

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

## 4. El editor por delante del proyecto

La extensión se actualiza sola y lleva dentro su propio compilador. El proyecto fija el suyo. Con la
extensión en `0.2.0` y el proyecto en `0.1.0`, el editor puede dar por buena una sintaxis que el
build rechaza.

Con `0.1.x` el riesgo es pequeño, y desaparece al actualizar el proyecto. Antes de la `0.2.0` hay que
elegir entre dos salidas: que la extensión use el servidor instalado en el proyecto, como ya hace con
TypeScript, o que avise cuando las versiones no coinciden.

## 5. Cómo será una versión normal

1. Cada PR que cambia algo para el usuario trae su nota.
2. Para publicar, se ejecuta el comando de T08 en una rama y se abre el PR de la versión. Al cambiar
   los 32 paquetes, `close` lo pasa todo.
3. Pedro lo fusiona, lanza `release` y aprueba.
4. npm, extensión, tag, release de GitHub y web salen de ahí.

El PR de la versión lo abrimos nosotros y no un bot: los PR que abre un workflow con el token normal
de GitHub no lanzan otros workflows, y `close` no se ejecutaría.

## 6. Solo puede hacerlo Pedro

- Activar las reglas de `main` (T03), o autorizar que se activen por él.
- Crear el publisher y su policy (T22, T27).
- Reservar los nombres y activar la confianza en npm (T29 a T31, T33).
- Aprobar cada publicación.

## 7. Fuentes

Consultadas el 2026-12-24.

- npm, *trusted publishing*: <https://docs.npmjs.com/trusted-publishers>
- npm, `npm trust`: <https://docs.npmjs.com/cli/v11/commands/npm-trust>
- VS Code, publicar extensiones: <https://code.visualstudio.com/api/working-with-extensions/publishing-extension>
- Changesets 3, cambios: <https://github.com/changesets/changesets/blob/main/packages/cli/CHANGELOG.md>
