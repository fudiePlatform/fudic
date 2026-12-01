# SDD-89 — La guía abierta: la marca en el proyecto, piezas que se extraen y la guía en línea

> **Estado:** `Listo` (revisado el 2026-12-01).
> **Paquetes:** `@fudic/guide` · `@fudic/config` · `@fudic/compiler` · `@fudic/vite` ·
> `@fudic/cli` · `@fudic/language-server` · `@fudic/diagnostics` · `web/` · documentación y el
> tutorial `style-guide`
> **Depende de:** 42 (la hoja del proyecto adoptada), 43 (librerías y la cadena de dependencias),
> 49 (la poda por página y el aplanado de `@import`), 70 (las early hints), 73 (`css: "link"`),
> 79 (la guía generada), 84 (las cabeceras y el nonce), 88 (toda página tiene layout) — todas en
> `Hecho`. Y el cambio de la CLI del 2026-11-27 (`aa016d77`): las apps dependen de `@fudic/guide`
> en vez de copiar una guía.
> **Enmienda:** SDD-79 §4.2 (la cadena de guías: piezas que sustituyen), §4.7 (el favicon sale de la
> guía), §4.11 (la fuente sale de la guía) y §4.12 (`g guide`).
> **Rango de diagnósticos:** `FUD1590`–`FUD1599` (nuevo; usa `FUD1590`–`FUD1594`).
> **Decisiones de gramática:** ninguna.
> **Origen:** conversación con Pedro del 2026-11-27.
> **Cierra:** hallazgos 4 (precargar la fuente de la guía) y 108 (la guía en línea y el favicon) de
> `docs/web/hallazgos-fudic.md`, y el CLI-23 (la fuente de la guía) de `docs/web/hallazgos-cli.md`.
> El hallazgo 3 (`href` de paquete en un `<link>`) ya se resolvió el 2026-11-28; este SDD lo usa.
>
> **Qué añade en una frase.** La fuente y el favicon dejan de vivir dentro de `@fudic/guide` y
> pasan a una carpeta de marca del proyecto que el layout enlaza; una pieza de la guía (`input.css`,
> `tokens.css`, `guide.css`…) se puede extraer al proyecto con la CLI y la extraída gana a la del
> paquete con el mismo nombre; y el layout decide con un marcador si la guía va enlazada o en línea.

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
- **La guía siempre va enlazada.** Con `css: "inline"` (el valor por defecto), los componentes van
  en `<style type="module">`, pero la guía y las hojas del layout van en `<link>`. La guía se poda
  por página: el build de fudic.dev tiene 19 `guide-*.css` distintos, así que enlazarla no aporta
  caché compartida, solo una petición más en el camino crítico y riesgo de FOUC.

### 1.2. Lo que decidió la conversación

- La fuente y el favicon son la **marca** del proyecto, no de la guía. Se ven y se cambian en una
  carpeta del proyecto.
- En un workspace, la marca es de todo el workspace, y una app puede tener la suya.
- La guía se puede abrir **por piezas**: listar las piezas y extraer las que se quieran cambiar,
  incluidas `guide.css` y `tokens.css`. El resto sigue viniendo de `@fudic/guide`.
- La guía va en línea si el layout lo pide: cada página tiene su propia hoja.
- El favicon sigue siendo un fichero: es el mismo en todas las páginas y se aprovecha de la caché.

### 1.3. El objetivo

Que `@fudic/guide` sea un punto de partida que se ve y se abre por partes, no una caja negra: la
marca está en el proyecto, cualquier pieza se puede hacer propia sin perder las demás, y el layout
decide cómo llega la guía a la página.

## 2. Dependencias

- **SDD-79.** Qué es una guía (`guide.sheet`), qué es una pieza (§4.3: un import directo y relativo
  de `guide.sheet`), la cadena de guías (§4.2) y las comprobaciones de choque (`FUD0741`).
- **SDD-43.** `dependencyChain` (`@fudic/resolve`): la cadena de paquetes de una entrada en
  post-orden, cada paquete después de aquellos de los que depende.
- **SDD-49.** El aplanado de `@import`, la poda por página y la entrega como `<link>` o `<style>`.
- **SDD-70.** Las early hints de una ruta (`routeHints`, en el manifiesto de rutas).
- **SDD-84.** El nonce de los `<style>` y `<script>` que escribe el emit, y las necesidades de CSP
  que el build deja en `.fudic/csp-needs.json`.
- **SDD-88.** Toda página tiene layout: el marcador de la guía siempre tiene dónde estar.
- **`fudic:runtime`** (BUG-31): el marcador del runtime en el layout, con su variante `?inline`.
  Es el modelo del marcador de la guía (`runtimeMarkerForm`, `packages/compiler/src/emit/parts.ts`).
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
  <link rel="stylesheet" href="fudic:guide?inline">
  @RenderHead()
</head>
```

- Quitar la fuente es borrar `src/brand/fonts/`, `fonts.css` y sus dos líneas. Cambiar el favicon es
  cambiar el fichero.
- Los ficheros de la marca son los de `@fudic/guide` hoy, movidos: la CLI los lleva en
  `packages/cli/templates/brand/`.
- **En un workspace** (`fudic new --workspace`), la marca es la librería `libs/brand`
  (`@<scope>/brand`, `kind: "lib"`):
  - su `package.json` exporta `./favicon.svg`, `./fonts.css` y `./fonts/*`, y depende de
    `@fudic/guide`;
  - su `fudic.json` declara `"guide": { "pieces": "src/guide" }` (con la carpeta vacía y un
    `.gitkeep`): es donde el workspace extrae sus piezas (§3.6);
  - cada app y cada librería que crea la CLI depende de `@<scope>/brand`, y los layouts que crea la
    CLI la enlazan por nombre de paquete, con la sintaxis del hallazgo 3:
    `href="@@<scope>/brand/favicon.svg"`.
  - Una app que quiera otra marca enlaza la suya en su layout: el layout decide.

### 3.3. Un `href` con nombre de paquete en un `<link>`

Ya existe (hallazgo 3) y este SDD no lo cambia: en el `<head>`, `@@scope/paquete/ruta` se resuelve
por los `exports` del paquete, y un `href` relativo o de paquete que no lleva a ningún fichero es
`FUD0363`. La CLI escribe siempre una de las dos formas: relativa dentro del paquete, o por nombre
de paquete.

### 3.4. Las early hints de la fuente

Un `<link rel="preload" as="font">` del `<head>` de la página compuesta (layout incluido) entra en
las early hints de la ruta (SDD-70), detrás de las hojas y antes de los módulos, con su `type` y
su `crossorigin`:

```
</assets/inter-tight-wght-400-600-1a2B3c4D.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin
```

`EarlyHint` (`@fudic/compiler`) gana dos campos opcionales, `type` y `crossorigin`, y `linkValue`
los escribe.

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

### 3.6. El marcador de la guía

`<link rel="stylesheet" href="fudic:guide">` en el `<head>` de un layout marca dónde va la guía de
la página:

- `fudic:guide`: enlazada en un `<link>`, en ese sitio.
- `fudic:guide?inline`: en un `<style>` con el nonce de la página, en ese sitio. Cada `url()` de la
  guía se reescribe a la URL pública del asset, con su `base`, igual que en la hoja enlazada.
- Sin marcador: como hoy, enlazada y antes de las hojas del layout.
- Cualquier otro `href` que empiece por `fudic:guide` no es un marcador: es un `href` que no lleva a
  ningún fichero (`FUD0363`), como hace `fudic:runtime`.
- Dos marcadores en la misma página compuesta (un layout dentro de otro), o un marcador en el
  `<head>` de una ruta o de un componente, son `FUD1591` (error).
- Con la guía en línea, la página necesita el estilo en línea con nonce: el build lo apunta en
  `.fudic/csp-needs.json` como `{ "loads": "inline-style", "piece": "the style guide" }`, y la
  política lo comprueba como el resto (`FUD1545`).

### 3.7. La CLI

| Comando | Qué hace |
|---|---|
| `fudic new` | Escribe `src/brand/` y un layout con la marca y `fudic:guide?inline` |
| `fudic new --workspace` | Escribe `libs/brand` (§3.2); cada app y librería depende de `@fudic/guide` y de `@<scope>/brand` |
| `fudic guide list` | Lista las piezas de la guía del proyecto (§4.4) |
| `fudic guide eject <pieza…>` | Copia esas piezas, y lo que nombran sus `url()` relativos, a la carpeta `pieces` del proyecto; añade `"guide": { "pieces": "src/guide" }` a su `fudic.json` si no tiene `guide` |
| `fudic guide eject --all` | Todas las piezas y `guide.css`, `tokens.css`, `document.css` y `base.css` |
| `fudic g guide` | Alias de `fudic guide eject --all` |

- Los nombres de `eject` son los de `guide list`: cada pieza, y `guide`, `tokens`, `document` y
  `base`. Uno que no existe es `FUD1593` (error), y no se copia nada.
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
| `FUD1591` | error | Un marcador `fudic:guide` dos veces en una página, o fuera del `<head>` de un layout |
| `FUD1592` | error | Dos paquetes de la cadena, ninguno dependiente del otro, extraen el mismo fichero |
| `FUD1593` | error | `fudic guide eject` de un nombre que la guía no tiene |
| `FUD1594` | error | `fudic guide eject` en un workspace sin librería con `guide.pieces` y sin `--project` |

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
5. La poda y la entrega siguen igual: una hoja por página, con los trozos adoptables que SDD-79
   §4.3 define, leídos de los ficheros que ganaron.

### 4.2. La fuente no se poda por estar en otra hoja

`fonts.css` declara la familia y la guía la nombra. La poda de `@font-face` (SDD-79 §4.11,
`packages/compiler/src/emit/prune.ts`) mira las familias que nombra **cualquier** hoja de documento
de la página (la guía y las hojas del layout), no solo la suya. Si no, `fonts.css` se quedaría
vacío.

### 4.3. El editor

- Las piezas extraídas se ven como cualquier hoja: completado de tokens e ir a la definición.
- `shadowrootadoptedstylesheets="input"` va a la pieza que ganó, e «ir a la definición» lleva a la
  extraída si la hay.
- `FUD1590`, `FUD1591` y `FUD1592` salen en el editor, no solo en el build.

### 4.4. `fudic guide list`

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

### 4.5. La documentación y el tutorial

- La documentación cuenta la marca (con el recorte de la fuente), `fudic guide list` y `eject`, el
  orden «gana el que depende del otro» y el marcador. Cambian las páginas de la guía de estilos y
  las de la CLI (`new`, `generate guide`), y hay una nueva para `guide`.
- El tutorial `style-guide` se rehace: cambiar el favicon, quitar la fuente, extraer `tokens.css`
  para cambiar los colores e `input.css` para cambiar los campos.

## 5. Invariantes

- Una página recibe **una** guía: la base con sus sustituciones. Nunca dos.
- Un fichero extraído sustituye entero; nunca se mezclan reglas de dos ficheros.
- Las piezas que no se extrajeron se siguen actualizando con `@fudic/guide`.
- La CLI nunca escribe un `href` que cruce paquetes por disco: o relativo dentro del paquete, o por
  nombre de paquete.
- Una app sin marcador ni piezas emite lo mismo que antes de este SDD, salvo la marca: la fuente y
  el favicon salen solo si su layout los enlaza.

## 6. Criterios de aceptación

1. `@fudic/guide` no tiene `fonts/`, `logo.svg` ni `@font-face`, y su `fudic.json` no tiene `icon`.
2. `fudic new my-app` deja `src/brand/` con el favicon, `fonts.css`, la fuente y su licencia, y el
   layout los enlaza con rutas relativas y lleva `fudic:guide?inline`.
3. El build de esa app publica el favicon y la fuente con hash; la precarga y el `url()` de
   `fonts.css` apuntan al mismo fichero, y la ruta lleva la early hint de la fuente con
   `as=font`, `type` y `crossorigin`.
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
16. `fudic guide eject --all` (y `fudic g guide`) deja todos los ficheros en el proyecto, no toca
    el `package.json`, y la página es idéntica a la de antes del `eject`.
17. `fudic:guide?inline` en el layout pone la guía en un `<style>` con el nonce, con sus `url()`
    reescritos, y `.fudic/csp-needs.json` lo apunta; `fudic:guide` la enlaza en su sitio; sin
    marcador, sale como hoy. Dos marcadores, o uno en una ruta, dan `FUD1591`.
18. `FUD1590`, `FUD1591` y `FUD1592` salen en el editor; ir a la definición de una pieza adoptada
    lleva a la extraída.
19. fudic.dev se construye con `@fudic/guide`, su marca en `web/libs/ui` (que ya es la librería de
    las tres apps) y la guía en línea, sin enlaces que crucen paquetes por disco ni a
    `@fudic/guide/fonts`.
20. `pnpm typecheck`, `pnpm test` y la cobertura de cada paquete tocado, en sus umbrales.

## 7. Fuera de alcance

- Mezclar reglas de una pieza extraída con la del paquete.
- Avisar de que una pieza extraída se ha quedado atrás respecto a una versión nueva de
  `@fudic/guide`.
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
3. **El layout nuevo.** Con `fudic:guide?inline`.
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
   rango se renumera: `FUD1590`–`FUD1594` son los de §3.8.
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
8. **La CSP de la guía en línea.** §3.6 la apunta en las necesidades de la página.
