# SDD-89 — La guía abierta: la marca en el proyecto, piezas que se extraen y el CSS de la página en su sitio

> **Estado:** `Hecho` (2026-12-02; revisado el 2026-12-01 y rehecho el 2026-12-02 con `fudic:css`
> y las acciones del editor).
> **Paquetes:** `@fudic/guide` · `@fudic/config` · `@fudic/compiler` · `@fudic/vite` ·
> `@fudic/cli` · `@fudic/language-server` · `@fudic/diagnostics` · `web/` · documentación y el
> tutorial `style-guide`
> **Depende de:** 42 (la hoja del proyecto adoptada), 43 (librerías y la cadena de dependencias),
> 49 (la poda por página y el aplanado de `@import`), 70 (las early hints), 73 (`css: "link"`),
> 79 (la guía generada), 84 (las cabeceras y el nonce), 88 (toda página tiene layout) — todas en
> `Hecho`. Y el cambio de la CLI del 2026-11-27 (`aa016d77`): las apps dependen de `@fudic/guide`
> en vez de copiar una guía.
> **Enmienda:** SDD-49 §4.6 (con `fudic:css`, la página entrega **una** hoja de documento),
> SDD-79 §4.2 (la cadena de guías: piezas que sustituyen), §4.7 (el favicon sale de la guía),
> §4.11 (la fuente sale de la guía), §4.12 (`g guide`) y `FUD1440` (un componente que pinta él
> mismo un elemento no necesita la pieza).
> **Rango de diagnósticos:** `FUD1590`–`FUD1599` (nuevo; usa `FUD1590`–`FUD1595`).
> **Decisiones de gramática:** ninguna.
> **Origen:** conversaciones con Pedro del 2026-11-27 y del 2026-12-02.
> **Cierra:** hallazgos 4 (precargar la fuente de la guía) y 108 (la guía en línea y el favicon) de
> `docs/web/hallazgos-fudic.md`, y el CLI-23 (la fuente de la guía) de `docs/web/hallazgos-cli.md`.
> El hallazgo 3 (`href` de paquete en un `<link>`) ya se resolvió el 2026-11-28; este SDD lo usa.
>
> **Qué añade en una frase.** La fuente y el favicon dejan de vivir dentro de `@fudic/guide` y
> pasan a una carpeta de marca del proyecto que el layout enlaza; una pieza de la guía se puede
> extraer al proyecto (con la CLI o desde el editor) y la extraída gana a la del paquete; y un
> marcador `fudic:css` en el layout junta todo el CSS de documento de la página, podado, en una
> sola hoja, enlazada o en línea.

## 1. Contexto y objetivo

### 1.1. Lo que hay hoy

- **`@fudic/guide` es una caja negra.** Desde el 2026-11-27, toda app que crea la CLI depende de
  `@fudic/guide`, la guía de fudic.dev. La fuente (Inter Tight, 23 KB) y el favicon (`logo.svg`)
  viven en `node_modules`. El HTML pide `/assets/inter-tight-wght-400-600-<hash>.woff2` y un
  favicon que no aparecen en ningún sitio del proyecto.
- **El favicon solo puede venir de la guía.** Es `guide.icon` (SDD-79 §4.7). Una app que use
  `@fudic/guide` lleva el logo de Fudic. Hoy la única salida es un `<link rel="icon">` escrito en el
  `<head>` (que manda, §4.7), sin que la CLI lo diga.
- **Cambiar una pieza obliga a copiar la guía entera.** `fudic g guide` copia las 46 hojas, la
  fuente y el favicon, y el proyecto deja de recibir las mejoras de `@fudic/guide`. Quien solo
  quiere otro `input.css` u otros colores se queda con todo.
- **Dos guías en la misma cadena chocan.** Sus piezas tienen los mismos nombres y la segunda se
  descarta con `FUD0741` (`packages/vite/src/styles.ts`). Por eso `g guide` y `fudic add <guía>`
  quitan la dependencia de `@fudic/guide`.
- **La precarga de la fuente cruza paquetes.** Desde el hallazgo 3, un `href` del `<head>` escrito
  `@@scope/paquete/…` se resuelve por los `exports` del paquete, y un fichero que no existe es
  `FUD0363`. La web lo usa para precargar `@@fudic/guide/fonts/…`: la fuente es de la guía, pero
  la precarga la escribe cada layout a mano, y la early hint de la página no la lleva.
- **El CSS de documento llega en varias hojas.** La guía va en su propio `<link>`, delante de
  todo, y cada hoja del layout y de la ruta en el suyo (`planPageSheets`,
  `packages/compiler/src/emit/page-sheets.ts`). Cada una se poda por página: el build de
  fudic.dev tiene 19 `guide-*.css` distintos, así que separarlas no aporta caché compartida, solo
  más peticiones en el camino crítico y riesgo de FOUC. Y la guía no puede ir en línea.

### 1.2. Lo que decidieron las conversaciones

- La fuente y el favicon son la **marca** del proyecto, no de la guía. Se ven y se cambian en una
  carpeta del proyecto.
- En un workspace, la marca es de todo el workspace, y una app puede tener la suya.
- La guía se puede abrir **por piezas**: listar las piezas y extraer las que se quieran cambiar,
  incluidas `guide.css` y `tokens.css`. El resto sigue viniendo de `@fudic/guide`.
- Se extrae desde la CLI (con argumentos o eligiendo de una lista) y desde el editor: en la hoja
  de la guía, en una página y en un componente.
- Todo el CSS de documento de la página (la guía, la marca, las hojas del layout y de la ruta)
  se junta en **una** hoja podada, en el sitio que marca `fudic:css`; con `?inline`, en un
  `<style>`.
- El favicon y el manifest se escriben como siempre, con un `<link>` normal: no hay marcador para
  ellos. El favicon es el mismo en todas las páginas y se aprovecha de la caché.

### 1.3. El objetivo

Que `@fudic/guide` sea un punto de partida que se ve y se abre por partes, no una caja negra: la
marca está en el proyecto, cualquier pieza se puede hacer propia sin perder las demás, y el layout
decide dónde y cómo llega el CSS a la página.

## 2. Dependencias

- **SDD-79.** Qué es una guía (`guide.sheet`), qué es una pieza (§4.3: un import directo y relativo
  de `guide.sheet`), la cadena de guías (§4.2), las comprobaciones de choque (`FUD0741`) y
  `FUD1440` (un componente usa un elemento que una pieza pinta y no la adopta;
  `packages/compiler/src/emit/guide-adoption.ts`).
- **SDD-43.** `dependencyChain` (`@fudic/resolve`): la cadena de paquetes de una entrada en
  post-orden, cada paquete después de aquellos de los que depende.
- **SDD-49.** El aplanado de `@import`, la poda por página (`prunePage`) y la entrega de cada hoja
  como `<link>` o `<style>`; `FUD0852` (una hoja que ninguna página usa), que se calcula por
  fichero de origen.
- **SDD-70.** Las early hints de una ruta (`EarlyHint`, en el manifiesto de rutas).
- **SDD-73.** `css: "link"`: un `<style>` del `<head>` sale a un fichero propio.
- **SDD-84.** El nonce de los `<style>` y `<script>` que escribe el emit, y las necesidades de CSP
  que el build deja en `.fudic/csp-needs.json`.
- **SDD-88.** Toda página tiene layout: el marcador siempre tiene dónde estar.
- **`fudic:runtime`** (BUG-31): el marcador del runtime en el layout, con su variante `?inline`.
  Es el modelo de `fudic:css` (`runtimeMarkerForm`, `packages/compiler/src/emit/parts.ts`) y no
  cambia.
- **Hallazgo 3:** `@@scope/paquete/…` en un `href` del `<head>` se resuelve por los `exports` del
  paquete; `FUD0363` cuando el fichero no existe.

## 3. Interfaz pública

### 3.1. `@fudic/guide` sin marca

- Fuera `fonts/` y `logo.svg`, de la carpeta, de `files` y de `exports`. `icons/` se queda: es de
  las piezas (`select.css` lo usa).
- `tokens.css` deja de declarar los dos `@font-face`. `--guide-font-sans` sigue nombrando
  `"Inter Tight", "Inter Tight Fallback"` y termina en la fuente del sistema: sin la marca, la
  página se ve con la fuente del sistema.
- Su `fudic.json` queda `{ "kind": "lib", "globalStyles": { "base": "base.css" }, "guide": { "sheet": "guide.css" } }`.
- El README deja de hablar de la fuente y del favicon, y explica las piezas y `fudic guide eject`.
  El recorte de la fuente con fontTools pasa a la página de la marca de la documentación.

### 3.2. La marca del proyecto

`fudic new` escribe, en una app suelta:

```
src/brand/
  favicon.svg                        el logo de Fudic, para cambiarlo
  fonts.css                          los dos @font-face: Inter Tight y su fallback métrico
  fonts/inter-tight-wght-400-600.woff2
  fonts/OFL-InterTight.txt
```

y el layout los enlaza con rutas relativas, que el build ya reescribe al asset con hash:

```html
<head>
  <link rel="icon" href="../brand/favicon.svg">
  <link rel="preload" href="../brand/fonts/inter-tight-wght-400-600.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="../brand/fonts.css">
  <link rel="stylesheet" href="fudic:css?inline">
  @RenderHead()
</head>
```

`fonts.css` no sale en su propio `<link>`: el marcador lo junta con la guía (§3.6).

- Quitar la fuente es borrar `src/brand/fonts/`, `fonts.css` y sus dos líneas. Cambiar el favicon es
  cambiar el fichero.
- Los ficheros de la marca son los de `@fudic/guide` hoy, movidos: la CLI los lleva en
  `packages/cli/templates/brand/`.
- **En un workspace** (`fudic new --workspace`), la marca es la librería `libs/brand`
  (`@<scope>/brand`, `kind: "lib"`):
  - su `package.json` exporta `./favicon.svg`, `./fonts.css` y `./fonts/*`, y depende de
    `@fudic/guide`;
  - su `fudic.json` declara `"guide": { "pieces": "src/guide" }` (con la carpeta vacía y un
    `.gitkeep`): es donde el workspace extrae sus piezas (§3.5);
  - cada app y cada librería que crea la CLI depende de `@<scope>/brand`, y los layouts que crea la
    CLI la enlazan por nombre de paquete, con la sintaxis del hallazgo 3:
    `href="@@<scope>/brand/favicon.svg"`.
  - Una app que quiera otra marca enlaza la suya en su layout: el layout decide.

### 3.3. Un `href` con nombre de paquete en un `<link>`

Ya existe (hallazgo 3) y este SDD no lo cambia: en el `<head>`, `@@scope/paquete/ruta` se resuelve
por los `exports` del paquete, y un `href` relativo o de paquete que no lleva a ningún fichero es
`FUD0363`. La CLI escribe siempre una de las dos formas: relativa dentro del paquete, o por nombre
de paquete.

### 3.4. Las early hints

Las early hints de una ruta (SDD-70) llevan, en este orden:

1. **La hoja de la página**, si va enlazada: con `fudic:css`, la hoja juntada; sin marcador, cada
   hoja como hoy. Con `fudic:css?inline` no hay hoja que anunciar.
2. **Las fuentes:** cada `<link rel="preload" as="font">` del `<head>` de la página compuesta
   (layout incluido), con su `type` y su `crossorigin`:

   ```
   </assets/inter-tight-wght-400-600-1a2B3c4D.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin
   ```

3. **Los módulos**, como hoy.

El favicon, el manifest y el service worker **no** entran: los navegadores solo atienden
`preload` y `preconnect` en una `103`; el favicon se pide tarde y precargarlo compite con lo
crítico; el manifest se pide en modo CORS sin credenciales y un `preload` no coincide con esa
petición; y `preload` no tiene un `as` para un service worker.

`EarlyHint` (`@fudic/compiler`) gana dos campos opcionales, `type` y `crossorigin`, `as` admite
`'font'`, y `linkValue` los escribe.

### 3.5. Piezas extraídas

```jsonc
// fudic.json de una app o una librería
{
  "guide": { "pieces": "src/guide" }
}
```

```ts
// @fudic/config
export interface GuideConfig {
  /** The guide's entry sheet, relative to the project root: a whole guide of its own. */
  readonly sheet?: string;
  /** A folder, relative to the project root, of files that replace by name those of the guide of the chain. */
  readonly pieces?: string;
  /** The favicon. Kept for guides that still declare one; @fudic/guide does not. */
  readonly icon?: string;
}
```

- `sheet` y `pieces` se excluyen: uno de los dos. Los dos, o ninguno, es `FUD0725`.
- Una carpeta `pieces` que no existe es `FUD0740` (`name: "guide.pieces"`, `problem: "missing"`).
- Un fichero `<nombre>.css` de la carpeta sustituye, entero, al fichero con el mismo nombre de la
  guía base (§4.1): una pieza (`input.css`), `tokens.css`, `document.css`, `base.css` o el propio
  `guide.css`.
- La sustitución vale en **todos** los usos de ese fichero en el paquete de la guía: el `@import`
  de la guía y, si es una entrada de su `globalStyles`, esa entrada. `base.css` es las dos cosas:
  la extraída llega a la página y a cada componente.
- Un `guide.css` extraído es la lista de piezas: quitar un `@import` quita la pieza, y añadir un
  `@import "./mi-pieza.css"` añade una nueva, que vive en la misma carpeta.
- Un `@import` de un fichero extraído que no está en la carpeta se resuelve en la guía base: un
  `guide.css` extraído sigue importando las piezas que no se extrajeron.
- Un `url()` de un fichero extraído se resuelve desde la carpeta extraída. Por eso `eject` copia
  también lo que nombran sus `url()` relativos (`icons/arrow.svg` con `select.css`).
- Un fichero `.css` de la carpeta que no sustituye a nada ni lo importa un `guide.css` extraído es
  `FUD1590` (aviso).

### 3.6. El marcador `fudic:css`

`<link rel="stylesheet" href="fudic:css">` en el `<head>` de un layout marca dónde va el CSS de
documento de la página:

- **Qué junta.** La guía de la página (la base con sus piezas, §4.1) y todas las hojas de
  documento de la página compuesta: los `<link rel="stylesheet">` y los `<style>` del `<head>` del
  layout y de la ruta, escritos antes o después del marcador. Cada una se poda como hoy (SDD-49),
  y lo que queda se concatena en **una** hoja, en el orden de la cascada: la guía primero, luego
  las del layout y luego las de la ruta, cada grupo en el orden del documento (§4.3).
- `fudic:css`: la hoja juntada en un `<link>`, en el sitio del marcador.
- `fudic:css?inline`: la hoja juntada en un `<style>` con el nonce de la página, en el sitio del
  marcador. Cada `url()` se reescribe a la URL pública del asset, con su `base`, igual que en la
  hoja enlazada.
- **Sin marcador:** como hoy: la guía enlazada antes de las hojas del layout, y cada hoja en su
  sitio.
- Cualquier otro `href` que empiece por `fudic:css` no es un marcador: es un `href` que no lleva a
  ningún fichero (`FUD0363`), como hace `fudic:runtime`.
- Dos marcadores en la misma página compuesta (un layout dentro de otro), o un marcador en el
  `<head>` de una ruta o de un componente, son `FUD1591` (error).
- Con la hoja en línea, la página necesita el estilo en línea con nonce: el build lo apunta en
  `.fudic/csp-needs.json` como `{ "loads": "inline-style", "piece": "the page's stylesheet" }`, y
  la política lo comprueba como el resto (`FUD1545`).
- No hay marcador para el favicon ni para el manifest: se escriben con su `<link>` de siempre.

### 3.7. La CLI

| Comando | Qué hace |
|---|---|
| `fudic new` | Escribe `src/brand/` y un layout con la marca y `fudic:css?inline` |
| `fudic new --workspace` | Escribe `libs/brand` (§3.2); cada app y librería depende de `@fudic/guide` y de `@<scope>/brand` |
| `fudic guide list` | Lista las piezas de la guía del proyecto (§4.5) |
| `fudic guide eject <pieza…>` | Copia esas piezas, y lo que nombran sus `url()` relativos, a la carpeta `pieces` del proyecto; añade `"guide": { "pieces": "src/guide" }` a su `fudic.json` si no tiene `guide` |
| `fudic guide eject` | En una terminal, enseña la lista de `guide list` para elegir varias; elegir y confirmar es lo mismo que darlas por nombre |
| `fudic guide eject --all` | Todas las piezas y `guide.css`, `tokens.css`, `document.css` y `base.css` |
| `fudic g guide` | Alias de `fudic guide eject --all` |

- Los nombres de `eject` son los de `guide list`: cada pieza, y `guide`, `tokens`, `document` y
  `base`. Uno que no existe es `FUD1593` (error), y no se copia nada.
- `eject` sin nombres ni `--all` fuera de una terminal (CI, una tubería) es `FUD1595` (error):
  no hay a quién preguntar. Elegir ninguna en la lista sale con 0 sin escribir nada.
- La lista marca las piezas que el proyecto ya extrajo; elegir una de ellas es la colisión de
  abajo.
- `eject` copia el fichero que gana **hoy** para ese proyecto (§4.1): el de `@fudic/guide`, o el que
  ya extrajo una librería de la cadena.
- Un fichero que ya está en la carpeta es una colisión de la CLI, como en el resto de generadores:
  sale con 1 sin escribir nada, y `--force` lo sobrescribe. `--dry-run` enseña lo que copiaría.
- **En un workspace**, `eject` va por defecto a la librería de la cadena que declara
  `guide.pieces` (la `libs/brand` de `fudic new --workspace`). Con `--project <nombre>`, a ese
  proyecto. Sin ninguna de las dos (un workspace creado antes de este SDD), es `FUD1594` (error),
  que dice que se use `--project`.
- `eject` no toca nunca el `package.json`. `eject --all` deja `@fudic/guide` como está: la guía
  base sigue siendo la suya, y las piezas la sustituyen entera.
- `fudic add <guía>`, que instala otra guía completa (con su `guide.sheet`), sigue quitando
  `@fudic/guide`, porque dos `guide.sheet` en la cadena chocan (`FUD0741`). `g guide` deja de
  quitarla.
- `guide` entra en la ayuda general, con su propia ayuda (`fudic guide --help`).

### 3.8. Los códigos

| Código | Severidad | Cuándo |
|---|---|---|
| `FUD1590` | aviso | Un fichero de `guide.pieces` no sustituye nada ni lo importa un `guide.css` extraído |
| `FUD1591` | error | Un marcador `fudic:css` dos veces en una página, o fuera del `<head>` de un layout |
| `FUD1592` | error | Dos paquetes de la cadena, ninguno dependiente del otro, extraen el mismo fichero |
| `FUD1593` | error | `fudic guide eject` de un nombre que la guía no tiene |
| `FUD1594` | error | `fudic guide eject` en un workspace sin librería con `guide.pieces` y sin `--project` |
| `FUD1595` | error | `fudic guide eject` sin nombres ni `--all` fuera de una terminal |

### 3.9. Las acciones del editor

Tres *code actions* del language server, con el mismo motor que la CLI (§4.1, §4.6):

1. **En una hoja de la guía** (la pieza de `@fudic/guide` a la que lleva «ir a la definición», o
   la que ganó en una librería de la cadena): «Extraer `input.css` al proyecto». Hace lo mismo
   que `fudic guide eject input` para el proyecto del fichero abierto, y abre la copia. Se extrae
   el fichero entero, nunca una regla suelta (§5).
2. **En una página** (ruta o layout), sobre un elemento del markup que una pieza pinta (`<input>`):
   «Copiar los estilos de la guía para `input` a esta página». Copia las reglas de la pieza que
   ganó al `<style>` del `<head>` del fichero, y lo crea si no lo hay. Es una sobrescritura local:
   la guía sigue llegando y la página la pisa por cascada.
3. **En un componente**, sobre un nombre de `shadowrootadoptedstylesheets` (`input`): «Copiar la
   pieza `input` al componente». Quita `input` del atributo (y el atributo, si se queda vacío) y
   copia las reglas de la pieza que ganó al `<style>` del componente, delante de las suyas, que es
   donde estaba en la cascada; lo crea si no lo hay.

En las tres, lo copiado es el texto del fichero que ganó, sin `@import` (una pieza no tiene) y con
sus `url()` relativos reescritos para que sigan llevando al mismo fichero desde su sitio nuevo
(por nombre de paquete si cruzan paquetes, §5). Los tokens se copian como están (`var(--…)`): la
guía los sigue declarando.

`FUD1440` ya no salta por un elemento que el propio `<style>` del componente pinta (un selector de
tipo en el sujeto de una regla, la misma regla que `piecesForTag` aplica a las piezas): tras la
acción 3, el componente no avisa de que le falta `input`.

## 4. Comportamiento

### 4.1. Qué guía recibe una página

1. La **guía base** es la de `guide.sheet` del paquete de la cadena que la declare (hoy,
   `@fudic/guide`). Dos paquetes con `guide.sheet` en la misma cadena siguen siendo `FUD0741`.
2. Cada paquete de la cadena con `guide.pieces` sustituye ficheros de la guía base por nombre, en
   el orden de la cadena (post-orden: un paquete después de los suyos). Gana el que depende del
   otro: la app sobre la librería, la librería sobre `@fudic/guide`.
3. Dos paquetes que extraen el mismo fichero y ninguno depende del otro (dos librerías hermanas):
   no hay uno más cercano, y es `FUD1592` sobre el `fudic.json` de la app. Gana el que la cadena
   pone después, para que la página se construya igual.
4. El aplanado (SDD-49) resuelve cada `@import "./x.css"` al fichero que ganó.
5. La poda sigue igual, con los trozos adoptables que SDD-79 §4.3 define, leídos de los ficheros
   que ganaron. La entrega la decide el marcador (§3.6).
6. En una página, un nombre de pieza es **una** hoja: la de la cadena de la página. Un componente
   de una librería que adopta `button` en una página de la app recibe el `button` que extrajo la
   app, igual que la guía de documento de esa página. Fuera de la app (el banco de la librería, su
   propio build) recibe el de su cadena.

### 4.2. La fuente no se poda por estar en otra hoja

`fonts.css` declara la familia y la guía la nombra. La poda de `@font-face` (SDD-79 §4.11,
`packages/compiler/src/emit/prune.ts`) mira las familias que nombra **cualquier** hoja de documento
de la página (la guía y las hojas del layout y de la ruta), no solo la suya. Si no, `fonts.css` se
quedaría vacío. Vale con marcador y sin él: la poda es por hoja de origen en los dos casos.

### 4.3. Cómo se junta la hoja de la página

- **Qué entra.** Las hojas que hoy se podan (`deliveredSheet`): un `<link rel="stylesheet">` a un
  fichero del proyecto o de un paquete, y un `<style>` del `<head>`. Un `<link>` con `media`
  entra envuelto en `@media <su valor> { … }`. Su `?inline` propio ya no decide nada: decide el
  marcador.
- **Qué se queda aparte.** Una hoja de otro origen o de `public/` (no se poda), y un `<link>` con
  cualquier atributo además de `rel`, `href` y `media` (`title`, `disabled`, `rel="alternate
  stylesheet"`…): sale como hoy, en su sitio.
- **El orden.** La guía, luego el layout, luego la ruta; dentro de cada `<head>`, en el orden del
  documento. Es la cascada que la página tenía con las hojas separadas, salvo frente a una hoja que
  se queda aparte: esa conserva su sitio y la juntada va en el del marcador.
- **El fichero.** Con `fudic:css`, el build publica la hoja juntada como un asset con hash
  (`<ruta>-<hash>.css`). Dos rutas que juntan exactamente lo mismo comparten el fichero, porque el
  hash es del contenido.
- **Lo que se informa no cambia.** `FUD0852` y los datos de cada hoja (`SheetUse`) se siguen
  calculando por hoja de origen, antes de juntar.
- **En desarrollo** se poda como en el build (ya lo hacía antes de este SDD), así que el servidor
  sirve la misma hoja juntada. Solo una emisión sin host que pode (un render suelto, un golden)
  no junta: ahí el marcador fija el sitio y cada hoja sale en su propio elemento, en el orden de
  arriba.
- **`css: "link"`** (SDD-73) ya no saca a un fichero los `<style>` que se juntan: van en la hoja
  juntada.

### 4.4. El editor

- Las piezas extraídas se ven como cualquier hoja: completado de tokens e ir a la definición.
- `shadowrootadoptedstylesheets="input"` va a la pieza que ganó, e «ir a la definición» lleva a la
  extraída si la hay.
- `FUD1590`, `FUD1591` y `FUD1592` salen en el editor, no solo en el build.
- Las acciones de §3.9 se ofrecen solo donde hay una guía en la cadena del fichero.

### 4.5. `fudic guide list`

Una línea por fichero de la guía que recibe el proyecto, en el orden de `guide.css`:

```
piece     paints                     from
tokens    :root                      @fudic/guide
document  html, body                 @fudic/guide
base      *                          @fudic/guide
input     input                      src/guide/input.css
button    button                     @fudic/guide
…
```

- `paints` son los selectores de elemento de la pieza (SDD-79 §4.3); para `tokens`, `document` y
  `base`, lo que declaran.
- `from` es el paquete del que sale, o la ruta del fichero extraído, relativa al proyecto.
- Con `--json`, la misma lista como array de `{ name, paints, from }`.

### 4.6. Un motor, dos clientes

Qué fichero gana para un proyecto (§4.1), la lista de §4.5 y la copia de un fichero con sus
`url()` (§3.5, §3.9) son una sola implementación que usan la CLI y el language server, para que
nunca den respuestas distintas.

### 4.7. La documentación y el tutorial

- La documentación cuenta la marca (con el recorte de la fuente), `fudic guide list` y `eject`
  (con y sin nombres), las acciones del editor, el orden «gana el que depende del otro» y
  `fudic:css`. Cambian las páginas de la guía de estilos, de las hojas de la página y de la CLI
  (`new`, `generate guide`), y hay una nueva para `guide`.
- El tutorial `style-guide` se rehace: cambiar el favicon, quitar la fuente, extraer `tokens.css`
  para cambiar los colores e `input.css` para cambiar los campos.

## 5. Invariantes

- Una página recibe **una** guía: la base con sus sustituciones. Nunca dos.
- Un fichero extraído sustituye entero; nunca se mezclan reglas de dos ficheros. Lo que se copia
  a una página o a un componente no sustituye nada: se suma por cascada.
- Las piezas que no se extrajeron se siguen actualizando con `@fudic/guide`.
- Con `fudic:css`, la página entrega una sola hoja de documento (más las que §4.3 deja aparte).
- La CLI y el editor nunca escriben un `href` ni un `url()` que cruce paquetes por disco: o
  relativo dentro del paquete, o por nombre de paquete.
- Una app sin marcador ni piezas emite lo mismo que antes de este SDD, salvo la marca: la fuente y
  el favicon salen solo si su layout los enlaza.

## 6. Criterios de aceptación

1. `@fudic/guide` no tiene `fonts/`, `logo.svg` ni `@font-face`, y su `fudic.json` no tiene `icon`.
2. `fudic new my-app` deja `src/brand/` con el favicon, `fonts.css`, la fuente y su licencia, y el
   layout los enlaza con rutas relativas y lleva `fudic:css?inline`.
3. El build de esa app publica el favicon y la fuente con hash; la precarga y el `url()` de
   `fonts.css` apuntan al mismo fichero, y la ruta lleva la early hint de la fuente con
   `as=font`, `type` y `crossorigin`, y ninguna del favicon.
4. Borrando `src/brand/fonts/`, `fonts.css` y sus dos líneas, la app construye sin avisos y se ve
   con la fuente del sistema.
5. En esa app, el `@font-face` de `fonts.css` sigue en la página aunque `fonts.css` no nombre la
   familia (§4.2).
6. `fudic new shop --workspace --app web` deja `libs/brand` (que depende de `@fudic/guide` y declara
   `guide.pieces`), y el layout de `web` la enlaza con `@@<scope>/brand/…`.
7. Una app de ese workspace que enlaza su propio favicon en su layout lo publica en vez del de
   `libs/brand`.
8. `fudic guide list` en una app nueva lista las piezas de `@fudic/guide` con su origen; con
   `--json`, la misma lista.
9. `fudic guide eject input tokens` copia `input.css` y `tokens.css` a `src/guide/` y añade
   `"guide": { "pieces": "src/guide" }`. Cambiando un color de `tokens.css` y el `border` de
   `input.css`, la página y un componente que adopta `input` cambian; `button` sigue saliendo de
   `@fudic/guide`.
10. `fudic guide eject select` copia también `icons/arrow.svg`, y la flecha se sigue viendo.
11. `fudic guide eject base` cambia `base.css` en la página y en cada componente.
12. `fudic guide eject guide` y un `@import "./tag.css"` nuevo en ese `guide.css` dan una pieza
    `tag` que un componente puede adoptar; las demás piezas siguen saliendo de `@fudic/guide`.
13. Un fichero de `src/guide/` que no sustituye nada da `FUD1590`; una carpeta `pieces` que no
    existe, `FUD0740`; `sheet` y `pieces` a la vez, `FUD0725`.
14. En un workspace, `fudic guide eject input` va a `libs/brand`; con `--project web`, a la app; la
    pieza de la app gana a la de la librería. Dos librerías hermanas que extraen `input.css` dan
    `FUD1592`.
15. `fudic guide eject nope` da `FUD1593` y no copia nada; un fichero ya extraído sale con 1 sin
    `--force`; en un workspace sin librería con `guide.pieces` ni `--project`, `FUD1594`.
16. `fudic guide eject` en una terminal enseña la lista, marca las ya extraídas, y elegir `input`
    hace lo mismo que `eject input`; sin terminal, `FUD1595`.
17. `fudic guide eject --all` (y `fudic g guide`) deja todos los ficheros en el proyecto, no toca
    el `package.json`, y la página es idéntica a la de antes del `eject`.
18. Con `fudic:css` en el layout, una página con la guía, `fonts.css`, una hoja del layout y otra
    de la ruta entrega **un** `<link>` en el sitio del marcador, con lo podado de las cuatro en el
    orden de la cascada, y su early hint es esa hoja. Con `fudic:css?inline`, un `<style>` con el
    nonce, los `url()` reescritos, ninguna early hint de hoja, y `.fudic/csp-needs.json` lo apunta.
    Sin marcador, sale como hoy.
19. Un `<link media="print">` del layout entra en la hoja juntada dentro de `@media print`; uno con
    `title` y una hoja de otro origen salen aparte, en su sitio.
20. Dos marcadores, o uno en una ruta, dan `FUD1591`; `fudic:cssx` da `FUD0363`.
21. `FUD1590`, `FUD1591` y `FUD1592` salen en el editor; ir a la definición de una pieza adoptada
    lleva a la extraída.
22. En el editor, en `input.css` de `@fudic/guide`, «Extraer `input.css` al proyecto» deja el
    mismo resultado que el criterio 9 para `input`.
23. En una ruta con un `<input>`, «Copiar los estilos de la guía para `input` a esta página» crea
    el `<style>` con las reglas de la pieza que ganó; la página se ve igual y, cambiando un
    `border` en esa copia, cambia solo en esa página.
24. En un componente con `shadowrootadoptedstylesheets="input button"`, «Copiar la pieza `input`
    al componente» deja `shadowrootadoptedstylesheets="button"` y las reglas en su `<style>`; el
    componente se ve igual y no da `FUD1440`. En `select`, el `url()` de la flecha sigue llevando
    a `icons/arrow.svg`.
25. fudic.dev se construye con `@fudic/guide`, su marca en `web/libs/ui` (que ya es la librería de
    las tres apps) y `fudic:css?inline`, sin enlaces que crucen paquetes por disco ni a
    `@fudic/guide/fonts`.
26. `pnpm typecheck`, `pnpm test` y la cobertura de cada paquete tocado, en sus umbrales.

## 7. Fuera de alcance

- Mezclar reglas de una pieza extraída con la del paquete, o extraer a la guía una regla suelta.
- Avisar de que una pieza extraída, o una copia en una página o un componente, se ha quedado atrás
  respecto a una versión nueva de `@fudic/guide`.
- Marcadores para el favicon y el manifest (`fudic:favicon`, `fudic:manifest`), y generar iconos o
  un manifest: se escriben con un `<link>` normal.
- El service worker en las early hints.
- `fudic new --lib`, una librería sin workspace.
- Recortar fuentes desde la CLI: la marca trae la fuente ya recortada, y la documentación cuenta
  cómo recortar otra.
- `guide list` y `eject` desde el MCP (`fudic_generate`).
- La marca en el banco del workbench y en el host de `@fudic/testing`: sus layouts no enlazan la
  marca, y los componentes se ven con la fuente del sistema.
- Los demás tutoriales que nombran `src/guide/` o la fuente (first-app, first-component, baseline,
  observatory, lighthouse, workspace): los tutoriales están en pausa y se rehacen en su propia
  tanda. Siguen construyendo, con la fuente del sistema y sin favicon.
- Los hallazgos CLI-6, CLI-7, CLI-10 y CLI-22: van con el resto de la CLI.

## 8. Decisiones

### 8.1. Tomadas (2026-12-01)

1. **Los comandos.** `fudic guide list` / `fudic guide eject` como sustantivo nuevo, con
   `g guide` como alias de `eject --all`.
2. **La carpeta de marca.** `src/brand/` y `libs/brand`: el nombre dice qué hay dentro.
3. **El layout nuevo.** Con la guía en línea (desde el 2026-12-02, `fudic:css?inline`).
4. **`guide.icon`.** Se mantiene para las guías que lo declaren; `@fudic/guide` deja de hacerlo.
5. **El intercambio de dependencias de `aa016d77`.** `g guide` deja de quitar `@fudic/guide`: las
   piezas sustituyen y la guía base sigue haciendo falta. Solo `fudic add <guía>`, que trae otra
   guía completa, la quita.

### 8.2. De la revisión

1. **El `href` de paquete.** La primera versión pedía que `@scope/…` en un atributo no abriera una
   expresión. No se hace: decidir si `@algo/…` es un paquete o una expresión seguida de texto exige
   saber qué paquetes hay, y el parser no lo sabe (es LSP-first). Se queda `@@scope/…`, que ya
   funciona (hallazgo 3).
2. **`FUD1590` como `href` que no existe.** Era el mismo hecho que `FUD0363`, que ya lo dice. El
   rango se renumera: `FUD1590`–`FUD1595` son los de §3.8.
3. **La carpeta `pieces` del workspace.** La primera versión creaba `libs/guide` al extraer, y a la
   vez decía que `eject` no toca el `package.json`. Las piezas del workspace van a `libs/brand`, que
   ya es dependencia de todos.
4. **`eject --all` y la dependencia.** La primera versión decía que tras `--all` sobraba
   `@fudic/guide`. No sobra: las piezas sustituyen ficheros de una guía base.
5. **Quién gana entre piezas.** «El más cercano» no está definido entre dos librerías hermanas:
   gana el que depende del otro, y dos hermanas son `FUD1592`.
6. **`base.css` y los `url()`.** `base.css` es pieza y `globalStyles` a la vez, y `select.css`
   nombra `icons/arrow.svg`: §3.5 dice qué pasa con los dos.
7. **La early hint de la fuente.** El hallazgo 4 pedía la precarga y su `103`; la precarga la
   escribe el layout, y §3.4 la lleva a las early hints.
8. **La CSP de la hoja en línea.** §3.6 la apunta en las necesidades de la página.

### 8.3. Tomadas (2026-12-02)

1. **`fudic:css` sustituye a `fudic:guide`.** El marcador junta todo el CSS de documento de la
   página, no solo la guía. Juntarlo no pierde caché: cada hoja ya se poda por página.
2. **Se junta todo, también lo escrito a mano.** Un `<link>` o un `<style>` del `<head>` del layout
   o de la ruta entra en la hoja juntada. Solo se queda aparte lo que no se poda o lo que lleva
   atributos que no se pueden expresar en CSS (§4.3).
3. **Sin marcadores para el favicon ni el manifest.** Se escriben con un `<link>` normal; no hay
   un SDD aparte para generarlos.
4. **Las early hints.** La hoja enlazada, las fuentes y los módulos; ni favicon, ni manifest, ni
   service worker (§3.4).
5. **Extraer desde el editor, en este SDD.** Las tres acciones de §3.9 y `eject` con lista
   entran aquí: hay hallazgos que esperan por ellas.
6. **`FUD1440` ante un componente que pinta él mismo.** Sin este cambio, la acción 3 de §3.9
   dejaría un aviso que dice lo contrario de lo que el autor acaba de hacer.
