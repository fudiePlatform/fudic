# Publicar fudic

Cómo sacar una versión nueva a npm y al Marketplace de VS Code. Los 31 paquetes y la extensión llevan
siempre **el mismo número** y salen juntos.

- [Publicar una versión](#publicar-una-versión): lo de cada vez.
- [Activar el botón](#activar-el-botón-una-sola-vez): lo que se hace una sola vez, antes de la 0.1.1.
- [La 0.1.0](#la-010-publicada-el-2026-12-24): cómo salió la primera.
- [Si algo falla](#si-algo-falla).

## Publicar una versión

**Qué número toca:** `0.1.1`, `0.1.2`… si nadie tiene que cambiar su código. `0.2.0` si algo se rompe.

1. **Cambiar el número**, en una rama. Lo cambia en todas partes:

   ```powershell
   git switch -c publish-0.1.1 main
   node scripts/set-version.mjs 0.1.1
   git commit -am "chore(release): version 0.1.1"
   git push -u origin publish-0.1.1
   ```

2. **Pasar la suite completa** y esperar a que esté en verde. Son unos 12 minutos:

   ```powershell
   gh workflow run close --ref publish-0.1.1
   ```

3. **Fusionar la rama en `main`.**

4. **Pulsar el botón.** En GitHub: *Actions* → *release* → *Run workflow*, rama `main`, marcar
   **publish**. O desde la terminal:

   ```powershell
   gh workflow run release --ref main -f publish=true
   ```

   Construye y prueba todo, publica en npm, después en el Marketplace, y crea la versión en GitHub.

5. **Comprobarlo como un usuario**, y publicar la web:

   ```powershell
   npm install -g @fudic/cli
   fudic --version
   gh workflow run deploy-web --ref main
   ```

## Activar el botón, una sola vez

Permite que GitHub publique sin contraseñas ni tokens. Hace falta que los 31 paquetes ya estén en npm.

- [x] El workflow, en `main`.
- [x] **Marketplace.** En <https://marketplace.visualstudio.com/manage>, publisher `fudic`, página
  *Trusted Publishing*: repositorio `fudiePlatform/fudic`, workflow `release.yml`, entorno vacío.
- [ ] **npm, justo antes de pulsar el botón por primera vez.** Si en dos días no se publica nada, npm lo
  anula y hay que repetirlo. Lo hace un dueño de `@fudic` (Pedro o `alvxrog`):

  ```powershell
  npm login --registry=https://registry.npmjs.org/
  node scripts/trust-npm.mjs --yes
  ```

  Al pedir la verificación, marcar la casilla de no volver a preguntar en 5 minutos.

**No renombrar `release.yml`:** npm y el Marketplace se fían de ese nombre exacto.

**Paquete nuevo en `packages/`.** El botón no puede publicar uno que aún no existe en npm. La primera
vez se publica a mano, como en la 0.1.0, y después se repite `trust-npm.mjs`: a los que ya la tienen no
les cambia nada.

## La 0.1.0, publicada el 2026-12-24

Los paquetes salieron a mano, porque npm no deja automatizar un paquete que aún no existe. La extensión
salió con el botón: menos de 5 minutos en total. Identificador: `fudic.fudic-vscode`.

- [ ] Desplegar la web, que ya habla de la 0.1.0.

## Si algo falla

**En el Marketplace no borres nunca una versión:** su número no se puede volver a usar.

| Qué pasa | Qué hacer |
|---|---|
| Se corta a la mitad | Repetir lo mismo, el botón o el comando. Lo ya publicado se salta |
| Un paquete nuevo sale como `0.0.0-stage` en npm | Normal: npm lo revisa unos minutos y después muestra el bueno |
| npm pide la verificación en cada paquete | Marcar la casilla de los 5 minutos en la página que abre |
| Al subir un `.vsix` a mano: «ReCaptcha token is invalid» | Es el navegador, no el fichero. Probar con Edge, o usar el botón |
| `fudic new` da FUD0451 con un 404 justo después de publicar | npm tarda unos minutos en servir un paquete nuevo. Repetir |
| `401` o `ENEEDAUTH` en la terminal | `npm login --registry=https://registry.npmjs.org/` |
| El botón falla en `publish-npm` por permisos | La confianza no está activada o caducó: repetir `trust-npm.mjs` |
| El botón falla en `publish-extension` por permisos | Revisar *Trusted Publishing* en el publisher |
| El botón falla en «Every platform is in the public listing» | El Marketplace aceptó un `.vsix` y no lo ha validado. Mirar su estado en el publisher, pestaña *Manage*: si sigue en *Verifying*, esperar; si no aparece, relanzar solo `publish-extension`: vuelve a subir los que falten. Pasó con cinco de los seis de la 0.1.0 |
| La versión publicada tiene un fallo | No se puede reemplazar. Arreglarlo y sacar la siguiente |
| Es grave y nadie debe instalarla | `npm deprecate "@fudic/cli@0.1.1" "Use 0.1.2"`, y sacar la siguiente |

## Qué no se publica

`examples/`, `web/` y `tutorials/`, nunca. Tampoco `@fudic/tsconfig`, que solo usa este repo.
