# SDD-96 — Los iconos de la guía: un fichero por icono, y en cada página solo los que usa

> **Estado:** `Listo` (2026-12-28, aprobada por Pedro) — [tareas](./SDD-96-Task.md).
> **Paquetes:** `@fudic/guide` · `@fudic/resolve` · `@fudic/compiler` · `@fudic/vite` ·
> `@fudic/typecheck` · `@fudic/cli` · `@fudic/language-server` · `@fudic/diagnostics` · documentación
> **Depende de:** 49 (el CSS de la página, podado), 79 (la guía), 89 (las piezas que se extraen y
> `fudic:css`) — todas en `Hecho`.
> **Rango de diagnósticos:** `FUD1640`–`FUD1649` (nuevo; usa `FUD1640`–`FUD1644`).
> **Decisiones de gramática:** ninguna.
> **Origen:** conversación con Pedro del 2026-12-28, al preparar `fud-icon` y `fud-button`.
>
> **Qué añade en una frase.** Un icono es un fichero `.svg` en la carpeta `icons/` de la guía; se usa
> por su nombre, el CSS de cada página lleva solo los que esa página usa, y `/_guide`, la CLI y el
> editor dicen cuáles hay.

## 1. Contexto y objetivo

Hoy la guía tiene un solo SVG, `icons/arrow.svg`, que pinta `select.css`. No hay forma de saber qué
iconos tiene un proyecto ni de compartir uno: cada componente pega su SVG, y se repite en el HTML
cada vez que sale.

Lo que decidió la conversación:

- Los iconos viven en la guía. Registrar uno es dejar su fichero en la carpeta.
- Se extraen como cualquier pieza, y el usuario pone los que quiera. El suyo gana al de la guía.
- `@fudic/guide` trae **solo** los que necesita `@fudic/ui`. No es una colección, y no se descarga
  ninguna de fuera.
- Una página lleva los que usa y ninguno más, y pueden ir en línea, como el CSS.
- Pegar un SVG dentro de `fud-icon` también funciona.

**Por qué en el CSS y no en un sprite.** Probado en Chrome: un `<use href="#check">` dentro de un
shadow root no encuentra un `<symbol>` que está en la página, y no pinta nada. Una propiedad
personalizada sí cruza al shadow root: es como llegan ya los tokens de la guía.

## 2. Dependencias

- **SDD-89.** `ChainGuide.fileFor(nombre)`: el fichero extraído, si lo hay, y si no el de la guía
  base. `fudic guide list` y `fudic guide eject`. `eject` ya copia los `icons/` que nombra el
  `url()` de una hoja, a la misma carpeta que usa este SDD.
- **SDD-49 y SDD-89 §3.6.** El CSS de la página, podado, que `fudic:css` escribe en una hoja o en un
  `<style>` con `?inline`.

## 3. Interfaz pública

### 3.1. Registrar un icono

```
packages/guide/icons/close.svg     los de la guía
src/guide/icons/close.svg          extraído o propio: sustituye al de la guía
src/guide/icons/logo.svg           propio: se añade
```

- El nombre del icono es el del fichero, sin `.svg`: minúsculas, números y guiones.
- La carpeta es `icons/` dentro de `guide.pieces`, o al lado de la hoja en un proyecto con una guía
  entera suya (`guide.sheet`).
- El SVG necesita `viewBox`. Sin él no se puede escalar: `FUD1641`. Un nombre no válido también es
  `FUD1641`.
- El color lo decide el dibujo (§3.5).

### 3.2. Usarlo

Cada icono registrado es una propiedad personalizada, `--guide-icon-<nombre>`, y cualquier CSS la
puede leer:

```css
.close { mask: var(--guide-icon-close) center / contain no-repeat; background: currentColor; }
```

Un componente que recibe un icono por prop la declara con el tipo global `Icon`, la unión de los
nombres registrados en el proyecto:

```fud
const { name } = props<{
  /** The icon to draw. */
  name?: Icon;
}>();
```

`fud-icon`, de `@fudic/ui`, es ese componente. Admite un nombre o un SVG pegado:

```html
<fud-icon .name="trash"></fud-icon>
<fud-icon><svg viewBox="0 0 24 24">…</svg></fud-icon>
```

El pegado es HTML normal: no pasa por el registro, conserva sus colores y va en la página donde se
escribe. Sus demás props y sus criterios se acuerdan aparte, antes de escribirlo.

### 3.3. Saber cuáles hay

- **`/_guide`** tiene una sección «Icons»: el dibujo de cada uno, su nombre y el fichero del que sale.
- **`fudic guide list`** los lista como `icons/<nombre>`.
- **`fudic guide eject icons/<nombre>`** copia uno; `--all` copia también los iconos.
- **El editor** los ofrece en una prop de tipo `Icon`, y un nombre que no existe es un error de
  tipos. Los ofrece también dentro de `var(--guide-icon-`.

### 3.4. En la página o en un sprite que se descarga

Lo elige la página, con una línea en su `<head>`, o su layout para todas las suyas:

| En el `<head>` | Dónde van los iconos que se pintan por su nombre |
|---|---|
| nada, o `… href="fudic:icons?inline"` | en el CSS de la página (§4.2), cada dibujo una vez |
| `<link rel="preload" as="image" type="image/svg+xml" href="fudic:icons">` | en un sprite `.svg` aparte, que el navegador descarga y guarda en caché |

- Si está en la página y en el layout, **manda la página**.
- Es HTML estándar, sin nada inventado: es la precarga del fichero. El sprite lleva un `<symbol>` por
  icono, y `fud-icon` lo pinta con `<svg><use href="/….svg#close"/></svg>`.
- El sprite es **por página** y lleva solo los iconos que esa página usa. Dos páginas con los mismos
  iconos comparten fichero.
- Quien usa un componente escribe lo mismo en los dos casos: `<fud-icon .name="close">`.
- Un icono que lee un CSS, como el de un `::before`, sigue en el CSS: ahí no hay `<use>`.
- Dos veces en el mismo `<head>`, o en un componente o un `<body>`, es `FUD1643`.

### 3.5. El color

Lo decide el dibujo, parte a parte: lo que lleva `currentColor`, o ningún color, toma el del texto;
lo que lleva un color propio lo conserva. Un icono que mezcla las dos cosas solo se puede pintar desde
el sprite: en una página que no lo pide es `FUD1644`.

## 4. Diseño

### 4.1. Qué iconos usa una página

Se miran la ruta, su layout y todos los componentes de su grafo, también los que están dentro de un
`@if` que ahora no se pinta. Un icono se usa si:

1. un CSS de ese grafo lee `var(--guide-icon-<nombre>)`; o
2. una prop de tipo `Icon` recibe su nombre.

En el segundo caso, el valor puede ser:

| Escrito | Qué cuenta |
|---|---|
| `.name="trash"` | `trash` |
| `.name=@(open() ? "up" : "down")` | los dos |
| el valor por defecto de la prop | ese |
| `.name=@icon`, con `icon` otra prop de tipo `Icon` | lo que le pase quien usa ese componente |
| `.name=@(ICONS[estado] ?? "help")`, con `const ICONS: Record<string, Icon> = { ok: "check", ko: "error" }` | todos los del objeto, y `help` |

Cualquier otra cosa es `FUD1640`: Fudic no puede saber qué icono hace falta, y la página saldría sin
él. La última fila es la salida cuando el icono depende de un dato, y no necesita sintaxis nueva.

### 4.2. Qué escribe

Una regla `:root` con los usados, en orden alfabético, dentro del CSS de la página:

```css
:root { --guide-icon-close: url("data:image/svg+xml,…"); }
```

- Va donde va el CSS de la página: en el HTML con `fudic:css?inline`, en su hoja con `fudic:css`.
  Un layout sin marcador la recibe con la guía.
- Cada dibujo va una vez, se use las veces que se use. Se escribe sin comentarios ni metadatos.
- Una página sin iconos no gana ni un byte.
- `fudic dev` escribe los mismos que el build. Añadir, cambiar o borrar un fichero de `icons/`
  recarga la página.
- El navegador trata la máscara como una imagen: la CSP necesita `img-src data:`. Las cabeceras que
  escribe `fudic new` ya la llevan; el build la añade a `.fudic/csp-needs.json` si la página usa
  algún icono.

### 4.3. Diagnósticos

| Código | Severidad | Cuándo |
|---|---|---|
| `FUD1640` | error | El valor de una prop `Icon` no se puede leer (§4.1). El mensaje enseña el objeto de nombres. |
| `FUD1641` | error | Un fichero de `icons/` sin `viewBox`, que no es un SVG, o con un nombre no válido. |
| `FUD1642` | error | Un CSS lee `var(--guide-icon-x)` y no hay ningún icono `x`. |
| `FUD1643` | error | `fudic:icons` está fuera del `<head>` de una página o de un layout, o dos veces en el mismo (§3.4). |
| `FUD1644` | error | Una página sin sprite usa un icono que mezcla `currentColor` con colores propios (§3.5). |

## 5. Los iconos que trae `@fudic/guide`

Los que use `@fudic/ui`, y cada uno entra con el componente que lo necesita. Los primeros son
`arrow`, que ya está, y `close`, para el diálogo. Los dibuja fudic, en un lienzo de 24 × 24.

## 6. Criterios de aceptación

1. Con 200 iconos registrados y una página que usa 3, su CSS lleva esos 3 y ninguno más. Otra página
   de la misma app sin iconos no lleva ninguno.
2. Cada fila de la tabla de §4.1 mete en la página los iconos que dice, y un valor que no está en
   ella es `FUD1640` con su sitio.
3. Un icono dentro de un `@if` cerrado está en la página, y se ve al abrirlo sin pedir nada a la red.
4. Con `fudic:css?inline` los iconos van en el HTML; con `fudic:css`, en la hoja.
5. `src/guide/icons/close.svg` sustituye al de la guía en todas las páginas, y `logo.svg` se añade.
6. `fudic guide eject icons/close` copia ese fichero y ninguno más. `fudic guide list` lo enseña
   después con su nuevo origen.
7. `/_guide` pinta todos los iconos del proyecto, con su nombre y su origen.
8. En el editor, `.name=""` ofrece los nombres registrados y uno inventado sale en rojo. Al añadir un
   fichero, su nombre aparece sin reiniciar.
9. En Chrome, Edge, Firefox y Safari (WebKit), un icono usado dentro de un componente se ve con el
   color del texto, en claro, en oscuro y con alto contraste.
10. Una página con iconos no da ninguna violación de su CSP.
11. Un SVG pegado dentro de un componente se ve con sus propios colores, y no entra en el registro.
12. El código nuevo, al 100 % en las cuatro métricas.
13. Con `fudic:icons`, una página que usa 3 iconos de 200 pide un solo sprite, con esos 3 y ninguno
    más. Su HTML no lleva ningún dibujo, y su CSS solo los que lee él mismo. Otra página con los mismos 3 pide el mismo fichero.
14. Un icono del sprite se ve dentro de un componente en los cuatro motores del criterio 9, con el
    color del texto.

## 7. Fuera de alcance

- `fud-icon`, `fud-spinner` y `fud-button`: cada uno con sus props habladas y su `.fudspec`.
- Descargar o empaquetar una colección de iconos.

## 8. Decisiones de la redacción

Lo que decidió la redacción y Pedro aprobó el 2026-12-28:

1. El tipo se llama `Icon` y es global, como `props`.
2. Un nombre que Fudic no puede leer es un error, no un aviso.
3. La propiedad se llama `--guide-icon-<nombre>`, con el prefijo de los demás tokens de la guía.

### 8.1. Lo que cambió al implementar

1. **El objeto de iconos se escribe `Record<string, Icon>`, no `as const`.** `as const` y un objeto sin
   tipo no portan a los demás lenguajes (`FUD1144`, `FUD1153`), así que la salida que daba §4.1 la
   rechazaba el propio comprobador. La nueva la acepta la vista, y TypeScript comprueba los nombres.
   Con las opciones estrictas de `fudic new`, una clave puede no estar: por eso se lee también `??`,
   con el icono para cualquier otro valor.
2. **`undefined` y `null` en una rama de `? :`** cuentan como «ningún icono», no como `FUD1640`.
3. **Un spread sobre un componente con una prop `Icon`** es `FUD1640` si no se sabe qué lleva y no hay
   un `.prop` escrito después. El resto de las props (`...rest`) y un objeto constante sí se leen.
4. **`Icon` no está en `fudic-globals.d.ts`**: lo ponen el editor y el comprobador, porque cambia con
   la carpeta. En el editor, con varios proyectos abiertos, es la suma de los iconos de todos.
5. **Con alto contraste** el navegador cambia el fondo del elemento: quien dibuja un icono con
   `background: currentColor` añade `@media (forced-colors: active) { … background: CanvasText }`.
6. **El sprite descargado (§3.4) y los colores (§3.5)** no estaban. La primera redacción solo dejaba los
   iconos dentro de la página y de un color. Los echó en falta Pedro el 2026-12-28, y aprobó: el
   `<use>` con su precarga estándar, elegirlo en la página o en el layout con prioridad para la página,
   y que inline el dibujo vaya una sola vez aunque el icono salga en cien filas.
7. **Cómo se pinta inline.** El CSS de la página dice, por cada icono pintado por su nombre, con qué
   fondo y con qué máscara: `--guide-icon-x--paint` y `--guide-icon-x--mask`. El de un color es una
   máscara sobre el color del texto; el de varios, una imagen de fondo. Con sprite no se declaran, y
   `fud-icon` escribe lo mismo en los dos casos.
8. **La dirección del sprite** es de cada página y un componente se compila una vez para todas. La
   página se la da a quien escribe la respuesta, y en el navegador se lee de la precarga del `<head>`.
9. **Las páginas que monta un test, el banco o el escaparate** reciben el icono como dato. Las del test
   y las del banco llevan todos los iconos; el escaparate escribe el nombre.
10. **En Safari la precarga no se aprovecha**: el sprite se pide dos veces en la primera visita. En
    Chrome, Edge y Firefox, una.
