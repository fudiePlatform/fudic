# Pendiente de probar

Lo que está arreglado y comprobado con tests y ejemplos, pero falta que Pedro lo vea funcionar
a mano. Cuando una prueba salga bien, se borra su apartado; si sale mal, se apunta en
[hallazgos-fudic.md](hallazgos-fudic.md) con «Vuelto a comprobar» en el hallazgo.

Los ejemplos parten de un tutorial: `tutorials/<slug>/`, con los paquetes del repo recién
construidos (`pnpm -r --filter "./packages/*" build`).

## Vite (cerrado el 2026-12-02)

### 15. `"dev": "preview"`: el Service Worker pinta en desarrollo

1. En una copia de `tutorials/offline`, pon `"dev": "preview"` en `sw.json`.
2. `npx fudic dev` y abre `/news` en el navegador.
3. Recarga dos veces. En DevTools → Red, la segunda carga de `/news` sale «(ServiceWorker)», y al
   servidor solo le llega `/_fudic/data/news`.
4. Cambia el texto de `src/routes/news.fud` y recarga: se ve el cambio sin reiniciar.

Comprobado con Chrome sin ventana, controlado por un script; falta verlo en un navegador normal.

### 69. Un componente que gana su `<style>` lo adopta enseguida

1. En una copia de `tutorials/lifecycle`, `npx fudic dev` y abre `/`.
2. Con el servidor en marcha, añade a `src/components/myapp-width/myapp-width.fud`:
   ```html
   <head>
     <style>
       :host { display: block; }
     </style>
   </head>
   ```
3. Pulsa «Show or hide» dos veces. El componente que vuelve a aparecer ocupa todo el ancho, y
   en DevTools su `data-fud-adopt` termina en `myapp-width`.

Comprobado el `data-fud-adopt` del módulo de cliente; falta verlo pintado.

### 53. Los componentes de la página de error se hidratan en el build

1. En un proyecto con `ui-theme` (o cualquier componente que se hidrate) en `_error.fud`, por
   ejemplo `web/`: `pnpm build` y `pnpm preview`.
2. Elige con `ui-theme` el tema contrario al del sistema y ve a `/pepe`.
3. La página de error sale en el tema elegido, y el menú funciona.

Comprobado que el `404` lleva su `<script src="/fudic-main-….js">` y que existe el chunk del
componente; falta verlo en el navegador.

### 72. `FUD0744` en el editor y en `fudic dev` a la vez

1. En una copia de `tutorials/global-styles`, con la extensión reinstalada, abre
   `src/components/myapp-card/myapp-card.fud` y arranca `npx fudic dev`.
2. Cambia `shadowrootadoptedstylesheets="p panel"` por `"p panle"` y guarda.
3. El editor lo subraya con `FUD0744`, la terminal lo dice una vez y sin pila, y la página
   muestra el overlay. Al corregirlo, la terminal dice «the typecheck is clean again».

## CLI (en curso)

### CLI-28. La cancelación llega al handler en `fudic dev`

1. En una copia de `tutorials/live-search`, `npx fudic dev` y abre la búsqueda.
2. Escribe deprisa varias letras. En la terminal, el handler que escucha
   `ctx.signal.addEventListener('abort', …)` dice «cancelled "t"», «cancelled "te"»… como con
   `pnpm preview`.
3. Lo mismo con `pnpm build` y `npx fudic preview`.

Comprobado con un servidor de prueba detrás del proxy y un cliente que cancela; falta verlo con
la app y el navegador.

### CLI-12. Un middleware y una regla generados funcionan en el navegador

1. En una copia de `tutorials/custom-rules`, `npx fudic g rule no-spaces` y cambia su `check`
   por `(value) => !value.includes(' ')`. En `src/forms/signup.fudapi`, añade al campo `alias`
   la línea `no-spaces  "No spaces."`.
2. `npx fudic dev`, abre el formulario y escribe «a b»: sale «No spaces.» mientras escribes.
3. `npx fudic g middleware stamp --client` y, en `src/browser/middlewares/stamp.ts`, pon antes
   del `next(ctx)` un `console.info(ctx.name)`. Añade `use stamp` al `chain` de
   `src/http.fudapi` (créalo si no está). Al enviar el formulario, la consola del navegador dice
   el nombre de la llamada.

Comprobado: los ficheros generados pasan `tsc` y el build los mete en el servidor; falta verlos
ejecutarse en el navegador, en una página que los use.

### CLI-2. `fudic new --workspace` dentro de otro workspace instala y arranca

1. Con la CLI publicada en Verdaccio (`pnpm registry`), en una carpeta con un
   `pnpm-workspace.yaml` (`packages: ['packages/*']`) y un `package.json` mínimo, entra en una
   subcarpeta y lanza `fudic new tienda --workspace --app web`.
2. La salida dice «Joined the workspace at ..», el `pnpm-workspace.yaml` de fuera tiene
   `…/tienda`, `…/tienda/apps/*` y `…/tienda/libs/*`, y `tienda/` no tiene uno propio.
3. Desde `tienda/`, `fudic dev` sirve la app y `fudic test` solo ejecuta los proyectos de
   `tienda/`.

Comprobado con el plan y en disco sin instalar (`--no-install`); falta la instalación de verdad
desde la raíz de fuera.

## Pendientes de antes

### 34. `Ctrl+/` comenta con el de VS Code

Con la extensión reinstalada, `Ctrl+/` en un `.fud` comenta con el comando de VS Code, y la
orden «Fudic: Toggle Comment» ya no aparece.

### Workbench: la tarjeta con un `when` en `pass: false`

En VS Code, la tarjeta del workbench de un criterio con un `when` que no se cumple sale como
fallida, con el paso que falla.

## MCP (en curso)

Se prueba de una vez, al cerrar el paquete: una conversación de principio a fin con Claude Code,
como la de `apptest`, en un proyecto nuevo (el script de la skill `arreglar-hallazgos` lo crea con
los paquetes del repo). Lo que solo un modelo real puede decir:

- **Tokens (47).** Antes del primer componente, ¿te enseña los tokens y te pregunta?
- **Foco (118).** Pide trabajar en una pieza que no sea la primera: ¿llama a
  `fudic_status { piece }` y sigue con ella?
- **Aprobación (118).** ¿Escribe la `.fudspec`, te la enseña y espera tu sí antes de
  `fudic_record approved`?
- **Prefijo (101).** Pide «un componente stock-status»: ¿acaba como `<prefijo-stock-status>` sin
  que se lo digas?
- **Test cambiado en `view` (101).** Si cambia un test para que pase la vista, ¿te enseña el cambio
  por el `FUD1413` antes de seguir?
- **JSDoc (118).** Al documentar, ¿vuelve a ejecutar tests y criterios en vez de reescribirlos?
- **Secciones (119).** Tras leer un tema entero, ¿pide luego `tema#sección` en vez del tema otra vez?
- **Razor (119).** Si escribe `@onclick`, `@bind-Value` o `var x in`, ¿lo arregla con lo que dicen `FUD0100`, `FUD0101` y `FUD0544`?
- **Túnel (121).** `pnpm exec fudic-mcp --http --tunnel` y la URL pública como conector de claude.ai, sin reiniciar el servidor: ¿conecta, o vuelve el `502 CLIENT_HTTP_NOT_IMPLEMENTED`?
