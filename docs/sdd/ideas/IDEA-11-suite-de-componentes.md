# IDEA-11 — La suite de componentes `@fudic/ui`, y el relevo

> **Estado:** en marcha. Cierre de la sesión del 2026-12-28.
> **Para quién:** la sesión que siga. La primera parte es el relevo; la segunda, el mapa de la suite.
> **Dónde está:** en `main`, desde el PR [#17](https://github.com/fudiePlatform/fudic/pull/17). Sin publicar en npm.
> Cada componente nuevo sale de `main` en su rama, siempre en la misma carpeta: `.claude/worktrees/fudic-ui`.

## Parte 1 — El relevo

### Qué quiere Pedro

Una suite **completa**, instalable como librería (`@fudic/ui`), de calidad extrema y tendiendo al 100 %
en accesibilidad. Se ve en `/_guide` de cada proyecto y en la web, en `/components/`.

### Dónde estamos

| Componente | Criterios | Aspecto | Cerrado |
|---|---|---|---|
| `fud-icon` | aprobados (12) | aprobado | sí |
| `fud-spinner` | aprobados (9) | aprobado | sí |
| `fud-button` | aprobados (17) | aprobado | sí |
| `fud-submit` | aprobados (10) | aprobado, con la prop `form` | sí |
| `fud-reset` | aprobados (6) | aprobado | sí |
| `fud-link-button` | aprobados (8) | aprobado | sí |
| `fud-dialog` | aprobados (47) | aprobado | sí |
| `fud-error` | aprobados (4) | aprobado | sí |
| `fud-text-field` | aprobados (24) | aprobado, con contador opcional | sí |
| `fud-switch` | aprobados (16) | aprobado | sí |
| `fud-textarea` | aprobados (25) | aprobado | sí |
| `fud-summary` | aprobados (6) | aprobado | sí |
| `fud-checkbox` | aprobados (23) | aprobado | sí |
| `fud-radio` | aprobados (20) | aprobado | sí |
| `fud-cards` | aprobados (19) | aprobado | sí |
| `fud-segmented` | aprobados (20) | aprobado | sí |
| `fud-rating` | aprobados (16) | aprobado | sí |
| `fud-fieldset` | aprobados (6) | aprobado | sí |
| `fud-search` | aprobados (26) | aprobado | sí |
| `fud-code` | aprobados (28) | aprobado | sí |

**Resuelto, el formulario con datos de `load`** (PR 18, 2026-12-30): sale pintado con ellos del servidor, sin tocar los componentes. O `load` devuelve
el formulario, o la página se lo da con `$set`. El ejemplo está en `examples/basic` (`/usuarios/1` y `/usuarios/1/datos`).

**Cerrado es `locked`** (Pedro, 2026-12-29: «los quiero todos en lock, no en done»). El `.fudlog` de un componente cerrado acaba en `locked by Pedro-Hurtado`.
Mientras esté así no se toca ni se vuelve a aprobar: `fudic_record` y `fudic_write` contestan `FUD1414`. Solo lo abre `reopened`, y solo si Pedro lo
pide. `packages/ui/src/library.test.ts` falla si un componente, algo de lo que lo
compone o una hoja con la que se dibuja cambia sin que Pedro lo apruebe otra vez y su `.fudlog` lo diga (`fudic_record`).

SDD-96 (los iconos de la guía) está en `Hecho`.

GitHub, en el commit `5729ba82`: todo en verde menos un test de navegador, el del Enter temprano, arreglado el
2026-12-29.
Ningún paquete baja de cobertura respecto a `main`.

### Por dónde seguir

1. **Hecho el 2026-12-29: el Enter temprano de `fud-submit`.** Lo espera el runtime
   (`packages/core/src/hydrate/enter.ts`), así que vale para cualquier botón de enviar que ponga un
   componente. El formulario de un solo campo lo envía el navegador, y no se toca.
2. **Hecho el 2026-12-29: los cuatro botones**, aprobados por Pedro y cerrados.
3. **Rehacer los tres borradores**, hablando antes sus props:
   - `fud-dialog`: **hecho y cerrado el 2026-12-29**. Es también el panel lateral y el inferior:
     `placement` con nueve posiciones y `edge` para pegarlo a su lado. Avisa con `close` en su etiqueta,
     con la respuesta (`data-value`) en `event.detail`; admite un formulario, y `open` es una señal para
     abrirlo y cerrarlo desde la página. Al cerrarse limpia su formulario, y con `alert` es un `alertdialog`
     que lee también su texto.
   - `fud-text-field` y `fud-error`: **hechos y cerrados el 2026-12-29**. Con `inputmode`
     para el teclado del móvil. El botón de mostrar la contraseña no va dentro: es un ejemplo en la página, con `slot="end"`.
     El asterisco lo explica el formulario, no el campo. Sin control, los mensajes son del componente (`wording`, con `t()`)
     y salen en el idioma de la página; el `.error` de la página se quita al editar, y nunca hay dos errores a la vez. La hoja común
     `field` (`src/styles/field.css`) es la de todos los campos.
   - `fud-switch`: **rehecho y cerrado el 2026-12-29**. Sin bus: se usa como una
     casilla, con `change` y `$value`, que ahora traspasa el host de un componente de formulario. Para volver atrás si el servidor dice que no, una señal en `.checked`, como en
     `examples/basic`. Sin `required` ni `readonly`.
   - **La ayuda y el error comparten sitio** en todos los campos (`.room` de `field.css`), aprobado el 2026-12-29: cuando sale
     el error, nada se mueve.
   - `fud-summary`: props `issues` y `label`, aprobadas el 2026-12-29. Recibe `$issues()`, como `form-errores` de
     `examples/basic`, y va **debajo** del botón de enviar. El foco va al primer campo con error. El `id` de cada campo lo pone
     el compilador cuando la vista usa `$issues()`.
4. Seguir por el mapa de la parte 2.

### Los PR, hasta que la suite esté terminada

Pedro, 2027-01-02. El PR 17 ya era demasiado grande, y quedan unos 60 componentes: se fusiona en `main` y se sigue desde ahí.

- **Un PR pequeño por componente, o por familia como mucho,** desde `main` y contra `main`. `close` corre en cada push y prueba lo que cambia.
- **Sin worktrees por componente:** crear uno hace perder mucho tiempo. Se cambia de rama en la misma carpeta, que conserva `node_modules` y
  `dist`: `git fetch` y `git switch -c fud-… origin/main`.
- **No se publica ninguna versión hasta que estén todos los componentes cerrados.** Entonces sale la 0.2.0. Antes no se toca ninguna versión.
  `@fudic/ui` no existe aún en npm: la primera vez se publica a mano (`docs/publish/README.md`).
- **El reparto:** Pedro y la sesión hablan las props; la sesión hace el componente; un agente hace su página, su demo y sus traducciones; menú, portada
  y `contracts.fud` los junta la sesión. Ella lo prueba en Chrome, Edge, Firefox y WebKit, y Pedro lo revisa en la web.
- **Safari lo prueba Pedro** en su Mac. El iPhone tiene que pedirlo: será una sola sesión al final, con todo publicado en fudic.dev.
- **Dónde se trabaja:** en la carpeta de Pedro, `.claude/worktrees/fudic-ui`, en la rama del componente, y el `localhost:5173` sale de ella: lo que
  lee es lo que se ejecuta. Los arreglos de fudic, aparte, en `.claude/worktrees/arreglo-…`.
- **La carpeta se deja siempre limpia:** lo que está a medias va en un commit de su rama, sin PR. Con ficheros sueltos, la sesión siguiente se
  va a otro worktree.
- **Dos paradas:** el código del componente, en un commit de su rama y sin PR, cuando pasa sus criterios y antes de hacer su página; y la página, ya probada. Hasta su
  visto bueno no se sigue. Los arreglos internos de fudic no los revisa: se comprueban y se fusionan en verde.
- **Por lotes, los pequeños** (Pedro, 2027-01-02): de 3 a 5 de la misma familia en un PR, con sus props y criterios en un solo mensaje y un commit
  por componente. Solos, los que tienen teclado, foco o capas propias.
- **Una conversación por componente o por lote.** El 2027-01-02 se hizo todo en una: la barra costó unos 8 minutos, y los fallos ajenos que salieron de
  ella, el resto del día. Un fallo ajeno va a `docs/fallos-abiertos.md` y lo arregla otra sesión; el componente no se cierra hasta entonces.
- **Los que faltan:** la barra de progreso y los ficheros, que van juntos (abajo); combobox y selección múltiple; calendario y rango de fechas.

### En marcha: `fud-progress` y `fud-file`, en la rama `fud-file`

Props y criterios aprobados por Pedro el 2027-01-02.

**`fud-progress`** está hecho, en un commit de la rama y sin PR, con 18 criterios en verde en los tres navegadores. Falta:

1. Pasar el cálculo de la vista (`@{ const done = … }`) a un `computed` en `@code`: a Pedro no le gusta el código en la vista. Necesita el PR 33.
2. Su visto bueno al código. Props: `label`, `value`, `max` (sin valor por defecto: sin él no se conoce el total), `bare`, `size`.
3. Con su página: un criterio de que nada se mueve al aparecer el porcentaje, el «25 %» en español, y Lighthouse por las animaciones.

**`fud-file`** está sin empezar. Un recuadro que es el `<input type="file">` del navegador, y debajo la lista: miniatura o icono, nombre, tamaño y quitar.
Lleva dentro `fud-error`, `fud-button`, `fud-icon` y `fud-progress` (`bare`, `sm`). Faltan en la guía los iconos de documento y de subir.

- Props: `ctrl`, `label`, `multiple`, `accept`, `maxSize` (`"5mb"`), `max`, `action`, `help`, `error`, `required`, `disabled`, `progress`, `uploads`.
  Sin `value`: el navegador no deja rellenarlo. `library.test.ts` lo exige en todo campo, y ahí será la excepción.
- Con `control` mandan las reglas del formulario; `accept`, `maxSize` y `max` son para uno sin fudic.
- Lo que no vale se queda en la lista con su error. Las imágenes llevan siempre miniatura, en un `<canvas>` y no con `blob:`, que una CSP estricta
  bloquea. El fichero que ya tenía el registro lo enseña la página.
- `change` al elegir, soltar o quitar. Con `uploads`, además `add`, `retry` y `remove`.
- **Dos formas de subir.** Al enviar: `.progress=@form.$progress()`, repartido entre los ficheros, que viajan en orden. Como Gmail: cada uno al
  elegirlo, con una `task` por fichero en `.uploads=@uploads()`, lista de `{ file, task }`. Por comprobar: una `task` creada dentro de un evento.

Criterios de `fud-file`:

1. Su etiqueta le da nombre y su ayuda lo describe.
2. Elegido uno, se ven su nombre y su tamaño, en el idioma de la página.
3. Sin `multiple`, elegir otro sustituye.
4. Con `multiple`, elegir otra vez suma.
5. El mismo dos veces sale una.
6. Soltarlo encima es elegirlo.
7. Lo elegido antes de que llegue el código no se pierde.
8. Una imagen enseña su miniatura; lo demás, o una que no se puede abrir, un icono.
9. Cada botón dice qué quita.
10. Lo quitado no se envía.
11. Al quitar, el foco va al siguiente o, si no quedan, al campo.
12. El lector de pantalla oye qué se añade y qué se quita.
13. Sin fudic, envía todos con su `name`.
14. Con `control`, el formulario recibe un `File`, o la lista.
15. Elegir, soltar y quitar dan un solo `change`.
16. El reset, el del navegador y el de fudic, lo vacía.
17. Con `disabled` no se elige, no se quita, no se envía y no frena.
18. Obligatorio y vacío, frena, lo dice y recibe el foco.
19. Un tipo que no vale se queda con su error, que dice cuál es, también soltado.
20. Igual uno que pesa demasiado.
21. Igual si hay más de `max`.
22. Al quitar el que sobra, el error se va.
23. El `error` de la página se va al cambiar los ficheros.
24. Cuando sale el error, nada se mueve.
25. Todo con el teclado, y el foco se ve.
26. El campo y los botones miden 44 × 44 al menos.
27. Cabe en 320 píxeles, con un nombre larguísimo.
28. Con `progress`, cada fichero enseña su barra, y se llenan en orden.
29. Con `uploads`, elegir o soltar da `add` solo con los nuevos que valen; los demás salen con su error y no suben.
30. Cada fila enseña su progreso, y varias avanzan a la vez.
31. Cancelar corta esa subida, quita su fila y no toca las demás.
32. Si una falla, su fila dice por qué, y «Reintentar» da `retry`.
33. Quitar una ya subida da `remove`.
34. Enviar con una a medias lo frena y lo dice.
35. Cada barra tiene nombre, y se oye cuándo termina o falla, no cada porcentaje.
36. Al aparecer o irse la barra, la fila no cambia de alto.

Para mirar en el Mac: copiar un código de `fud-code` en Safari, que el WebKit de Windows no deja escribir en el portapapeles.

Para mirar en el iPhone: el teclado que sale en cada campo, los selectores de fecha, hora y color, el código por SMS en `fud-code`, y VoiceOver.

### Cómo se trabaja un componente

A prueba desde `fud-checkbox` (Pedro, 2026-12-29: «es un calvario»). `fud-textarea` costó seis publicaciones y una
conversación entera, así que se trata de que Pedro intervenga dos veces, y no diez.

1. **Un solo mensaje antes de escribir nada**, y corto: props, criterios, y las dudas de ciclo de vida o de CSS externo. Lo que
   ya está decidido en *Uniformidad* no se pregunta: se aplica. Pedro lo aprueba o lo corrige de una vez.
2. Se hace entero sin volver a preguntar: `.fudspec` y `.fixture.ts`, rojo, vista, verde, `.example.fud`, página en
   `web/apps/components`, menú, portada, traducciones, su bloque en `web/tests/components-a11y.spec.ts` y su historial.
3. **Se publica una vez**, con sus criterios y las pruebas de su página en verde, y se comprueba en fudic.dev.
4. La otra IA lo valida. Todo lo que encuentre se arregla junto, y se publica una segunda vez.
5. Pedro aprueba el aspecto, y se cierra.

- `fud-checkbox`: ninguna publicación y unas nueve correcciones de Pedro; el objetivo eran dos. Casi todas se veían leyendo el código
  del componente o mirando la página, y los criterios estaban en verde. Antes de enseñarlo se hacen las dos cosas.
- Si aparece un problema del compilador o del runtime, se le cuenta antes de meterse en él.
- Cada componente, en una conversación nueva. Lo que se aprenda se escribe aquí.
- Al cerrar se apunta cuántas veces se publicó y cuántas tuvo que intervenir Pedro. Es lo que dirá si va más rápido.

**Por familias** (Pedro, 2026-12-29), para no ir de uno en uno. La primera, «elegir»: `fud-radio`, `fud-cards`, `fud-segmented`, `fud-rating` y
`fud-fieldset`. «Cada componente es independiente»: no comparten hoja ni código entre ellos.

- Un grupo de radios es un `<fieldset role="radiogroup" id="field" control=@ctrl>` con los radios en un `@foreach`. Las opciones, en una prop.
- La valoración son radios, y no un `range`: así tiene `required`, se puede quitar y se rellena solo con CSS. Su campo es un `str`.
- `disabled` de `fud-fieldset` no existe: sin JavaScript no llega a los campos.
- Un fallo de fudic que sale al hacer un componente se arregla en fudic, no se esquiva. De aquí salieron: `control=` en un grupo de radios y dentro de un
  `@if`, `t()` en una lista de datos, y el valor de un formulario que pasaba a otro al cambiar el `control`.

### Composición: antes de escribir uno, mirar los que hay

Pedro, 2026-12-30: «reutilizar de verdad los componentes y pensar en los que están hechos antes de abordar uno. Se llama composición».
Salió de `fud-rating`, que dibujaba sus estrellas con tres `<path>` sueltos cada una, teniendo `fud-icon`.

- **Lo primero de cada componente es una lista: qué piezas ya hechas lleva dentro.** Va en el mensaje inicial, con las props.
- **Ningún `<svg>` suelto.** Un dibujo es un icono: `fud-icon`, y si falta, un `.svg` en `packages/guide/icons`. La página lo lleva una sola vez.
- Un botón es `fud-button`; una espera, `fud-spinner`; un error, `fud-error`; una capa, `fud-dialog`. Lo que falte en una pieza hecha se le pregunta a
  Pedro, porque está en `locked`: ni se copia ni se hace otra parecida.
- Componer es usar el componente entero. No es compartir hojas de estilo ni trozos entre componentes: cada uno sigue siendo independiente.
- **Lo que decide la página no se mete dentro** (Pedro, 2026-12-30: «eso es acoplarnos a un spinner»). Un spinner dentro obliga a pasarle sus props: se deja un
  hueco con nombre, y la página pone el que quiera.
- **Un solo `fud-error` por componente:** `<fud-error error=@ctrl>@error</fud-error>`. Con control habla el formulario; sin él, la página o el navegador.

### El ejemplo de un componente

Pedro, 2026-12-30, con `fud-code`:

- **La lógica, en funciones con nombre** dentro de `@code`, que llaman a la función del servidor. La vista lee signals y engancha eventos:
  `@complete=@check($value)`. Sin condiciones en la vista, y sin buscar nada por el DOM.
- **Los textos que escribe el código van con `t()`.**
- **Una prop por línea.** Un ejemplo se ve entero, sin scroll horizontal.
- **Un primitivo no lleva `@`:** `.letters=true`, `.length=5`. Lo que ya está escrito con `@(true)` se queda.
- Si el servidor contesta en milisegundos y hay una espera que enseñar, el del ejemplo tarda un segundo, y la página lo dice.

### Uniformidad

Pedro, 2026-12-29: «quiero uniformidad en toda la suite». Quien usa la librería no se encuentra con un muro, y quien conoce
un campo los conoce todos. Lo comprueba `library.test.ts` en cada componente:

- **Partes:** `label`, `help` y `error` en todo campo; `box` e `input` si se escribe en él; si no, el control se llama por
  lo que es (`switch`). Un componente que lleva otro dentro deja pasar sus partes con `exportparts`.
- **Props de todo campo:** `control`, `label`, `value`, `help`, `error` y `disabled`, con el mismo significado.
- **El `.error` de la página se quita al editar**, en todos. Lo hace la base (`packages/forms/src/page-error.ts`) en el
  mismo elemento del `error=`; los mensajes de `required` y demás van en `data-value-missing` y compañía, con `t()`.
- **El cerrojo** solo mira los componentes que se cerraron alguna vez: uno a medias no pone GitHub en rojo.
- **El porqué, para quien los usa**, está en la web, en `/components/design`. Cada página explica el suyo.
- **Cero JavaScript siempre que se pueda, y nada al cargar.** Un campo se descarga al entrar en pantalla y se levanta al
  tocarlo o al enviar su formulario. La prueba es el bloque `fud-eager` de la página construida: ahí no sale ningún campo.
- **La accesibilidad está al 100 % y no se cambia por nada.** Un campo con la etiqueta fuera sí sube al cargar.

**Dos reglas de Pedro (2026-12-29). Se le pregunta siempre, antes de escribirlo:**

1. Cuando un componente vaya a usar algo del **ciclo de vida** (`onConnect`, `effect`, los hooks de hidratar).
2. Cuando se ponga **CSS externo** a un componente: una hoja compartida o adoptada por nombre.

### Reglas que ya han costado una corrección

- **En un bucle, `delegate:`** (`fud-code`, `fud-summary`): el evento va fuera y la función recibe la fila y el valor, `@input=@write(at, $value)`.
  Buscar la casilla en `event.target` trae estado y funciones de más. `$event`, solo para lo que no está en otro sitio.

- **No reinventar lo que fudic ya da.** Un formulario de fudic se envía con `form:=`, contesta con `@fudic:result` y
  `@fudic:error`, y sus errores van en `fud-summary`. «Guardado» es `$sent()`: ni señal, ni función, ni condición a mano. Una llamada suelta es `task`. Nada de `@submit` con
  `preventDefault`, ni esperas fingidas. Las demos que envían son de la web (`web/apps/components/src/components/demo-*`),
  con su `.fudapi`; los `.example.fud` de la librería no llaman a ningún servidor.
  Sus funciones pasan por `use csrf` (`src/http.fudapi`).
  Un formulario se envía entero, nunca campo a campo; lo que solo sabe el servidor es una regla `runs server`;. Lo que nadie recoge, un 403 o un 500, llega solo a la página de error.
- Cada página de componente enlaza con lo suyo de la documentación, y enseña el `.fudapi` de su formulario.
- Avisar a quien usa el componente es el evento nativo o una prop función. El bus, no.
- **Sin JavaScript siempre que se pueda.** `fud-button`, `fud-icon`, `fud-spinner` y `fud-link-button`
  descargan cero, y sus criterios lo comprueban. `formassociated` ya no despierta al cargar.
- El dedo tiene 44 × 44 píxeles aunque se dibuje menos: `::after` transparente. Con menos de 12 píxeles
  entre dos pequeños, las zonas se pisan.
- Solo se animan `transform` y `opacity`, y sobre una caja HTML, no dentro del `<svg>`.
- `loading` no es `disabled`: conserva el foco.
- Nada dibujado dos veces. El aspecto de lo que se pulsa está en `packages/ui/src/styles/press.css`, que se
  adopta por nombre: `press`.
- **Componer no cuesta JavaScript:** una página baja el código de un componente solo si algo en ella puede
  cambiarlo. Lo decide el compilador mirando la página entera (`packages/compiler/src/emit/page-level.ts`).
- **Las hojas de `packages/ui/src/styles` pesan cero, como la guía:** todo lo que se selecciona va dentro de
  `:where()`, `:host` incluido. Fuera solo quedan un estado (`:hover`) o un pseudoelemento. Lo comprueba
  `library.test.ts` en cada hoja que haya. Entre dos reglas gana la última, así que el orden importa.
- La cobertura no baja en ningún paquete, y el código nuevo nace al 100 %.
- En la máquina de Pedro no se corren suites ni Playwright. En local, el fichero que se toca; el resto, en
  GitHub con el push.
- Un hallazgo de fudic se arregla en la misma sesión.
- **Ninguna etiqueta vacía.** Un campo pinta su `<label>` solo si le dan `.label`: vacío, impide que la de fuera le llegue en Firefox y Safari.
- **Antes de enseñárselo a Pedro, se usa en Chrome, Edge y Firefox, en los dos idiomas y con el envío incluido.** Los criterios solo
  corren en Chrome y no ven un 404 de la web ni una etiqueta que en Firefox no hace nada.

### Lo que ya hay para reutilizar

Comprobaciones propias de la librería, en `packages/ui/fudic/terms/`:

| Término | Dice que |
|---|---|
| `then animates <el> "transform"` | solo se mueve eso |
| `then needs-no-code <el>` | no descarga JavaScript |
| `then press-area <el> 44` | responde en un cuadrado de ese tamaño |
| `then circle <el>` | es un círculo completo |
| `when in-a-form <el>` | está en un formulario de dos campos, y un `<output>` cuenta qué le pasa |

### Cabos sueltos, sin arreglar

- **Publicar gasta el límite diario de Cloudflare KV.** `fudic deploy` guarda en KV una copia de los ficheros con hash, para las
  páginas que ya estaban abiertas (`packages/cloudflare/src/connector/kept-files.ts`). Hace una escritura por fichero, y el plan
  gratuito da 1.000 al día. El 2026-12-29 siete publicaciones guardaron 1.359 ficheros, y Cloudflare bloqueó las escrituras
  hasta las 00:00 UTC. Al tocar una pieza común cambian de nombre casi todos, unos 300: caben tres publicaciones así al día.
  - Pasado el límite se publica igual, pero sin esa copia. No se cobra nada.
  - Le pasará a cualquiera que use `fudic deploy` con el plan gratuito.
  - Propuesta, sin aprobar: guardar los ficheros de cada versión en un solo paquete, con unas pocas escrituras por publicación.
    Antes de darlo por bueno se miden las escrituras reales en Cloudflare.
  - Tampoco se ha comprobado en vivo que la copia evite los 404 durante una publicación.
- `fudic approve <tag>` y `fudic g showcase` no encuentran un componente que está en una carpeta de
  categoría. `approve` funciona con la ruta del `.fud`.
- La ficha de un componente solo lista los tokens de su propio `<style>`. Los botones los usan desde la hoja
  común, así que su página ya no los enseña.
- WAVE marca como sospechoso un enlace cuyo texto es solo «Button» o «Link». Por eso el menú en inglés dice
  «Buttons». Pasará igual con otros.

### Trampas del entorno

- Tras tocar `exports` en `packages/ui/package.json` o su `fudic.json`, hay que **reiniciar** `fudic dev`
  (`node ../packages/cli/dist/bin.js dev`, desde `web`). Si no, las páginas dan error 500.
- `fudic dev` usa el `dist` de los paquetes: si se toca `vite`, `core` o el compilador, se construye antes.
- `web/apps/components/src/snippets/contracts.fud` lo escribe `contracts.mjs`. Hay que lanzarlo tras cambiar
  un ejemplo o una prop, y después `fudic translate` en `components` y en `site`.
- `fudic test` en `web/libs/ui` crea ficheros `.fudlog` que no van al repositorio: se borran.
- Un `git push` dijo «Everything up-to-date» sin haber subido nada. Conviene comprobarlo con
  `git ls-remote origin <rama>`.
- La cifra de JavaScript crítico (2,44 KiB en la portada, el README y `web/discovery/llms.ts`) es la suma de
  los `modulepreload` de prioridad normal, con brotli de calidad 4, que es la de Cloudflare.

## Parte 2 — El mapa de la suite

La primera lista eran «unos 45». Pedro vio al cierre que faltaban bastantes, entre ellos el *scroll spy* y el
panel inferior. Con el repaso son **91**. La lista sigue abierta: algunos se juntarán en uno, y otros no
merecerán la pena.

Varios pueden ser **el mismo componente con otra forma**, y eso se decide antes de escribirlos: el diálogo,
el panel lateral, el inferior y la confirmación son un `<dialog>`; fecha y rango comparten calendario; y
selección múltiple y paleta de comandos comparten combobox.

Lo de cada fila es un **punto de partida, no un acuerdo**: ni los nombres ni las props están hablados. La
columna «Base» es el elemento o el patrón estándar del que partir; donde dice JS, no parece haber forma de
hacerlo solo con HTML y CSS. Antes de usar una pieza de la plataforma hay que mirar su soporte:
`packages/ui` declara `"baseline": "widely"`.

### Acciones

| Componente | Base | Estado o nota |
|---|---|---|
| `fud-button` | `<button>` | cerrado |
| `fud-submit` | `<button type="submit">`, JS | cerrado |
| `fud-reset` | `form.reset()`, JS | cerrado |
| `fud-link-button` | `<a>` | cerrado |
| Grupo de botones | `role="group"` con nombre | reutiliza `press` |
| Menú | `popover` y patrón *menu button*, JS | flechas, Inicio, Fin y buscar por letra |
| Barra de herramientas | patrón *toolbar*, JS | una sola parada de tabulador |
| Botón conmutable | `<button aria-pressed>` | encendido o apagado: negrita, silencio |
| Control segmentado | grupo de radios | elegir una de pocas: día, semana, mes |
| Botón partido | `<button>` y menú, JS | la acción principal y sus variantes |
| Copiar | `<button>`, JS | hay uno en `ui-code`, de la web |
| Volver arriba | `<a href="#">` | aparece al bajar |

### Formularios

| Componente | Base | Estado o nota |
|---|---|---|
| `fud-text-field` | `<input>` | hecho |
| `fud-switch` | `<input type="checkbox" role="switch">` | cerrado |
| `fud-textarea` | `<textarea>` | cerrado. Crece con el texto sin código (`field-sizing`) |
| `fud-number` | `<input type="number">` y dos botones | cerrado. Los botones siguen solos si se dejan pulsados. Vacío es `null`, no 0. Con `.variant="stepper"` es − 2 +, con el valor en medio y sin escribirlo (Pedro, 2026-12-30). Cerrado |
| `fud-select` | `<select>` | cerrado. El nativo, con grupos y con su `placeholder` |
| Combobox | patrón *combobox*, JS | el más difícil: filtrar, teclado y resultados del servidor |
| `fud-checkbox` | `<input type="checkbox">` | cerrado. Con sus tres estados: a medias (`data-indeterminate`) es la única que se levanta al cargar. Dibujada, no con `accent-color`: así tiene el borde del error y los 44 px |
| Radio | `<fieldset>` y `<input type="radio">` | el grupo es el componente |
| `fud-cards` | `<fieldset>` con radios o casillas | **uno solo** para una o varias opciones: con `.multiple` su campo es una lista (Pedro, 2026-12-30). Cerrado |
| `fud-slider` | uno o dos `<input type="range">` | cerrado. **Uno solo** con uno o dos extremos (Pedro, 2026-12-30): con dos, su campo es una lista. Dibujado sin código, y las asas las mueve el navegador hasta que llega el suyo |
| `fud-date` | `<input type="date">` | cerrado. Día, hora, los dos o mes, con el selector del navegador. El mes no tiene selector en Firefox ni en Safari: ahí se escribe. Llegará con el calendario propio |
| Hora | `fud-date` con `.type="time"` | en `fud-date` |
| `fud-color` | `<input type="color">` y su código escrito | cerrado. Puede estar vacío. Donde no hay paleta, se escribe el código |
| Ficheros | `<input type="file">` | arrastrar, lista y progreso; fudic ya tiene subidas |
| Valoración | grupo de radios | estrellas que se leen como «3 de 5» |
| Grupo de campos | `<fieldset>` y `<legend>` | título, ayuda y error de varios campos |
| Contraseña | `<input type="password">`, JS | no se hace: ya la cubre `fud-text-field`, con el botón en `slot="end"` (Pedro, 2026-12-30) |
| `fud-search` | `<input type="search">` | cerrado. Con `.action` es el buscador de un sitio, y funciona sin JavaScript |
| `fud-code` | `<fieldset data-cells>` | cerrado. Una casilla por carácter y un solo valor |
| Selección múltiple | combobox con etiquetas, JS | sobre el combobox |
| Rango de fechas | dos fechas o calendario, JS | depende de lo que se decida en Fecha |
| Campo con añadidos | `<input>` con texto o botón a los lados | «€», «https://»: puede ser el campo de texto con slots |

| `fud-error` | texto en la etiqueta y un `<slot>` | el mensaje de un campo, dentro del campo. Como `app-error` de `examples/basic` |
| `fud-summary` | lista de enlaces | cerrado |

#### Inventario de lo que falta (2026-12-29, mirado en el código)

Hechos: texto, área de texto, casilla, interruptor, error, resumen, enviar y vaciar.

| Orden | Componente | Qué hay ya | Qué falta decidir o hacer |
|---|---|---|---|
| 1 | Grupo de campos | `<fieldset>` y `<legend>` | lo necesitan radio, tarjetas y varias casillas. Un `disabled` suyo no llega solo a los campos de dentro |
| 2 | Radio | `bindRadio` | la base (`native-field.ts`) solo conoce un campo por componente, y aquí son varios |
| 3 | Select | `bindSelect`, y el marco de `field.css` | un `<option>` no pasa por un `<slot>`: las opciones van en una prop |
| 4 | Número | `bindNumber`, reglas `min` y `max` | − y + con mínimo, máximo y paso |
| 5 | Fecha y hora | `bindText` sirve | componente aparte (Pedro, 2026-12-29): el campo de texto está en `locked` y no se reabre. Uno solo con `type`, `min` y `max`, sobre `field.css` y el selector del navegador |
| 6 | Ficheros | `bindFile`, reglas `accept` y `max-size`, subidas | lista, quitar y arrastrar |
| 7 | Slider | `bindNumber` | de uno y de dos extremos, con su valor a la vista |
| 8 | Tarjetas para elegir | radio y casilla | uno solo para una o varias opciones |
| 9 | Combobox | nada | teclado, filtro y resultados del servidor. Con JavaScript propio |
| 10 | Selección múltiple | `bindSelectMultiple` | sobre el combobox, con etiquetas que se quitan |
| 11 | Calendario y rango de fechas | nada | propio, con teclado. Con JavaScript propio |
| — | Contraseña | la demo de `fud-text-field` | nada: la cubre el campo de texto (Pedro, 2026-12-30) |
| 13 | Búsqueda | `<search>` y `type="search"` | botón de borrar |
| 14 | Código de un solo uso | `autocomplete="one-time-code"` | un solo campo que se ve como casillas |
| 15 | Color | `bindText` sirve | la muestra y su valor escrito |
| 16 | Valoración | radio | se lee «3 de 5» |

**Se hacen todos** (Pedro, 2026-12-29). Fudic sale con una suite completa y muy buena: ninguno espera a «un caso real», ni se quita porque
otro haga algo parecido. El campo con añadidos ya está: son los huecos `start` y `end` de `fud-text-field`.

**Búsqueda y código de un solo uso, acordados** (Pedro, 2026-12-30). `fud-search` está hecho y cerrado, con una
corrección de Pedro: el spinner no va dentro, lo pone la página en `slot="start"`. `fud-code`, hecho y cerrado: Pedro corrigió su
ejemplo, no el componente.

- **Eventos, no funciones por prop.** Salen en la etiqueta del componente, como el `close` de `fud-dialog`, y el valor llega limpio con `$value`:
  `@search=@find($value)`, `@complete=@check($value)`.
- **`fud-search`, de dos formas, que distingue `.action`.** Sin ella es un campo como los demás (`ctrl`, `required`, `error`) dentro del
  formulario de la página, que pone su `<search>` alrededor. Con ella es una zona de búsqueda con su `<form>`, que va por `GET` y funciona sin
  JavaScript. Lleva lupa y una cruz para borrar, y `placeholder`. `search` sale con Intro y al borrar, y con `.wait` también cuando el
  usuario para de escribir.
- **`fud-code`, una casilla por carácter**, y un solo valor para el formulario. Pegar reparte el código entero, aunque traiga espacios o
  guiones; copiar lo copia entero; el SMS del móvil lo rellena. Props propias: `length` y `letters`. Hay que probar que no se pierda lo que se
  escribe o se pega antes de que llegue su código.
- **El verbo `QUERY` no se hace ahora:** no es prioritario. `fud-search` no depende de él, porque el verbo lo decide el `.fudapi`.

Todo control con valor es `formassociated`, y por eso lleva JavaScript sí o sí. Pedro lo da por bueno.

**Con o sin `@fudic/forms`** (requisito de Pedro, 2026-12-29; vale para todo el bloque):

- `control` es **opcional**. Quien no usa los formularios de fudic usa igual sus controles.
- Sin `control`, el componente se comporta como un `<input>`: `name`, `required`, `disabled`, `FormData`,
  `reset` y `change`. **Hecho** en la base (`FudicControlElement`, `packages/forms/src/native-field.ts`): lo
  hereda cualquier control, también los de un usuario.
- **La etiqueta va dentro por defecto y fuera si hace falta** (acordado). `.label` es opcional: con ella la
  pinta el campo; sin ella, el autor escribe su `<label for>` y `shadowrootreferencetarget` la lleva al campo.
- **El error se queda dentro del campo, en un `fud-error`.** El `error=` y el `id` van en su etiqueta, que está
  en el mismo árbol que el `<input>`: así `aria-describedby` llega. Propuesto: sale en el mismo sitio venga de
  la página (`.error`), de `@fudic/forms` o del navegador.
- **`fud-summary`**: se llena con `$issues()` de un formulario de fudic; sin él, la página le pasa la lista.
- **Color:** casilla, radio y `range`, nativos con `accent-color: var(--guide-accent)`; el interruptor, dibujado
  con ese token. Un error nunca se dice solo con color.

### Capas

| Componente | Base | Estado o nota |
|---|---|---|
| `fud-dialog` | `<dialog>` | cerrado |
| Panel lateral | `<dialog>` | es `fud-dialog` con `edge` |
| Panel inferior (*bottom sheet*) | `<dialog>`, JS para arrastrar | es `fud-dialog` con `edge` y `placement="bottom"` |
| Popover | atributo `popover` | |
| Tooltip | `popover` y `aria-describedby` | también con foco, y se cierra con Escape |
| Confirmación | `<dialog>` | el diálogo con sus dos respuestas ya puestas |
| Menú contextual | el menú, con `contextmenu`, JS | siempre con otra forma de llegar a lo mismo |
| Tarjeta al pasar (*hover card*) | `popover`, JS | también con foco |
| Paleta de comandos | `<dialog>` y combobox, JS | sobre el combobox |
| Visor de imágenes | `<dialog>` | ampliar, anterior y siguiente |
| Visita guiada | `popover`, JS | paso a paso sobre la página |

### Navegación

| Componente | Base | Estado o nota |
|---|---|---|
| Pestañas | patrón *tabs*, JS | |
| Migas | `<nav>` y `<ol>` | sin JavaScript |
| Paginación | `<nav>` y enlaces | sin JavaScript; reutiliza `press` |
| Pasos | `<ol>` y `aria-current="step"` | sin JavaScript |
| Menú lateral | `<nav>` y `<details>` | el de la web es un buen ejemplo. También plegado, solo con iconos, que conservan su nombre |
| Elemento de navegación | `<a>` y `aria-current` | icono, texto y badge; lo usan el menú lateral, el panel y la barra inferior |
| Barra con zonas | `<div>` o `<header>` | principio, centro y final: título, acciones, avatar. No es la barra de herramientas, que tiene su propio teclado |
| Árbol | patrón *tree view*, JS | |
| Índice de la página (*scroll spy*) | `<nav>` y `IntersectionObserver`, JS | en columna o en fila: ver debajo |
| Saltar al contenido | `<a>` | lo primero de cada página; hay uno en la web |
| Cabecera con menú móvil | `<header>` y `popover` | hay una en la web, sin JavaScript |
| Barra inferior del móvil | `<nav>` | de tres a cinco destinos |
| Selector de idioma | enlaces con `hreflang` | hay uno en `ui-lang`, de la web |
| Selector de tema | `<button aria-pressed>`, JS | hay uno en `ui-theme`, de la web |

**El *scroll spy*, en sus dos formas.** En columna, al lado del texto, como `ui-toc`, de la web. Y **en fila,
fijo arriba**, que es el que pidió Pedro: está vivo en <https://fudie-boceto.pages.dev/>, sección
«Scrollspy». Lo que hay que conservar de él:

- La fila se desplaza sola hasta que la sección activa se ve, sin mover la página.
- La sección activa se marca con un borde y con el peso de la letra, no solo con el color.
- Mientras la página viaja a la sección pulsada no se va marcando cada una por el camino: espera a `scrollend`.
- La sección queda debajo de la fila y no tapada.

Y lo que **no** hay que copiar, porque aquí lo hace el navegador o estropea la accesibilidad:

- Quita el foco al enlace cada vez que cambia la sección, y quien va con teclado pierde su sitio.
- Intercepta el clic y Enter para desplazar a mano. Un `<a href="#id">` con `scroll-margin-top` y
  `scroll-behavior` lo hace solo, sin JavaScript, y deja la dirección bien puesta.

### Datos

| Componente | Base | Estado o nota |
|---|---|---|
| Tabla | `<table>` | orden, selección y desplazamiento a 320 píxeles |
| Lista | `<ul>` | cada elemento con avatar, texto y acciones |
| Tarjeta | `<article>` | un solo enlace, aunque se pulse entera |
| Badge | texto | el color nunca es lo único que informa |
| Avatar | `<img>` | iniciales si falla la imagen |
| Etiqueta | texto y botón de quitar | |
| Estadística | `<dl>` | valor, tendencia e icono |
| Lista de descripción | `<dl>` | nombre y valor |
| Línea de tiempo | `<ol>` y `<time>` | |
| Calendario | patrón *grid*, JS | la base de fecha y de rango |
| Código | `<pre>` y copiar | hay uno en `ui-code`, de la web |
| Tecla | `<kbd>` | |
| Lista larga | `content-visibility` o virtual, JS | probar antes si basta el CSS |

### Avisos

| Componente | Base | Estado o nota |
|---|---|---|
| `fud-spinner` | `role="progressbar"` | cerrado |
| Alerta | `role="alert"` o `role="status"` | según la urgencia |
| Toast | `popover` y región viva, JS | con tiempo para leerlo, y sin robar el foco |
| Progreso | `<progress>` | |
| Skeleton | CSS | respeta quien pide menos movimiento |
| Estado vacío | texto, icono y acción | |
| Banda de aviso | `role="status"` | arriba de la página, y se puede cerrar |
| Medidor | `<meter>` | espacio usado, fuerza de una contraseña |

### Estructura

| Componente | Base | Estado o nota |
|---|---|---|
| Acordeón | `<details name>` | sin JavaScript |
| Separador | `<hr>` | |
| Paneles redimensionables | patrón *window splitter*, JS | también con teclado |
| Carrusel | `scroll-snap`, JS | no se mueve solo |
| Scroll | `overflow` | alcanzable con teclado |
| Desplegable | `<details>` | uno solo; varios son el acordeón |
| Scroll infinito | `IntersectionObserver`, JS | con botón «ver más» y el pie alcanzable |

### Imágenes

| Componente | Base | Estado o nota |
|---|---|---|
| `fud-icon` | `<svg>` | cerrado |
| Imagen | `<img>` y `<picture>` | con todas sus variantes: ver debajo |
| Figura | `<figure>` y `<figcaption>` | la imagen, un código o una tabla, con su pie |
| Galería | lista y visor | sobre el visor de imágenes |

**La imagen, por dentro.** Pedro la pide con todas sus variantes. Lo que tiene que cubrir, sin JavaScript:

- **Varios tamaños:** `srcset` y `sizes`, y el navegador baja solo el que le hace falta.
- **Carga:** `loading="lazy"` para lo que está más abajo. La imagen principal de la página, al revés: sin
  `lazy` y con `fetchpriority="high"`, o empeora el LCP de Lighthouse.
- **Sin saltos:** `width` y `height`, o la proporción, siempre puestos.
- **Formatos y encuadres:** `<picture>` para AVIF y WebP, y para otro recorte en el móvil o en oscuro.
- **Forma:** proporción, encuadre (`object-fit`), esquinas y círculo.
- **Mientras llega y si falla:** un color o una miniatura de fondo, y algo legible si no carga.
- **Accesibilidad:** `alt` obligatorio, y vacío si es un adorno. En una figura, el pie no sustituye al `alt`.

**Fudic no hace nada con las imágenes**, y Pedro lo recordó al cierre. No las redimensiona, no las comprime
ni cambia su formato. Lo único que hace es publicar con su hash la de un `src`. Por eso:

- **El componente trabaja con las imágenes que le den:** quien lo usa trae sus tamaños y sus formatos ya
  preparados, y el componente escribe bien el `srcset`, el `sizes` y lo demás.
- **Antes hay que resolver el `srcset` en el build:** los ficheros locales que nombra no se publican.
  `packages/compiler/src/emit/assets.ts` lo deja dicho como pendiente.
- **Fudic no va a generar tamaños ni formatos.** Decidido por Pedro el 2026-12-28. No le parece mala idea,
  pero un profesional prepara sus imágenes y no lo delega en una herramienta ni en un servicio como
  Cloudflare Images. Y hacerlo en el build solo vale para una web pequeña: 2000 fotos en 4 tamaños y 2
  formatos son 16 000 ficheros, y las que suben los usuarios ni siquiera existen al construir. No se vuelve a
  proponer.

### Lo que sale de la librería de Angular

Pedro pidió compararlo con la suite que hicieron antes en Angular:
[demo](https://fudie-boceto.pages.dev/) y
[código](https://github.com/Fudie-Framework/fudie-angular/tree/main/projects/fudie.components). La carpeta
`src/webcomponents` es una versión anterior; la buena es `projects/fudie.components`, con una guía por
componente. Sirve para ver **qué** hace falta y qué falló, no para traer código.

- **Faltaban en el mapa**, y ya están: tarjetas para elegir, elemento de navegación y barra con zonas.
- **Fuera, por ser específicos:** el logo y la tarjeta de producto con precio. La tarjeta general, con sus
  slots, cubre la segunda.
- **No hacen falta como componentes:** la trampa de foco, `inert` y el foco automático los da `<dialog>`; el
  botón de cerrar es un `fud-button` con icono y `label`; el error de un campo va dentro del campo, en un `fud-error`.

Tres fallos que allí ya se pagaron, en `docs/` de ese repositorio:

- **Animar `background-color`, `border-color` o `box-shadow` da el aviso de Lighthouse** y empeora el INP. Lo
  arreglaron con un `::before` que solo anima `opacity`.
- **El foco no se anima:** aparece al instante.
- **El hueco del error y de la ayuda se reserva**, para que el formulario no salte cuando salen.

### Orden propuesto

1. Los tres borradores: campo de texto, interruptor y diálogo. De ahí salen la etiqueta, la ayuda y el error
   de todos los formularios, y la posición de todas las capas.
2. Lo que casi no necesita código y completa una app: checkbox, radio, área, select, alerta, badge, tarjeta,
   acordeón, migas y paginación.
3. Lo que la web ya tiene hecho y solo hay que llevar a la librería: índice de la página, saltar al contenido,
   cabecera con menú móvil, idioma, tema, código y copiar.
4. Panel lateral y panel inferior, sobre el diálogo. Popover, tooltip y menú, que comparten la colocación.
5. Pestañas, toast, tabla y número.
6. Combobox, calendario, fecha y hora: los difíciles, cuando lo anterior esté probado.
7. El resto.

El orden es una propuesta. Lo decide Pedro.
