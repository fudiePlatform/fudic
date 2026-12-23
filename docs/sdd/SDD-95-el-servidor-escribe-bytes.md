# SDD-95 — El servidor escribe bytes: plantilla con huecos, snippets como funciones y nada repetido en cada página

> **Estado:** `Hecho` (2026-12-23) — [tareas](./SDD-95-Task.md).
> **Paquetes:** `@fudic/ssr` · `@fudic/compiler` · `@fudic/vite` · la web de fudic · los ejemplos
> cuyos tests renderizan en servidor
> **Depende de:** SDD-14, SDD-15 y SDD-16 (el render de servidor y su serialización), SDD-18 (el
> polyfill de hojas adoptadas), SDD-29 (snippets), SDD-39 (la identidad de la ruta), SDD-45 (el
> renderer del service worker), SDD-49 y SDD-89 (las hojas recortadas por página), SDD-70
> (páginas en partes), SDD-74 (propiedades vivas), SDD-85 (crear clonando), SDD-86 (props
> reflejadas en el host), SDD-87 (página de error) — todas en `Hecho`.
> **Rango de diagnósticos:** ninguno. Nada de lo que cambia puede romper un proyecto (§8.1).
> **Decisiones de gramática:** ninguna.
> **Origen:** conversación con Pedro del 2026-12-19, mirando `docs-architecture.js` de la web
> (1,4 MB de código de servidor para 73 KB de HTML).
>
> **Qué cambia en una frase.** El código de servidor deja de construir un árbol nodo a nodo y
> pasa a escribir bytes: el HTML estático sale como trozos ya codificados y solo los huecos se
> calculan. Un snippet es una función que se llama, no un texto que se copia. Y lo que hoy se
> repite en cada módulo de página (el polyfill, las hojas, el código común) vive una sola vez.

## 1. Contexto y objetivo

### 1.1. Lo que hay hoy

El servidor pinta una página construyendo un árbol (`SsrDom`, la implementación de servidor de
`Dom<N>`) y serializándolo al final. El compilador emite una llamada por cada hecho del árbol:

```js
const $n4 = $dom.element("h2");
$dom.setAttr($n4, "id", "outputs");
const $n5 = $dom.text("One component, four outputs");
$dom.append($n4, $n5);
$dom.append($parent, $n4);
```

190 bytes de código para escribir 41 de HTML:

```html
<h2 id="outputs">One component, four outputs</h2>
```

Tres cosas más inflan cada módulo de página:

- **El snippet se copia.** SDD-29 §4.8 y §4.10 expanden cada `@render` pegando el cuerpo del
  snippet como texto antes del análisis semántico. `docs/architecture.fud` llama 4 veces a
  `architectureArt`, un snippet con un `@switch` de 7 escenas SVG, y su módulo lleva las 7
  escenas 4 veces: 28 copias, de las que se ejecutan 4.
- **Lo que es igual en todas las páginas se repite en cada una.** El polyfill de SDD-18
  (`STYLE_POLYFILL`, 1,3 KB), los estilos de proyecto (`PROJECT_STYLES`), la función de la
  ranura `runtime`, `$alternates`, `io(ctx)` y `render(ctx)`.
- **Las hojas recortadas se repiten aunque coincidan.** La ranura `css()` lleva la hoja del
  layout recortada para esa página (SDD-49 §4.6, SDD-89 §3.6), de 11 a 23 KB. En `site` hay
  más de diez variantes, pero 49 páginas comparten una y 44 otra: cada una la lleva entera.

El service worker pinta con estos mismos módulos: los descarga como chunks de ruta (`r/`) y los
enlaza con `@fudic/ssr` como builtin (SDD-45 §4.10). Todo lo que pesa el código de servidor lo
paga también el navegador que tiene worker.

Y el primer byte del cuerpo: el `<head>` sale en cuanto se escribe (`flushHead`, SDD-70 §3.9),
pero el cuerpo de una página sin `@await` no sale hasta que su árbol entero está construido;
después se serializa y sale en trozos de `STREAM_BUFFER`. En `docs/architecture` eso son 4 256
elementos, 15 437 atributos y 5 194 textos antes del primer byte del cuerpo. Medido en Node, en
caliente, mediana de 50 renders:

| Página | Primer byte | Primer byte del cuerpo | Página completa | Trozos |
|---|---|---|---|---|
| `docs/architecture` | 0,12 ms | 2,48 ms | 10,03 ms | 8 |
| `docs/cli/add` | 0,09 ms | 2,41 ms | 4,84 ms | 4 |
| `/` | 0,10 ms | 1,51 ms | 5,14 ms | 5 |

El primer byte (el `<head>`) ya sale enseguida. Lo que se adelanta es el del cuerpo y el final de
la página, que hoy son construir y recorrer el árbol.

### 1.2. Lo que decidió la conversación

- **Plantilla con huecos, como ya hace el cliente.** SDD-85 dejó de crear nodo a nodo en el
  navegador: clona el HTML que el compilador escribió y rellena los huecos. El servidor hace lo
  equivalente: escribe ese mismo HTML y calcula solo los huecos. `TemplateHtml`
  (`emit/template-html.ts`) ya serializa con las reglas del servidor.
- **Bytes, no texto concatenado.** Pedro: concatenar texto y entregarlo con `yield` no adelanta
  el primer byte. El mecanismo es otro: cada trozo estático se codifica a bytes una vez por
  isolate, el render copia bytes a un buffer y solo codifica los huecos, y los bytes salen en
  los puntos donde el render cede el control (§4.6).
- **Un snippet no se copia.** Pedro: «no podemos permitirnos que si un usuario opta por hacer
  snippet corra este riesgo». Se emite como función y cada `@render` es una llamada.
- **Lo repetido en cada módulo, a su sitio.** Pedro: «el polyfill duplicado en todos los js me
  parece una chapuza».
- **SSR y service worker, iguales.** Un solo módulo de render y un solo escritor; el worker no
  tiene rama propia.
- **Todo, de una vez.** Pedro: el framework está terminado y esto es optimizar; se afronta
  entero y se cierra. `SsrDom` se borra y no quedan dos caminos.

### 1.3. Lo medido

Medido sobre `main` (2026-12-19), en `web/apps/*/.fudic/edge`, solo los módulos de un idioma
(los `es-*` doblan las cifras). «HTML equivalente» es lo que ocuparían las llamadas de
construcción escritas como HTML: cada `element`, `setAttr` y `text` convertido a su texto.

| App | Módulos | Código hoy | Llamadas de construcción | Su HTML equivalente | Resto del módulo |
|---|---|---|---|---|---|
| `site` | 141 | 16 994 KB | 14 198 KB | 2 632 KB | 2 784 KB |
| `mcp` | 31 | 1 678 KB | 1 068 KB | 214 KB | 608 KB |
| `tutorials` | 81 | 5 955 KB | 4 033 KB | 912 KB | 1 915 KB |

Comprimido con gzip, `site` pesa hoy 3 043 KB: el código de construcción se repite mucho y se
comprime bien, así que el ahorro comprimido será menor que el ahorro en bruto. Por eso los
criterios (§5) miden las dos cosas.

`docs/architecture`, la página que lo destapó:

| | Bytes |
|---|---|
| Módulo de servidor (`docs-architecture.js`) | 1 396 373 |
| Su HTML renderizado | 73 068 |
| Llamadas de construcción en él | 34 600 líneas, de 34 685 |
| Escenas del snippet que se ejecutan | 4 de 28 |

Los métodos de `Dom` que llama el código de servidor emitido en las tres apps: `append`
(217 392), `text` (121 535), `element` (93 033), `setAttr` (89 068), `comment` (2 837),
`attachShadow` (1 489), `claim` (1 454), `setUrl` (1 042), `hydrationState` (252), `state` (15),
`host` (5) y `setLive` (2). El compilador puede emitir además `setAttrs`, `toggleClass`,
`setStyle`, `swapClass`, `removeAttr` y `setHtml`.

### 1.4. El objetivo

- El código de servidor de una página pesa lo que su HTML estático más sus huecos, no cuatro o
  cinco veces más.
- Un snippet llamado N veces lleva su markup una vez.
- Nada que sea igual en todas las páginas vive en cada una.
- El primer byte del cuerpo sale antes que hoy, en servidor y en service worker.
- El HTML que recibe el navegador es el de hoy, byte a byte, con una única excepción acotada
  (§4.5).

## 2. Dependencias

- **SDD-14 §3.2, SDD-16 §3.1 y §4.1–§4.2.** `serialize.ts`: elementos vacíos, texto crudo en
  `<script>` y `<style>`, el `<template shadowrootmode="open" shadowrootadoptedstylesheets="…">`
  primero dentro del host, comentarios neutralizados, el `selected` de la opción que tiene el
  valor de un `<select>`. `escapeText` y `escapeAttr` (`@fudic/dom`). `htmlToByteStream`,
  `FLUSH`, `flushHead`, `STREAM_BUFFER` (8 192).
- **SDD-15 §3.2–§3.5.** El render de una página: `page(data, io, $ioc, $props)` compuesto con su
  layout por las ranuras `head`, `css`, `runtime`, `sheet`, `guide`, `open`, `body`, `section` y
  `close`. Los bloques `fud-state`, `fud-tree`, `fud-bus`, `fud-eager`, `fud-around`, colgados al
  final del `<body>` y solo si la página reclamó alguna instancia (`writeHydrationBlocks`).
- **SDD-39 §4.2.** Una ruta reactiva reclama su `<body>` (`claim` + `stateOf`) y publica
  `fud-route` y `fud-data`. Sin `@await`, lo reclama al cerrar el cuerpo y recibe el último id.
  Con `@await`, lo reclama en `open` y recibe el 0. El runtime lee el id del atributo
  (`idOf`), `fud-state` es posicional por id y una celda se direcciona como `[id, slot]`.
- **SDD-70 §3.5–§3.6 y §4.2.** `PageParts`: cada parte lleva delante su bloque
  `data-fud-part` (estado de las instancias que reclamó, campos `later`, contenedor, y en la
  parte 0 lo que la página publica una vez) y detrás `<!--fud-end-->`. La parte 0 abre el
  `<body>` y su bloque va dentro.
- **SDD-29 §4.1–§4.10.** `@snippet` y `@render`. Los parámetros son el único scope declarativo
  del cuerpo; el resto de nombres los resuelve el scope del punto de llamada. Expansión por
  fuente sintética, con tabla de regiones que devuelve cada posición a su fichero.
  `FUD0820`–`FUD0849`. Un documento de snippets (`snippet-document`) hoy no emite módulo.
- **SDD-85 §4.1.** `TemplateHtml` y `Templates`: el HTML de una pieza de vista con cada valor
  vacío y cada bloque cerrado, serializado con las reglas del servidor; dos piezas con el mismo
  HTML comparten plantilla.
- **SDD-86.** El `render` de servidor de un componente escribe atributos en su propio host
  (`$host = $dom.host($shadow)`): props reflejadas y atributos propios como `role`.
- **SDD-74 §4.4.** `setLive`: `<input>` y `<option>` toman el atributo; `<textarea>` toma su
  texto (con un salto de línea extra si empieza por uno); `<select>` marca `selected` en la
  opción que tiene el valor.
- **SDD-49 §4.6 y SDD-89 §3.6.** Cada página recibe sus hojas recortadas; el layout pide cada una
  por clave (`sheet(key)`) y la ruta responde con el elemento terminado. La hoja del marcador
  `fudic:css` llega por `css($layout)`.
- **SDD-45 §4.10.** El service worker enlaza los chunks de ruta con `createLinker` y les da
  `@fudic/ssr` como builtin, evaluado una vez.
- **SDD-18.** El polyfill de `shadowrootadoptedstylesheets`, en línea en el `<head>` de cada
  página.
- **SDD-87.** La página de error comparte el mismo render.

## 3. Interfaz pública

### 3.1. El escritor (`@fudic/ssr`)

```ts
/** Static HTML the compiler wrote, encoded to UTF-8 once, when the module loads. */
export function statics(...pieces: readonly string[]): readonly Uint8Array[];

/** Where a render writes. One per request. */
export interface HtmlWriter {
  /** A static piece, as `statics` encoded it. */
  s(piece: Uint8Array): void;
  /** A value in text context: escaped as `escapeText` does. */
  text(value: string): void;
  /** A value inside an attribute's quotes: escaped as `escapeAttr` does. */
  attr(value: string): void;
  /** A URL attribute's value, through `guardUrl(tag, name, value)` and then escaped. */
  url(tag: string, name: string, value: unknown): void;
  /** Trusted HTML, as `htmlOf` decides: markup when trusted, escaped text when not. */
  html(value: unknown): void;
  /** A start tag whose attributes are only known when painting (§4.2). */
  start(tag: StartTag): void;
  /** The next `data-fud-id`, with its slice reserved. */
  claim(): number;
  /** The slice of instance `id`: the same contract `SsrDom.stateOf` has today. */
  state(id: number, values: readonly unknown[], cells?: readonly CellDecl[], ioc?: number): void;
  /** The state claimed so far, or since the last part. */
  hydrationState(): HydrationState;
  hydrationPart(): HydrationPart;
}

/** The start tag of one element, built when painting. Same semantics as `SsrDom` today. */
export interface StartTag {
  readonly tag: string;
  set(name: string, value: string): void;
  url(name: string, value: unknown): void;
  setAttrs(next: readonly unknown[], prev: readonly unknown[] | undefined, except: readonly string[]): void;
  toggleClass(token: string, on: boolean): void;
  setStyle(property: string, value: unknown): void;
  swapClass(next: unknown, prev: unknown): void;
  remove(name: string): void;
  live(name: LiveProperty, value: unknown): void;
}
export function startTag(tag: string): StartTag;
```

Y lo que hoy repite cada módulo de página:

```ts
/** The SDD-18 polyfill, the one copy every page writes into its `<head>`. */
export const STYLE_POLYFILL: string;

/** What a route module hands over; everything else is the same for every page. */
export interface RouteModule {
  readonly page: PageRender;
  readonly runtime: RuntimeInfo | undefined;
  readonly alternates: AlternatesInfo | undefined;
}
/** The `render(ctx)` every route module exported, written once. */
export function renderRoute(route: RouteModule, ctx: RenderContext): ReadableStream<Uint8Array>;
```

`renderRoute` hace lo que hoy hacen, en cada módulo, `io(ctx)`, `render(ctx)`, `$alternates`
y el cuerpo de la ranura `runtime`. La forma exacta de `PageRender`, `RuntimeInfo`,
`AlternatesInfo` y `RenderContext` la fija la implementación; los campos son los que hoy llevan
`RUNTIME`, `$ALT`, `io` y `ctx`.

### 3.2. Lo que emite el compilador

Un trozo estático es una constante de módulo y un hueco es una llamada:

```js
const $S = statics(
  "<h2 id=\"outputs\">One component, four outputs</h2><p class=\"",
  "\">",
  "</p>",
);
// …
$w.s($S[0]); $w.attr(cls); $w.s($S[1]); $w.text(name); $w.s($S[2]);
```

- **El `render` de un componente**: `render($w, $host, props, $ioc)`. `$host` es la
  etiqueta de apertura de su host, con lo que el padre ya puso. El hijo añade sus atributos y la
  escribe, y después escribe su `<template shadowrootmode…>`, su contenido y `</template>`
  (§4.3).
- **Un snippet**: una función `(w, …params, …libres)` (§4.7).
- **Una página y un layout** mantienen sus ranuras de SDD-15 y SDD-70, con `$w` en lugar de
  `$dom`.

### 3.3. Snippets

- Cada `@render` es una llamada a una función. La función se compila en la página que la llama,
  con lo que esa página sabe de ella (qué se hidrata, sus ids, su espacio en blanco), y se emite
  como un módulo virtual con nombre por contenido, `fudic:snippet/<huella>`, igual que las hojas
  (§3.4). Dos páginas que compilan la misma función importan el mismo módulo, y el bundler lo
  saca a un chunk compartido.
- Sin `@fudic/vite` (los tests del compilador), la función va en el propio módulo de la página.
- Un documento de snippets (`snippet-document`) sigue sin emitir módulo propio.
- SDD-29 sigue siendo la gramática, la resolución, el arrastre de componentes y sus
  diagnósticos. Cambia solo lo que se emite.

### 3.4. Hojas compartidas por contenido

Cada hoja que hoy entra literal en un módulo de página (lo que devuelve `css($layout)`, cada
caso de `sheet(key)` que es un `<style>`, cada entrada de `PROJECT_STYLES`) se emite como un
import de un módulo virtual con nombre por contenido:

```js
import $css0 from "fudic:sheet/3f9a1c07";
```

`@fudic/vite` resuelve `fudic:sheet/<huella>` y devuelve el texto de la hoja. Dos páginas con
la misma hoja importan el mismo módulo, y el bundler lo saca a un chunk compartido.

### 3.5. Lo que desaparece

De `@fudic/ssr`: `SsrDom`, `SsrNode`, `renderToString`, `renderToStream`, `serializeChunks`,
`partSerializer` y `PartSerializer`. `PageParts` se queda con otra forma (§4.6). `escapeText`,
`escapeAttr`, `neutralizeComment`, `jsonBlock`, `escapeJson`, `packData`, `guardUrl`, lo de
`ioc.ts` y `seed.ts`, `htmlToByteStream`, `FLUSH` y `flushHead` se quedan. Del módulo de página
desaparecen `STYLE_POLYFILL`, `PROJECT_STYLES` en línea, `io`, `render`, `$alternates` y el cuerpo
de `runtime`.

`Dom<N>` sigue siendo el contrato del navegador (`@fudic/dom`); el servidor deja de
implementarlo.

## 4. Comportamiento

### 4.1. Trozos estáticos y huecos

El emisor de servidor recorre el árbol igual que hoy, pero escribe en un `TemplateHtml` en lugar
de emitir llamadas: cada elemento, atributo literal, texto literal y comentario separador
(`<!---->`, SDD-30 §3.4) se añade al trozo en curso. Un hueco cierra el trozo y emite su llamada:

| En la fuente | Lo que emite |
|---|---|
| `@expr` en texto | `$w.text(…)`, con la misma conversión a texto que hoy |
| `attr="@expr"` con valor | `$w.s(" attr=\"")` incluido en el trozo, `$w.attr(…)`, `"\""` en el siguiente |
| Atributo que puede no estar (`null`, `false`) | una rama que escribe el trozo del nombre y el hueco, o nada |
| Atributo de URL | `$w.url(tag, name, value)` dentro de las comillas |
| `@Html(…)` | `$w.html(…)` |
| `@if`, `@foreach`, `@for`, `@while`, `@switch` | el control de flujo de JS con sus trozos dentro |
| `@await` | el corte de parte de §4.6 |

Las reglas de serialización son las de `TemplateHtml`, que son las de `serialize.ts`: un trozo
estático se escribe con las mismas comillas, el mismo escapado y los mismos elementos vacíos que
hoy salen del árbol. Dos textos seguidos salen pegados, como hoy.

`statics` codifica todos los trozos de un módulo al evaluarse ese módulo. Un trozo se escribe
copiando sus bytes. Un hueco se escapa y se codifica en el buffer con `encodeInto`.

### 4.2. Etiquetas de apertura que solo se saben al pintar

Casi todas se escriben como trozo más huecos. Una etiqueta pasa por `startTag` cuando su
contenido depende de un orden o de una mezcla que solo se resuelve al pintar:

- un spread de atributos (`setAttrs`): el diff de hoy, con `class` en su sitio por nombre;
- `class:foo`, `style:foo` o un `class` calculado sobre otro literal;
- un atributo que la fuente escribe dos veces (conserva el primer sitio y el último valor, como
  el mapa de `SsrDom`);
- el host de un componente (§4.3);
- un `<option>` dentro de un `<select>` con valor vivo.

`StartTag` guarda los atributos en un mapa ordenado con las mismas operaciones que `SsrDom` y
escribe la etiqueta con las reglas de `serialize.ts`. El compilador escribe los atributos
literales con `set` en el orden de la fuente, así que el resultado es el mismo mapa que hoy.

**Propiedades vivas.** `<input>`: el atributo. `<textarea>`: su texto, como hueco de texto con la
regla del salto de línea. `<select>`: el escritor guarda el valor hasta su `</select>`, y cada
`<option>` de dentro recibe `selected` con la regla que hoy aplica `serialize.ts`.

### 4.3. Componentes: el hijo escribe su host

Hoy el padre crea el host, le pone atributos, reclama su id y llama al `render` del hijo, que
puede añadir más atributos al host (SDD-86). Con bytes, la etiqueta del host no puede salir
hasta que el hijo ha puesto los suyos. Por eso:

1. El padre crea `startTag("ui-theme")` y, en el orden de hoy, reclama el id (`data-fud-id`, si
   el tag se hidrata) y pone `data-fud-adopt` y sus propios atributos.
2. Llama a `render($w, $host, props, $ioc)`.
3. El hijo ejecuta su código, pone sus atributos de host sobre `$host` y escribe la etiqueta
   (`$w.start($host)`). Después escribe `<template shadowrootmode="open"` con los atributos que
   hoy pone `attachShadow` (`shadowrootdelegatesfocus`, el `referenceTarget`, `clonable`,
   `serializable`, `shadowrootadoptedstylesheets`), su contenido y `</template>`.
4. El padre sigue con los hijos del host en light DOM y escribe `</ui-theme>`.

El hijo llama a `$w.state(id, …)` con el id que el padre reclamó, que lee de `$host`. Un host sin
id (tag que no se hidrata) no tiene porción, y `state` no hace nada, como hoy.

### 4.4. Layout, `<head>` y cuerpo

El layout escribe `<!DOCTYPE html>`, la etiqueta `<html>` y el `<head>` completo como hoy, en el
mismo orden de ranuras, y después el cuerpo por las ranuras `open`, `body`, `section` y `close`
de la ruta. La etiqueta `<html>`, que hoy se obtiene serializando un nodo suelto, pasa por
`startTag`. Las hojas de la ranura `css()` y los casos de `sheet(key)` escriben el texto que
importan de su módulo de hoja (§3.4), con el mismo `nonce` que hoy. Los estilos de proyecto y los
de componentes se escriben como hoy, en el mismo orden.

Los bloques de hidratación de una página sin `@await` se escriben al final del cuerpo, antes de
`</body>`, en el sitio y el orden de hoy, y solo si la página reclamó alguna instancia.

### 4.5. La identidad de una ruta reactiva

Una ruta reactiva sin `@await` reclama hoy su `<body>` al terminar, con el último id, y el
atributo se escribe en `<body>` porque el árbol se serializa después. Con bytes, `<body>` sale
antes de que se sepa ese número.

**Toda ruta reactiva reclama su `<body>` en `open`, con el id 0**, como ya hacen las rutas con
`@await` (SDD-39 §4.2 lo admite: el id se lee del atributo, el estado es posicional por id y una
celda es `[id, slot]`). Es la única diferencia de bytes de esta SDD: en esas páginas, `<body>`
lleva `data-fud-id="0"`, cada instancia lleva un id más que hoy y `fud-state` lleva la porción de
la ruta primero. El runtime no cambia.

### 4.6. Cuándo salen los bytes

El escritor acumula bytes en buffers de `STREAM_BUFFER`. Un trozo estático mayor que el espacio
libre se entrega tal cual, sin copiarlo (es una constante que nadie modifica).

Los bytes salen en los puntos donde el render cede el control:

1. **Al cerrar el `</head>`**, como hoy.
2. **En cada `@await`**: la parte termina. El escritor entrega su bloque `data-fud-part` (con el
   estado de las instancias que reclamó, los campos `later` y el contenedor, como hoy), después
   los bytes de la parte y después `<!--fud-end-->`. El contenido de la parte se ha escrito sin
   ceder el control, así que su estado está completo cuando se escribe su bloque. Los elementos
   que siguen abiertos en el corte son los que envuelven el `@await`, porque el escritor escribe
   en orden y aún no ha escrito sus cierres: el marcador cae donde lo pone hoy `partSerializer`.
3. **Al terminar.**

Entre dos de estos puntos el render es síncrono y no cede el control: es copiar bytes y escapar
huecos. No se intercalan esperas artificiales para soltar bytes a mitad de una parte (§8.1).

`PageParts` deja de recorrer un árbol: guarda los campos, el contenedor y el índice de parte, y
pide el estado al escritor.

### 4.7. Snippets

**Análisis igual que hoy.** La expansión de SDD-29 sigue produciendo el árbol con los cuerpos en
su sitio, y sobre él siguen corriendo el análisis semántico, la inferencia de nivel, el arrastre
de componentes, `FUD0820`–`FUD0849`, `FUD1445` y el editor. La tabla de regiones de §4.10 ya
sabe qué tramo del árbol salió de qué `@render`.

**Emisión de servidor: una función.**

- Al llegar a un tramo expandido, el emisor escribe una llamada a la función del snippet con los
  argumentos de ese `@render` y salta el tramo.
- La función se compila **una vez**, desde el cuerpo del snippet en su propio fichero y con sus
  parámetros como parámetros de verdad, con el mismo emisor de §4.1. Sus valores por defecto son
  los de la firma.
- **Nombres libres.** Un nombre del cuerpo que no es un parámetro, ni un global, ni algo que el
  módulo del snippet importa, lo resuelve hoy el punto de llamada (SDD-29 §4.7). El compilador
  saca la lista de esos nombres del cuerpo con Oxc (el mismo análisis de scope de SDD-30 §3.3) y
  la añade a la firma de la función. Cada llamada pasa esos nombres tal como los ve en su
  scope. Un nombre que no existe en un punto de llamada da el mismo error de TypeScript que hoy.
- Un snippet que llama a otro llama a su función. La recursión sigue prohibida (SDD-29 §4.6).
- **Dónde vive.** En un módulo `fudic:snippet/<huella>` (§3.3), que recibe como parámetros los
  `render` de los componentes que usa. Solo se compila lo que se llama, así que solo se arrastran
  los componentes de los snippets usados (SDD-29 §4.5 sigue cumpliéndose).
- **Mapa de fuentes.** El módulo de un snippet tiene su propio mapa, con el fichero del snippet
  como fuente.

**Cliente.** En la mitad de cliente, el markup estático de un snippet es su plantilla, y dos
llamadas con el mismo HTML ya comparten plantilla (`Templates`, SDD-85 §4.1). El código de
adopción de cada llamada se queda en su sitio, porque depende de lo que el análisis del llamante
sabe de cada argumento (si se mueve o es constante), y pesa lo que sus huecos, no lo que su
markup (§8.1).

### 4.8. Lo que se comparte

- `STYLE_POLYFILL` se importa de `@fudic/ssr`. El texto del polyfill pasa de
  `@fudic/compiler` (`emit/polyfill.min.ts`) a `@fudic/ssr`, y el compilador solo emite su
  import.
- `renderRoute` sustituye a `io`, `render`, `$alternates` y al cuerpo de `runtime` de cada
  módulo. El envoltorio de ruta de `@fudic/vite` (`wrapper.ts`) emite solo las constantes de la
  ruta (`RUNTIME`, `$ALT`) y la llamada.
- Las hojas, por contenido (§3.4).

### 4.9. El service worker

El worker enlaza los mismos chunks de ruta y les da el mismo `@fudic/ssr` como builtin. Su
`renderRoute` devuelve un `ReadableStream` que el worker entrega como respuesta, igual que el del
servidor. No hay código de render propio del worker. El renderer publicado que el worker
descarga (SDD-45 §4.10) es el nuevo `@fudic/ssr`.

## 5. Criterios de aceptación

**El mismo HTML**

1. Antes de tocar nada se guarda el `dist` de `site`, `mcp` y `tutorials`, todas sus páginas
   `ssg` y en los dos idiomas. Tras el cambio, `diff -r` sobre los `.html` no da diferencias,
   salvo en las rutas reactivas sin `@await`. En esas, la única diferencia es la de §4.5,
   comprobada página a página.
2. Las páginas que se pintan en cada petición (las de diagnósticos de `site`) y la página de
   error dan el mismo HTML que antes, salvo §4.5, comparado con un test que renderiza las dos
   versiones.
3. Los tests de `@fudic/compiler` y `@fudic/ssr` que comprueban HTML conservan su HTML esperado.
   Lo único que cambia en ellos es cómo renderizan (con el escritor en lugar de `SsrDom`).
4. Un componente con props reflejadas y `role` en su host, un spread de atributos, `class:` y
   `style:` sobre un literal, un atributo escrito dos veces, un `<select>` con valor vivo, un
   `<textarea>` cuyo valor empieza por salto de línea y un `@Html` dan el mismo HTML que hoy.
5. Una página con `@await` dentro de elementos anidados: sus bloques `data-fud-part` y sus
   `<!--fud-end-->` salen en el mismo sitio que hoy.
6. Los e2e de hidratación de `examples/basic` y `examples/workspace`, y los de la web, pasan:
   una ruta reactiva con el `<body>` en el id 0 se hidrata y sus celdas funcionan.

**Snippets**

7. Un snippet de unos 10 KB de markup estático llamado 10 veces en una página: su markup sale una
   vez en el módulo de servidor de la página y su plantilla una vez en la mitad de cliente.
8. `docs/architecture`: las 7 escenas de `architectureArt` salen una vez en todo el build de
   `site`, en un módulo `fudic:snippet/<huella>`.
9. Un snippet llamado igual desde dos páginas sale en un solo chunk, que importan las dos. Un
   snippet que nadie llama no está en el build, ni los componentes que solo él usa.
10. Un snippet que usa un nombre del punto de llamada (una variable de un `@foreach` del
    llamante) pinta en cada llamada el valor de su sitio.
11. Un snippet que llama a otro, y un parámetro con valor por defecto que la llamada omite, pintan
    lo mismo que hoy.
12. Los tests de SDD-29 (`FUD0820`–`FUD0849`, arrastre, recursión, posiciones) siguen en verde
    sin cambios.
13. Una posición dentro del cuerpo de un snippet importado se mapea a su fichero en el source map
    de su módulo.

**Nada repetido**

14. Ningún módulo de `edge/` contiene el texto del polyfill. Está una sola vez, en `@fudic/ssr`.
15. Dos páginas con la misma hoja recortada importan el mismo `fudic:sheet/<huella>`, y el texto
    de esa hoja está una sola vez en el build.
16. Ningún módulo de ruta define `io`, `render` ni `$alternates`.

**Peso**

17. Se miden, antes y después, el tamaño en bruto y con gzip de `edge/` de las tres apps (por
    idioma y en total) y de los chunks de ruta del service worker, y se anotan en §8.2.
18. `docs-architecture.js` pesa como máximo 150 KB (hoy, 1 396 KB).
19. El `edge/` de `site` pesa como máximo el 35 % de hoy, y los de `mcp` y `tutorials` como máximo
    el 50 %. Con gzip, ninguno crece.
20. Ningún chunk de ruta del service worker crece.

**Primer byte**

21. Un script de medida (`scripts/measure-render.mjs`) renderiza cada ruta de las tres apps desde
    su módulo de `edge/`, varias veces tras calentar, y anota para cada una el tiempo hasta el
    primer byte del cuerpo, el tiempo total y los bytes. Se ejecuta antes y después.
22. Después, ninguna página tarda más que antes en dar su primer byte de cuerpo ni en terminar, y
    las cifras se anotan en §8.2.
23. En el service worker, con `examples/workspace` y `sw.json`, una página servida por el worker
    se pinta igual que servida por el servidor, y su primer byte de cuerpo se mide con el mismo
    criterio.

**Cierre**

24. `pnpm typecheck`, `pnpm test` y `pnpm build` en verde, y el workflow `close` completo en verde.
25. Pedro prueba la web en Chrome, Edge y Firefox, con y sin service worker: las páginas se pintan
    y se hidratan como antes.

## 6. Cobertura

No nace ningún paquete. El código nuevo de `@fudic/ssr`, `@fudic/compiler` y `@fudic/vite` va al
100 % en las cuatro métricas, y ningún paquete baja de su umbral.

## 7. Fuera de alcance

Nada.

## 8. Decisiones

### 8.1. Tomadas al redactar

- **El escritor no implementa `Dom<N>`.** `Dom` es un contrato para construir y mover nodos, y el
  servidor ya no tiene nodos. Mantenerlo obligaría a que `append`, `before` o `remove` significaran
  algo sobre bytes ya escritos.
- **Trozos codificados al cargar el módulo, no en el primer uso.** Un módulo de ruta se carga
  cuando se pinta su ruta por primera vez, así que codificar al cargar y codificar en el primer
  render son el mismo momento, y lo primero no añade una comprobación en cada escritura.
- **Sin esperas artificiales dentro de una parte.** Para que salgan bytes antes de terminar, el
  render tiene que ceder el control al bucle de eventos, y cada cesión cuesta más que pintar la
  página entera copiando bytes. El primer byte del cuerpo se adelanta haciendo el render casi
  instantáneo, no partiéndolo. Los criterios 21 y 22 lo comprueban con cifras.
- **El `<body>` de una ruta reactiva, siempre en el id 0** (§4.5). Era la única forma de escribir
  `<body>` antes de terminar el cuerpo sin guardar el cuerpo entero en memoria. Ya era el
  comportamiento de las rutas con `@await`, así que no añade un caso: quita uno.
- **El hijo escribe la etiqueta de su host** (§4.3). Es la consecuencia de SDD-86: el hijo es
  quien sabe qué refleja. El padre sigue poniendo primero lo suyo, así que el orden de atributos no
  cambia.
- **Los snippets se analizan expandidos y se emiten como función** (§4.7). La expansión de SDD-29
  es lo que hace que el análisis, los diagnósticos y el editor no necesiten saber que existen los
  snippets, y eso se conserva. Lo que no se conserva es copiar el resultado en la salida.
- **Los nombres libres de un snippet, como parámetros ocultos.** SDD-29 deja que el cuerpo use
  nombres del punto de llamada, y con texto pegado eso funcionaba solo. Con una función, esos
  nombres tienen que entrar por algún sitio, y la lista sale del cuerpo, no de cada llamada: la
  firma es una sola.
- **Un módulo por contenido, no una copia por página que lo use.** Copiar la función en cada
  módulo llamante quitaría la repetición dentro de una página, pero la dejaría entre las 140
  páginas de `/docs` que usan `docsNav`. (Al implementar, el módulo pasó de «uno por documento de
  snippets» a «uno por contenido»: ver §8.2.)
- **En el cliente, la adopción de un snippet se queda en cada llamada** (§4.7). La forma de
  enlazar cada hueco (suscripción o escritura única) depende de lo que el llamante sabe de cada
  argumento, y dos llamadas al mismo snippet pueden pasar una señal y una constante. El markup, que
  es lo que se disparaba, ya sale una vez en la plantilla compartida, y el criterio 7 lo
  comprueba.
- **Hojas compartidas por contenido, no movidas al layout.** La conversación hablaba de llevar
  la hoja al layout, pero al medir resultó que cada página recibe su hoja recortada (SDD-49 y
  SDD-89), con más de diez variantes en `site`. Moverla al layout desharía el recorte. Nombrarla
  por contenido mantiene el recorte y deja cada variante una sola vez.
- **El polyfill, en `@fudic/ssr`.** Es lo que el servidor escribe en el `<head>`, y el compilador
  solo necesita nombrarlo. Así hay una copia en el renderer, que el service worker ya recibe como
  builtin.
- **Sin diagnósticos nuevos.** Ningún programa que compila hoy deja de compilar. Un nombre libre
  que no existe en un punto de llamada ya era un error de TypeScript.
- **Los umbrales de peso salen de lo medido** (§1.3). El HTML equivalente deja `site` en el 32 %
  antes de contar los snippets y las hojas, y `mcp` y `tutorials` en el 49 % y el 48 %. El 150 KB
  de `docs-architecture.js` sale de una vez su snippet (unos 68 KB de HTML), su propio cuerpo y lo
  poco que le queda al módulo.

### 8.2. Tomadas al implementar

**La foto de partida (fase 0, 2026-12-19, sobre `main` en `a6fdb8cd`).** Guardada fuera del
repo: los `.html` del `dist` de las tres apps (508), el HTML de cada página renderizada desde
su módulo de `edge/` (512, incluidas las de diagnósticos, que se pintan en cada petición) y la
salida de `scripts/measure-render.mjs`.

| `edge/` | Rutas `en` (bruto / gzip) | Rutas `es` | Compartido `c/` | Total |
|---|---|---|---|---|
| `site` | 19 334 / 3 388 KB | 19 365 / 3 437 KB | 428 / 141 KB | 39 642 / 6 973 KB |
| `mcp` | 1 783 / 378 KB | 1 787 / 382 KB | 87 / 28 KB | 3 767 / 790 KB |
| `tutorials` | 6 479 / 1 305 KB | 6 486 / 1 323 KB | 94 / 31 KB | 13 351 / 2 663 KB |

Las rutas cuentan los tres ficheros de cada una (el módulo de render, `-server` y
`-hydration`). `docs-architecture.js`: 1 401 384 bytes. Los chunks del service worker de
`examples/workspace` (`dist/sw/c`): `admin`, 12 ficheros, 63 959 / 26 802 bytes (el mayor,
`fallos`, 31 120); `tienda`, 5 ficheros, 18 562 / 8 737 bytes.

Primer byte del cuerpo y página completa (mediana de 20 renders tras 3 de calentamiento, en una
máquina con otra sesión trabajando, así que las cifras absolutas llevan ruido; la comparación de
la fase 7 se hace en las mismas condiciones):

| Página | Primer byte | Cuerpo | Completa | Trozos |
|---|---|---|---|---|
| `docs/architecture` | 0,13 ms | 5,43 ms | 16,26 ms | 8 |
| `docs/cli/add` | 0,13 ms | 4,58 ms | 10,05 ms | 4 |
| `/` | 0,13 ms | 3,42 ms | 10,91 ms | 5 |
| `docs/reference/diagnostics/FUD0820` | 0,32 ms | 4,16 ms | 6,53 ms | 3 |

**La interfaz del escritor, completada con la sesión de tests.** §3.1 nombraba lo esencial; para
escribirlo y probarlo hicieron falta estas piezas, que no cambian nada de lo que sale:
`raw(text)` para el texto que va tal cual (el contenido de `<style>`/`<script>`, las hojas y los
bloques JSON); `flush()` como punto de envío, con `htmlWriter(sink)` y `htmlStream(run)` para
crear el escritor; `mark()`/`insert(text)` para que el bloque de una parte vaya delante de ella
(en la parte 0, justo detrás de `<body …>`); `shadow(host, init)`/`endShadow()`, que escriben el
`<template shadowrootmode>` con las reglas de hoy y los `<link>` de `data-fud-sheets`;
`textarea(value)`, `select(value)`/`endSelect()` y `endOption()` para las propiedades vivas, con
una `<option>` sin `value` retenida hasta su cierre para decidir `selected` por su texto;
`StartTag.get(name)`, para que el hijo lea su id y su `data-fud-adopt`. Los trozos se entregan
uno a uno y solo en `flush()`; ningún code point se parte; un trozo estático de `STREAM_BUFFER`
bytes o más sale por referencia, y uno menor que no cabe se copia en un buffer nuevo.

**Lo de `SsrDom` se mueve, no se copia (fase 1).** Las operaciones de atributos (`attr-ops.ts`),
las reglas de la etiqueta de apertura y del `<template>` (`tags.ts`) y las porciones de
hidratación (`slices.ts`) son ahora funciones y clases que usan a la vez `SsrDom`, el
serializador del árbol y el escritor, así que mientras convivan escriben los mismos bytes por
construcción. El `PageParts` del árbol pasa a llamarse `TreePageParts` hasta la fase 5: el nombre
`PageParts` es ya el del escritor, y los dos comparten el bloque de cada parte (`PartBlocks`).

**El polyfill se mueve en la fase 4, con el import que lo usa.** Moverlo en la fase 1 obligaba al
compilador, que hasta la fase 4 lo escribe en línea, a depender en tiempo de ejecución de
`@fudic/ssr` durante tres fases. Se mueve con la tarea 22, cuando el compilador pasa a emitir solo
su import.

**La forma de `renderRoute`.** `RouteModule` lleva `page`, `runtime`, `alternates` y, cuando hacen
falta, `buffer`, `root` (el contenedor de la petición), `ioc` (si la página lo recibe) y `resolve`
(la resolución de `data` y de las props del layout en el edge, que depende de `@fudic/http` y por
eso la escribe el envoltorio de cada ruta). La página recibe `io` con `nonce`, `onError`,
`runtime`, `alternates` y `head(inline)`, que es el cuerpo de la ranura `runtime` escrito una vez.
La firma de la página pasa a ser `page(w, data, io, ioc, props)`.

**El emisor de servidor (fase 2).** Una etiqueta se escribe en su sitio, como trozo y huecos,
cuando cada atributo sale una sola vez y en el orden en que hoy se pone en el mapa: literales,
valores (con la regla de omitir `false` y nulos, la de ARIA y la guarda de URL) y lo que añade el
compilador (el sello de fuente, el `nonce`, el `id`, `aria-describedby`, `aria-invalid`, el `slot`
del hueco). Pasa por `startTag`, con el mismo `writeElementAttrs` que escribe el cliente (que ahora
recibe cómo se escribe cada llamada, `$dom.…` o sobre la etiqueta), cuando hay un spread, un
`class:`, un `style:`, un `class` calculado, una propiedad viva, un nombre repetido o una
`<option>` de un `<select>` con valor vivo. Así el mapa resultante es el de hoy. Los trozos de un
módulo son las constantes de `$S`, sin repetidos; el layout y la ruta comparten la tabla de su
módulo.

El `slot` de un host que es raíz de un hueco del layout iba detrás de los atributos que el hijo
pone en su `render`; como ahora el hijo escribe la etiqueta, el padre lo da con
`StartTag.last(name, value)`, que se aplica al escribirla con la semántica del mapa. Las etiquetas
del `<head>` se siguen componiendo como texto (`StartTag.html()` para las que tienen atributos
calculados) y salen con `raw`; los bloques `fud-*` salen con `jsonScript(id, value)`.

El `<head>` se entrega con `flush()` al cerrarlo, y sale en cuanto el render cede el control por
primera vez: los `await` del layout sobre las ranuras de la ruta (`open`, `body`, `close`), que
existen porque el layout es asíncrono, no esperas añadidas.

Primera comparación, con los paquetes construidos y la web reconstruida: los 508 `.html` del
`dist` de las tres apps y las 512 páginas renderizadas desde `edge/` (las de diagnósticos
incluidas) son idénticos byte a byte a la foto, quitando los hashes del build. La web no tiene
ninguna ruta reactiva, así que §4.5 no aparece en ella; en `examples/basic` y
`examples/workspace` las rutas reactivas salen con `<body data-fud-id="0">`.
`docs-architecture.js` baja de 1 401 384 a 119 000 bytes antes de tocar los snippets, y el cuerpo
de esa página sale en 0,20 ms en lugar de 5,43 ms; ninguna página tarda más que en la foto.

**Los snippets, por contenido (fase 3, decisión de Pedro).** §3.3 decía un módulo por documento
de snippets, compilado aparte. Compilado aparte no sabe lo que solo sabe la página que llama: qué
instancias se hidratan, sus ids, el espacio en blanco que la rodea. Así que cada función se
compila en la página que la llama, con ese contexto, y va a un módulo virtual
`fudic:snippet/<huella>`, como las hojas. Dos páginas que compilan el mismo código importan el
mismo módulo; dos que lo compilan distinto (porque en una se hidrata y en otra no) tienen cada una
el suyo, que es lo correcto. Los criterios 8 y 9 pasan a «una vez en el build».

**Cómo sale la función (fase 3).** La expansión de SDD-29 no cambia: además, apunta dónde cayó
cada `@render` en el texto expandido y dónde escribió cada argumento (`snippetRegions(doc)`).
El emisor de servidor, al llegar a una lista de hijos que cubre justo ese tramo, lo emite otra vez
aparte, leyendo una *vista* del texto en la que cada argumento es el nombre de su parámetro,
rellenado con espacios hasta la misma longitud, así que todos los spans siguen valiendo. Lo que
sale es el cuerpo de la función, escrito por el mismo emisor que lo habría escrito en su sitio.
Los nombres que ese cuerpo lee y no declara (las variables del llamante, `data`, `io`, `$ioc`,
los `render` de los componentes, otra función de snippet) se sacan del propio código con Oxc y
se reciben como parámetros: la lista sale del código, así que no se queda corta ni nombra algo
que el llamante no tenga. Quedan fuera los globales del lenguaje y los del navegador o Node,
porque pasar `window` en el servidor lanzaría donde leerlo tras un `typeof` no lo hacía. Dos
llamadas que dan el mismo código, quitado el relleno, son una función.

Un tramo se queda copiado, como hoy, cuando solo significa algo en su sitio: lleva `@{ … }` o
`@await`, o un hueco del layout; su código usa `this`, `arguments` o `await`, o asigna a un nombre
que recibiría; o un argumento nombra una señal del componente, porque una señal que cruza por su
nombre cruza como su valor y tras un parámetro cruzaría como el objeto. Un argumento se evalúa una
vez, al llamar, como en una función; copiado se evaluaba en cada lectura.

Sin `@fudic/vite` (los tests del compilador) las funciones se declaran en el módulo que las llama,
sobre su `$S`. Con él, cada una es un módulo `fudic:snippet/<huella>` con sus propios trozos y su
mapa contra el fichero del snippet. La medida lo justifica: en un módulo de página aislado, una
llamada con argumentos constantes copiada en su sitio la reduce el empaquetador al plegar las
condiciones (`"architecture" === "getting-started"` es `false`), y la función no; lo que gana es
que las 140 páginas de `/docs` importan una sola copia del menú.

Con los módulos por contenido, los 508 `.html` del `dist` y las 512 páginas renderizadas desde
`edge/` siguen idénticos a la foto. `docs-architecture.js` baja a 31 242 bytes; las siete escenas
de `architectureArt` están en un solo chunk del build de `site`, y el `edge/` de `site` pasa de
39 642 KB a 13 266 KB en bruto (antes de la fase 4).

**Lo que se comparte (fase 4).** El polyfill pasa a `@fudic/ssr` con su fuente legible, su
script de minificado y su test (`scripts/polyfill.source.ts`, `scripts/minify-polyfill.ts`,
`src/polyfill.ts`); el compilador conserva solo lo que pide a la CSP (`POLYFILL_NEEDS`) y la ruta
importa `STYLE_POLYFILL`. La ranura `runtime` de cada ruta queda en
`return io.head($inline, hydrates, parted)`: las etiquetas las escribe `renderRoute` una vez, y
la ruta solo dice lo que sabe al compilar, si hidrata y si sale en partes (en partes, el runtime
va `async`). Las hojas, por contenido, con la opción `sheetModule(code)`: el enlazador de
recursos (`AssetLinker.sheetText`) deja cada hoja literal en `fudic:sheet/<huella>` y la ruta usa
su import; una hoja que lee un recurso importado por el propio módulo se queda donde está. Sin la
opción, todo sale como antes. Los módulos por contenido de las hojas y de los snippets comparten
una tabla en `@fudic/vite`, que cada pasada que compila un `.fud` resuelve.

El criterio 16 se lee así: el módulo de ruta exporta `render(ctx)` como una sola llamada a
`renderRoute(ROUTE, ctx)`, porque es lo que importan el servidor, el prerender y el worker; no
define cuerpo propio de `io`, `render` ni `$alternates`.

Tras la fase 4, los 508 `.html` y las 512 páginas renderizadas siguen idénticos a la foto. El
texto del polyfill está una vez en el `edge/` de cada app (en el chunk de `@fudic/ssr`).
`docs-architecture.js` pesa 12 675 bytes; el `edge/` de `site` baja a 9 288 KB, el de `mcp` a
1 605 KB y el de `tutorials` a 5 490 KB, en bruto y en total (la medida completa, en la fase 7).

**Lo viejo, fuera (fase 5).** Se borran `SsrDom`, `SsrNode`, el árbol y su serializador,
`renderToString`, `renderToStream`, `serializeChunks`, `partSerializer`, `TreePageParts` y
`writeRuntimeTags`. También `jsonBlock`, que §3.5 conservaba: colgaba el bloque de un nodo del
árbol, y sin árbol no tiene a qué colgarlo; `jsonScript` escribe el mismo bloque como texto, con el
mismo escapado. `ID_ATTR` deja de exportarse de `@fudic/ssr`: el runtime tiene el suyo.

**El estado de un componente, por su host (fase 7).** Al medir los chunks del worker, dos chunks
de componente crecían un byte. La línea que guarda la porción de cada instancia leía el id del
host a mano; `HtmlWriter.state` acepta ahora el `StartTag` del host y lo lee él
(`$w.state($host, […])`), y todos los componentes adelgazan.

**El peso y el primer byte (fase 7, 2026-12-20).** Medidos con todos los paquetes, la web y los
ejemplos reconstruidos desde la rama, con el mismo criterio que la foto (solo `.js`):

| `edge/` | Antes (bruto / gzip) | Después | Proporción |
|---|---|---|---|
| `site` | 39 642 / 6 973 KB | 4 644 / 1 513 KB | 11,7 % / 21,7 % |
| `mcp` | 3 767 / 790 KB | 824 / 262 KB | 21,9 % / 33,2 % |
| `tutorials` | 13 351 / 2 663 KB | 2 761 / 898 KB | 20,7 % / 33,7 % |

`docs-architecture.js`: 1 401 384 → 12 675 bytes. Chunks del worker de `examples/workspace`:
`admin` 63 959 / 26 802 → 53 666 / 22 824 bytes (`fallos` 31 120 → 29 155), `tienda`
18 562 / 8 737 → 10 468 / 5 513; ninguno crece (los dos de componente, 713 → 682 y 721 → 690), y
aparece el chunk compartido de los módulos por contenido (419 y 1 101 bytes).

Primer byte del cuerpo y página completa, mediana de 20 renders tras 3 de calentamiento, desde
el módulo de `edge/`: ninguna de las 512 páginas tarda más; la suma de los 512 primeros bytes de
cuerpo pasa de 1 846 ms a 99 ms y la de las páginas completas de 3 500 ms a 101 ms.

| Página | Cuerpo (antes → después) | Completa |
|---|---|---|
| `docs/architecture` | 5,43 → 0,19 ms | 16,26 → 0,19 ms |
| `docs/cli/add` | 4,58 → 0,20 ms | 10,05 → 0,20 ms |
| `/` | 3,42 → 0,21 ms | 10,91 → 0,21 ms |
| `docs/reference/diagnostics/FUD0820` | 4,16 → 0,31 ms | 6,53 → 0,32 ms |

**El orden de las precargas del runtime.** Con los paquetes reconstruidos, los 508 `.html` y las
512 páginas difieren de la foto en una sola cosa: el orden de dos `<link rel="modulepreload">` del
runtime. `loadedPieces` las ordena por URL, y la URL lleva la huella del contenido de cada pieza:
al reconstruir el runtime cambian las huellas y el orden alfabético se invierte. No sale del
escritor, que no toca esas URL; comparadas como conjunto, las 1 020 páginas son idénticas.

**El service worker (fase 6).** No pide código: los chunks de ruta que enlaza exportan
`render(ctx)`, que es `renderRoute(ROUTE, ctx)` sobre el `@fudic/ssr` que el worker les da como
builtin, y el router del worker ya entrega el `ReadableStream` que devuelve. El renderer publicado
es el `runtime/` de `@fudic/ssr`, construido desde el nuevo. El `close` de las fases 2–4 (run
50554331713) pasó todos los e2e, los de `examples/workspace` con su worker incluidos.
Arreglado en la sesión: `loadedPieces` ordena ahora por la ruta de la pieza sin su carpeta de
versión (y, a igualdad, por la URL entera), así que reconstruir el runtime ya no cambia el orden
de las precargas de ninguna página: solo lo cambia una pieza nueva o una que deja de estar.

**Ampliación pedida por Pedro (2026-12-20): lo que aún se repetía o pesaba.**

- *Las precargas del runtime, en orden de dependencias.* `loadedPieces` devuelve primero lo que
  cada pieza importa, y los hermanos por su ruta sin la carpeta de versión (que lleva una huella
  del paquete). El navegador pide antes lo que el resto espera, y reconstruir el runtime no mueve
  nada de ninguna página. Cambia el orden de los `modulepreload` respecto a la foto; comparadas
  como conjunto, las páginas son las mismas.
- *Cada lista de `Link` una vez.* `fudic-routes.json`, que descarga todo navegador con worker,
  llevaba la lista entera en cada ruta (en `site`, 290 copias): ahora `hints` arriba y cada ruta su
  índice (`routeHints` de `@fudic/transport` la lee). En `site` pasa de 508 KB a 37 KB. Igual
  `deploy.json` (`links` y cada página su índice): de 562 KB a 39 KB. Y `server.mjs`, que va al
  edge, declara `HINTS` una vez.
- *El edge, minificado en el build.* El build del edge sigue a `build.minify` como los demás builds
  anidados, en un solo sitio para todos los conectores. Los mapas siguen saliendo siempre, y el
  prerender y el `server.mjs` activan los mapas de Node: un error sigue nombrando la línea que se
  escribió. `edge/` total (bruto / gzip): `site` 3 903 / 1 353 KB, `mcp` 648 / 223 KB,
  `tutorials` 2 308 / 805 KB. Los 508 `.html` y las 512 páginas renderizadas, iguales.

**Lo que destapó el cierre (2026-12-23).**

- *El grafo de precargas, roto con el edge minificado.* El `<head>` de una página sin worker lleva
  el coordinador en línea, y en el módulo del edge ese coordinador es el texto de un literal cuyas
  comillas elige el minificador. El marcador del grafo podía quedar sin escapar dentro de un
  literal de otras comillas, y el grafo que se escribía en su sitio perdía un nivel de escape: el
  script de arranque no se podía parsear y la página no hidrataba ni creaba nada (los e2e de
  `examples/basic` en `nosw`, de ahí la exigencia del relevo). Ahora el relleno distingue los dos
  sitios: en el código del coordinador, el marcador va entero como antes; en el texto de un
  `<head>`, el literal del grafo se escapa una vez más, cada comilla y cada barra, y vale dentro de
  un literal de cualquier comilla. Codificarlo (URI) no servía: el minificador del cliente pliega
  `decodeURI("…")` de un literal en tiempo de build.
- *Un error del prerender nombra el fichero y la línea del autor.* Los mapas del edge nombraban sus
  fuentes relativas a la carpeta de salida por defecto, un nivel por encima de `.fudic/edge` y de la
  copia del prerender, así que todo `src/server` se resolvía a un fichero de `.fudic` que no existe.
  El edge se construye ahora para `edgeDir` y la copia del prerender va a su lado. La ubicación se
  lee del mapa que Node cargó para cada marco, así que vale también cuando otro formatea la pila
  (un runner de tests, `source-map-support`).
- *El criterio 2, como test.* La página que se pinta en cada petición y la de error, servidas por
  `vite preview` y comparadas con lo que servía `a6fdb8cd` (el commit de la foto), sacado en un
  worktree aparte con el mismo test: `vite/test/build-request-pages.test.ts`. Se apartan el nonce,
  las huellas de las URL y el orden de las precargas del runtime, que esta misma SDD cambió.
- *El worker, probado (criterio 23).* En `examples/workspace`, la página que pinta el worker es,
  quitado el nonce de cada respuesta, la que pinta el servidor. Primer byte del cuerpo medido por
  los eventos de red del navegador, en el `close` 51331311177: servidor 16,06 ms (completa
  16,06 ms), worker 6,75 ms (completa 6,75 ms).
- *Los tests de vite importan lo que el build escribe en `.fudic` como lo importa Node*, no a través
  del runner, que lo transformaba otra vez y mapeaba la pila con su propio mapa. El de los mapas
  del servidor (criterio 19 de SDD-60) lee ahora el marco con el mapa que Node cargó, porque el
  runner formatea las pilas a su manera.
