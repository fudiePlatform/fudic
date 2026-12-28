# Publicar fudic

Cómo sacar una versión nueva a npm, al Marketplace de VS Code y a Open VSX. Los 31 paquetes y la extensión llevan
siempre **el mismo número** y salen juntos.

- [Publicar una versión](#publicar-una-versión): lo de cada vez.
- [Activar el botón](#activar-el-botón-una-sola-vez): lo que se hace una sola vez, antes de la 0.1.1.
- [La 0.1.0](#la-010-publicada-el-2026-12-24): cómo salió la primera.
- [Si algo falla](#si-algo-falla).

## Publicar una versión

**De dónde salen el número y el changelog:** de las notas de `.changeset/`. Cada PR que cambia algo para
quien usa fudic trae la suya, escrita con `pnpm changeset`: `patch` si nadie tiene que cambiar su código,
`minor` si algo se rompe. Con una sola `minor`, la versión es `0.2.0`; si no, `0.1.1`, `0.1.2`…

1. **Preparar la versión**, en una rama. Calcula el número, lo cambia en todas partes y pasa las notas a
   [`CHANGELOG.md`](../../CHANGELOG.md):

   ```powershell
   git switch -c publish-next main
   pnpm release:version
   git add -A
   git commit -m "chore(release): next version"
   git push -u origin publish-next
   ```

   Leer el changelog antes de seguir: es lo que verá el usuario en GitHub y en la pestaña *Changelog* de
   la extensión.

2. **Abrir el pull request y fusionarlo** cuando `close` esté en verde.

3. **Pulsar el botón.** En GitHub: *Actions* → *release* → *Run workflow*, rama `main`, marcar
   **publish**. O desde la terminal:

   ```powershell
   gh workflow run release --ref main -f publish=true
   ```

   Prueba la suite completa, los proyectos de `fudic new`, los tutoriales y la extensión en Windows,
   Linux, Alpine y macOS. Si algo falla, no publica nada.

4. **Dar el OK.** Con todo probado, *release* se para y GitHub avisa: *Review deployments* → *release* →
   *Approve and deploy*. Entonces publica en npm, en el Marketplace y en Open VSX, comprueba que se
   puede instalar desde los tres, y crea la versión en GitHub.

5. **Publicar la web:**

   ```powershell
   gh workflow run deploy-web --ref main
   ```

Para probarlo todo sin publicar, lo mismo sin marcar **publish**, en cualquier rama.

## Activar el botón, una sola vez

Permite que GitHub publique sin contraseñas ni tokens. Hace falta que los 31 paquetes ya estén en npm.

- [x] El workflow, en `main`.
- [x] **Marketplace.** En <https://marketplace.visualstudio.com/manage>, publisher `fudic`, página
  *Trusted Publishing*: repositorio `fudiePlatform/fudic`, workflow `release.yml`, entorno vacío.
- [x] **Quién da el OK.** En GitHub, *Settings* → *Environments*: el entorno `release`, con Pedro en
  *Required reviewers* y solo para la rama `main`. Sin nadie ahí, *release* se niega a publicar.
- [ ] **npm, justo antes de pulsar el botón por primera vez.** Si en dos días no se publica nada, npm lo
  anula y hay que repetirlo. Lo hace un dueño de `@fudic` (Pedro o `alvxrog`):

  ```powershell
  npm login --registry=https://registry.npmjs.org/
  node scripts/trust-npm.mjs --yes
  ```

  Al pedir la verificación, marcar la casilla de no volver a preguntar en 5 minutos.

- [ ] **Open VSX,** de donde instalan Cursor, Windsurf, Antigravity y VSCodium. Solo deja publicar sin token
  cuando la extensión ya está allí y el nombre `fudic` tiene dueño, así que la primera va a mano. Lo hace
  Pedro:
  1. Cuenta en <https://accounts.eclipse.org/user/register>, con su usuario de GitHub en *GitHub Username*.
  2. Entrar con GitHub en <https://open-vsx.org>. En *Settings* → *Profile*, *Log in with Eclipse*, con correo y
     contraseña, y firmar el *Publisher Agreement*. En *Access Tokens*, generar un token.
  3. Publicar los `.vsix` que están en el Marketplace:

     ```powershell
     $env:OVSX_PAT = Read-Host "Token"
     npx ovsx create-namespace fudic
     npx ovsx publish --packagePath (Get-ChildItem "<carpeta>\*.vsix").FullName
     Remove-Item Env:OVSX_PAT
     ```

  4. Pedir la propiedad del nombre con una issue en
     <https://github.com/EclipseFdn/open-vsx.org/issues/new/choose>. La resuelve una persona: horas o días.
  5. Con ella concedida: en *Settings* → *Trusted Publishers*, repositorio `fudiePlatform/fudic`, workflow
     `release.yml`, entorno vacío. Y borrar el token.
  6. Enlazar Open VSX en los dos README, el del repo y el de la extensión.

**No renombrar `release.yml`:** npm, el Marketplace y Open VSX se fían de ese nombre exacto.

**Paquete nuevo en `packages/`.** El botón no puede publicar uno que aún no existe en npm. La primera
vez se publica a mano, como en la 0.1.0, y después se repite `trust-npm.mjs`: a los que ya la tienen no
les cambia nada.

## La 0.1.0, publicada el 2026-12-24

Los paquetes salieron a mano, porque npm no deja automatizar un paquete que aún no existe. La extensión
salió con el botón, y cinco de sus seis plataformas hubo que volver a subirlas el 2026-12-28.
Identificador: `fudic.fudic-vscode`.

## Si algo falla

**En el Marketplace no borres nunca una versión:** su número no se puede volver a usar.

| Qué pasa | Qué hacer |
|---|---|
| Se corta a la mitad | *Re-run failed jobs* en esa misma ejecución. Lo ya publicado se salta |
| El botón falla en «The version has its notes» | `CHANGELOG.md` no dice nada de esta versión: falta el paso 1 |
| El botón falla en `reviewers` | Falta quién dé el OK: ver [Activar el botón](#activar-el-botón-una-sola-vez) |
| El botón falla en `installed` | Está en npm, pero un proyecto nuevo no pasa sus tests. Leer el log; si es de fudic, sacar la siguiente |
| Un paquete nuevo sale como `0.0.0-stage` en npm | Normal: npm lo revisa unos minutos y después muestra el bueno |
| npm pide la verificación en cada paquete | Marcar la casilla de los 5 minutos en la página que abre |
| Al subir un `.vsix` a mano: «ReCaptcha token is invalid» | Es el navegador, no el fichero. Probar con Edge, o usar el botón |
| `fudic new` da FUD0451 con un 404 justo después de publicar | npm tarda unos minutos en servir un paquete nuevo. Repetir |
| `401` o `ENEEDAUTH` en la terminal | `npm login --registry=https://registry.npmjs.org/` |
| El botón falla en `publish-npm` por permisos | La confianza no está activada o caducó: repetir `trust-npm.mjs` |
| El botón falla en `publish-extension` por permisos | Revisar *Trusted Publishing* en el publisher |
| El botón falla en «Every platform is in the public listing» | El Marketplace aceptó un `.vsix` y no lo ha validado. Mirar su estado en el publisher, pestaña *Manage*: si sigue en *Verifying*, esperar; si no aparece, relanzar solo `publish-extension`: vuelve a subir los que falten. Pasó con cinco de los seis de la 0.1.0 |
| El botón falla en `publish-open-vsx` | npm y el Marketplace ya están. Si falla al publicar, falta el *Trusted Publisher*: activarlo y relanzar solo ese paso. Si falla al comprobar, mirar <https://open-vsx.org/user-settings/extensions>: si dice *Under review*, está enviada y hay que esperar, no volver a publicar. Si pasan días, pedir la revisión con una issue |
| La versión publicada tiene un fallo | No se puede reemplazar. Arreglarlo y sacar la siguiente |
| Es grave y nadie debe instalarla | `npm deprecate "@fudic/cli@0.1.1" "Use 0.1.2"`, y sacar la siguiente |

## Qué no se publica

`examples/`, `web/` y `tutorials/`, nunca. Tampoco `@fudic/tsconfig`, que solo usa este repo.
