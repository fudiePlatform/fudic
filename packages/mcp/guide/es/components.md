# components

Cómo escribir un componente `.fud`: el fichero, sus props y su estado, el uso de otros componentes, los eventos, las llamadas al servidor y los hábitos de React que no aplican.

## Créalo, nunca lo escribas desde cero

Llama a `fudic_generate { kind: "component", name: "card" }`. El prefijo del proyecto convierte el nombre en el tag (`app-card`; un nombre con guion se mantiene entero) y escribe cuatro ficheros en `src/components/app-card/`: `app-card.fud`, `app-card.test.ts`, `app-card.fudspec` y `app-card.fixture.ts`. Pasan tal como se generan. El `.fud` empieza como un `<style>` vacío y el tag alrededor de un template vacío; tú lo rellenas. Cuando añadas una prop obligatoria, dale un valor en `base` del `.fixture.ts` (`base: { title: "Card" }`), o el fixture deja de pasar la comprobación de tipos.

## La forma del fichero, en este orden

1. `<link rel="component" href="…">` por cada componente que usa, y `<link rel="server" href="./app-card.fudapi">` si llama al servidor.
2. Un bloque `@code { }` (un segundo es `FUD0154`). TypeScript.
3. `<head><style>…</style></head>`: un `<style>` (`FUD0159`), con scope al componente. Opcional.
4. El propio tag del componente envolviendo exactamente un `<template shadowrootmode="open">` (`FUD0156`, `FUD0157`). Todo lo que renderiza va dentro del template.
5. Declaraciones `@snippet name(args) { … }`, si las hay: markup reutilizable de este fichero, que se llama con `@render name(…)`.

Fuera de orden es `FUD0155`. Un componente puede no tener `@code` ni `<head>`.

```fud path=src/components/app-card/app-card.fud
@code {
  /**
   * A card. Its title comes through slot="title": a page writes its heading there, at the level
   * it needs, since headings are the page's (FUD1445). An element with slot="meta" goes beside
   * it; what is written between its tags fills the body, which folds with a button.
   */
  const { variant = "default" } = props<{
    /** "highlight" draws the card with a strong border. */
    variant?: "default" | "highlight";
  }>();

  import { signal } from "@fudic/core";

  const open = signal(true);

  function toggle() {
    open.set(!open());
  }
}

<head>
  <style>
    :host { display: block; }
    .card { border: 1px solid #ddd; border-radius: 8px; padding: 1rem; }
    .card.highlight { border-color: #1a73e8; }
    ::slotted([slot="meta"]) { font-size: 0.8rem; }
  </style>
</head>

<app-card>
  <template shadowrootmode="open">
    <article class="card" class:highlight=@(variant === "highlight")>
      <header>
        <slot name="title"></slot>
        <slot name="meta"></slot>
      </header>
      @if (open()) {
        <div class="body"><slot></slot></div>
      }
      <button type="button" @click=@toggle>
        @render label(@open(), "the summary")
      </button>
    </article>
  </template>
</app-card>

@snippet label(isOpen: boolean, what: string) {
  @if (isOpen) { Fold @what } else { Unfold @what }
}
```

Estilos: `:host` es el propio tag del componente, `:host(:empty)` y similares funcionan, `::slotted(sel)` da estilo a lo que la página puso en un slot. Un `class:` o un `style:` en el propio tag del componente es `FUD0720`: ponlo en un elemento dentro del template, o da al host un atributo (`data-block=@(block ? "" : undefined)`) y dale estilo con `:host([data-block])`. Los tokens y el CSS que acepta fudic: tema `html-css`. Expresiones, `@if`, `@foreach`, `@render`: tema `view`. Tests y criterios: tema `testing`; después de cada escritura, `fudic_check`.

## Props

- **Una sola llamada a `props<T>()`**, desestructurada: `const { title, variant = "default" } = props<{ … }>()`. La vista lee los nombres desestructurados (`@title`), nunca `props.x`.
- **Obligatoria** = una clave sin `?`. No pasarla es un error de TypeScript en el tag. Una prop desconocida es `TS2561`.
- **Opcional** = `?`. Su **valor por defecto** va en la desestructuración, y solo las props opcionales lo admiten. Una prop de valor sigue al padre: `.count=@n()` con un signal `n` repinta el hijo cuando `n` cambia.
- **JSDoc**: el primer `/** … */` del `@code` documenta el componente; un `/** … */` en cada clave de `T` documenta la prop. `fudic_describe` y el editor los muestran, y `fudic_status` cuenta lo que está documentado.
- **Rest**: `const { label, ...rest } = props<{ label: string; placeholder?: string; required?: boolean }>()` reúne las claves no nombradas; `<input ...rest>` las escribe como atributos. `T` debe ser un literal o un tipo declarado en el mismo `@code`.
- **Una prop signal**: `value: Signal<number>` (tipo de `@fudic/core`) recibe el propio signal del padre, de modo que el hijo puede leerlo, derivarlo y escribirlo. El padre pasa el nombre a secas: `.value=@count` (cualquier otra cosa es `FUD0200`).
- **Una prop callback**: `onPick: (option: string) => void`. El padre pasa el nombre a secas de una función de su `@code` (`.onPick=@chosen`, si no `FUD0201`), y el hijo debe llamarla desde un handler (`FUD0202` en caso contrario). Este es el camino de vuelta hacia un único padre.

## El estado y lo que puede hacer `@code`

`@code` es código de navegador. No hay región `@server` / `@client` (`FUD1110`): el servidor evalúa solo lo que lee la vista.

- `signal(v)`: lectura `n()`, escritura `n.set(v)`. `computed(() => expr)`: derivado y de solo lectura.
- `effect(fn)` se vuelve a ejecutar cuando cambia cualquier cosa que haya leído. `effect(fn, [a, () => user().id])` se vuelve a ejecutar solo cuando cambia una de esas fuentes, y nada más de lo que lee el cuerpo cuenta; `[]` se ejecuta una vez. Pasa fuentes, no valores: `[count()]` es un error de tipos. Una función devuelta es la limpieza, que se ejecuta antes de la siguiente ejecución y al eliminarlo.
- Los effects y tasks creados mientras se ejecuta `@code` se destruyen con el componente (el compilador envuelve el bloque en `owned`; nunca lo llames tú). Uno creado dentro de un handler vive tanto como la página.
- Lo que lee la vista debe ser algo que el servidor pueda evaluar: props, `signal(v)`, `computed(() => e)` cuyo `e` siga las reglas de la vista, un `const` de datos planos. Cualquier otra cosa que lea es `FUD1150`. La vista no llama a nada salvo lecturas reactivas (`FUD1140`).
- `now()` solo como inicializador completo de un signal: `signal(now())` (`FUD0912`).
- Los handlers y los cuerpos de los effects son TypeScript normal: APIs del DOM, `await`, lo que sea. Los nombres que empiezan por `$` están reservados (`FUD0290`).
- El código que se ejecuta en un momento de la vida del componente —al hidratarse, cada vez que entra en la página, al destruirse— va en un hook del ciclo de vida: `afterHydrate(fn)`, `onConnect(fn)`… Ver Ciclo de vida.

## Usar otro componente

Enlázalo y luego escribe su tag. Un tag sin link es `FUD0191`; un link que nunca se usa es `FUD0721`. Antes de usar uno, llama a `fudic_describe { name: "app-card" }` para ver sus props, slots y eventos en lugar de abrir su fichero.

```fud path=src/components/app-badge/app-badge.fud
@code {
  /** A small rounded label. Its text is what is written between the tags. */
  const { tone = "neutral" } = props<{
    /** The colour: "neutral" grey or "success" green. */
    tone?: "neutral" | "success";
  }>();
}

<head>
  <style>
    .badge { padding: 0.15rem 0.5rem; border-radius: 999px; background: #f3f3f3; }
    .badge.success { background: #e6f4ea; }
  </style>
</head>

<app-badge>
  <template shadowrootmode="open">
    <span class="badge" class:success=@(tone === "success")><slot></slot></span>
  </template>
</app-badge>
```

```fud path=src/components/app-feed/app-feed.fud
<link rel="component" href="../app-card/app-card.fud">
<link rel="component" href="../app-badge/app-badge.fud">

@code {
  /** The list of posts, one card each, the featured ones highlighted. */
  type Post = { id: string; title: string; tag: string; summary: string; featured: boolean };

  const { posts = [] } = props<{
    /** The posts to show, in order. */
    posts?: readonly Post[];
  }>();
}

<app-feed>
  <template shadowrootmode="open">
    @foreach (const post of posts) key (post.id) {
      <app-card .variant=@(post.featured ? "highlight" : "default")>
        <strong slot="title">@post.title</strong>
        <app-badge slot="meta" .tone=@(post.featured ? "success" : "neutral")>@post.tag</app-badge>
        @post.summary
      </app-card>
    } @empty {
      <p>No posts yet.</p>
    }
  </template>
</app-feed>
```

`app-feed` es un componente, así que sus tarjetas reciben el título como texto: un encabezado ahí es `FUD1445`, porque los encabezados son de la página. Una página que lista los posts escribe en su lugar `<h2 slot="title">`, al nivel que necesite.

- **`.prop=` pasa una prop**: `.title="Hello"` (un string), `.count=3`, `.open=true`, `.title=@post.title`, `.variant=@(expr)`. Es la única forma de pasar una prop.
- **Un atributo normal es HTML** en el host: `id`, `class`, `role`, `data-*`, `aria-*`. `tone="info"` en un componente es un error de TypeScript, no una prop.
- **`class:name=@cond`** activa o desactiva una clase del `<style>` de este fichero en el tag del hijo o en cualquier elemento.
- **`@event=@handler`** escucha en ese elemento (ver Eventos).
- **Slots**: el hijo declara `<slot></slot>` (por defecto) y `<slot name="meta"></slot>`; el padre escribe contenido entre los tags, y `slot="meta"` en un elemento lo envía al slot con nombre. Un `<slot>` puede contener contenido de fallback.
- **Spread**: `...post` pasa una prop por cada clave que declara el hijo, leída de `post`; las claves de más se ignoran, una clave opcional que falta toma su valor por defecto. Un `.prop` en el mismo tag gana su clave. Tras los puntos solo va un nombre o una ruta (`FUD0991`); no en el propio tag ni en el template del componente (`FUD0992`).
- **`control=@form.field`** en un componente form-associated llega a su prop `ctrl` (ver Formularios).

## Eventos

Un handler, en cualquier elemento, es una referencia (`@click=@save`: `save` recibe el evento DOM), una llamada (`@click=@remove(item.id)`, `@keydown=@onKey($event, item.id)`: los argumentos que escribes, siendo `$event` el evento) o una lambda (`@click=@(() => count.set(0))`). Cualquier otra cosa es `FUD0291`; `onclick="…"` es `FUD0909`.

`ref="@field"` asigna el elemento a una variable que declaras, `let field: HTMLInputElement | null = null;`: `null` hasta que se renderiza y mientras un `@if` lo oculta. Un único identificador (`FUD0094`), nunca dentro de un bucle (`FUD0192`). Úsalo desde handlers y effects (`app-search` en `components#calling-the-server`).

**`emit(name, detail)`** de `@fudic/dom` anuncia un evento desde el componente; burbujea fuera del shadow root hasta la página. **`bus:name=@handler`** en cualquier elemento de cualquier componente lo recibe, con el detail como argumento, tipado por el parámetro del receptor: `emit("picked", 5)` cuando un receptor recibe un `string` se subraya en el `emit`. Todos los receptores de la página lo oyen; para un único padre, usa una prop callback.

**Eventos dentro de un bucle: delega.** Un `@event` dentro de `@foreach` añade un listener por fila (`FUD1380`, un warning). Pon el handler en un elemento fuera del bucle, pásale la fila por su nombre en el bucle, y marca el elemento de la fila con `delegate:name="click"` (los eventos a los que sirve, separados por espacios; sin valor los sirve todos). La fila llega tipada, también dentro de un argumento (`@remove(p.id, p.name)`). `$p` es `FUD1383`; un marcador que ningún handler lee para ese evento es `FUD1381`; fuera de un bucle, `FUD0663`.

**`$value`: el valor del control, tipado.** Como `$event`, solo existe en los argumentos de la llamada de un handler, y es el valor del control del que vino el evento: `<input type="checkbox" @change=@activate($value)>` le da a `activate` un `boolean`, `<input type="search" @input=@search($value)>` un `string`. Un `number` da `number | null` (vacío es `null`), un `range` `number`, un `file` `File | null` (con `multiple`, `readonly File[]`), un `<select multiple>` `string[]`, cualquier otro campo `string`. Delegado, lee el elemento marcado `delegate:<fila>` que sirve al handler, nunca el `target`: `<tbody @change=@activate(p, $value)>` con la casilla marcada `delegate:p="change"`. En un elemento sin valor (`<div>`, `<button>`, un tag de componente), en `bus:` o en `@fudic:*` es `FUD1462`; con `type=@expr`, `FUD1463`; marcas de tipos distintos para un handler, `FUD1464`.

**Dos botones con el mismo evento en una fila: pon nombre a los handlers.** `<tbody @click.remove=@remove(p) @click.view=@view(p)>` y, en la fila, `<button delegate:p="click.remove">` y `<button delegate:p="click.view">`. El evento es lo de antes del `.`, el nombre lo de después (`[a-z][a-z0-9-]*`, si no `FUD1465`). Un handler con nombre solo existe delegado (`FUD1466` si no lee ninguna fila), una marca con nombre solo la lee el handler de ese nombre, y una sin nombre nunca un handler con nombre: el `click` de *View* nunca llega a *Remove*. Un listener por handler en el padre, tenga las filas que tenga.

**Los eventos de un formulario salen del componente.** `fudic:result` y `fudic:error` cruzan el shadow root, así que el host de un componente oye lo que anuncian sus formularios: `<user-form @fudic:result=@added @fudic:error=@failed>`. El dato va tipado por lo que devuelven los `form:=@fn` del componente (`-> Person` da `added(person: Person)`), sumando lo que anuncian los componentes que usa; en un componente sin formularios el handler es un error. Un status que el formulario se queda (`catches`) se queda en el formulario y no se anuncia. Un `fudic:error` que nadie recoge lleva a la página de error de su status.

```fud path=src/components/app-choice/app-choice.fud
@code {
  /** A row of buttons, one per option. Picking one calls `onPick` and announces `picked`. */
  const { options = [], onPick } = props<{
    /** The texts of the buttons, in order. */
    options?: readonly string[];
    /** Called with the option the user picked. */
    onPick: (option: string) => void;
  }>();

  import { emit } from "@fudic/dom";

  function pick(option: string) {
    onPick(option);
    emit("picked", option);
  }
}

<app-choice>
  <template shadowrootmode="open">
    <div @click=@pick(option)>
      @foreach (const option of options) key (option) {
        <button type="button" delegate:option="click">@option</button>
      }
    </div>
  </template>
</app-choice>
```

```fud path=src/components/app-survey/app-survey.fud
<link rel="component" href="../app-choice/app-choice.fud">

@code {
  /** Asks one question and shows the answer. */
  import { signal } from "@fudic/core";

  const options = ["Yes", "No", "Later"];
  const answer = signal("");

  function chosen(option: string) {
    answer.set(option);
  }
}

<app-survey>
  <template shadowrootmode="open">
    <app-choice .options=@options .onPick=@chosen></app-choice>
    <p role="status">@answer()</p>
  </template>
</app-survey>
```

Cualquier otro componente de la página oye el mismo `emit` con `<p bus:picked=@heard>Last: @last()</p>` y `function heard(option: string) { last.set(option); }`.

## Llamar al servidor

Las funciones de servidor de un componente viven en un `.fudapi` junto a él: `fudic_generate { kind: "api", name: "src/components/app-search" }` lo escribe, junto con su handler en `src/server` y el `<link rel="server">`. Cómo declarar funciones: tema `fudapi`. En `@code` las funciones están en ámbito por su nombre; envuélvelas en `task` de `@fudic/core`:

- `task(fn)` llama solo en `run(args)`; `task(fn, () => ({ q: text() }), { initial: [] })` llama en cada cambio de lo que lee la fuente, nunca al crearse. Pasa la función, no una llamada.
- Un GET se ejecuta como `latest` (una llamada nueva aborta la que está en curso); POST, PUT, PATCH, DELETE como `queue` (una detrás de otra, en orden).
- Lee en la vista o en el código: `value()` (la última respuesta, o `initial`), `pending()`, `state()` (`"idle"`, `"pending"`, `"done"`, `"failed"`, `"cancelled"`), `error()`, `message()` (el mensaje del error, o `""`). `cancel()` aborta la llamada en curso.
- `run(args)` nunca rechaza: `const saved = await save.run({ id: p.id, active }); if (saved.ok) { … saved.value … }`. `ok: false` es `status: "failed"` (con `error`) o `"cancelled"`.
- En el servidor una task nunca llama: los primeros datos vienen de la página (tema `pages`) o de una prop.

```fudapi path=src/components/app-search/app-search.fudapi
# The server functions of the component: their handlers are in src/server/components/app-search/app-search.ts.
get search
  q  str
  -> Hit[]

type Hit
  id    i32
  name  str
```

```ts path=src/server/components/app-search/app-search.ts
import { search } from 'fudic:components/app-search/app-search';

search.handle((ctx) => [{ id: 1, name: ctx.args.q }]);
```

```fud path=src/components/app-search/app-search.fud
<link rel="server" href="./app-search.fudapi">

@code {
  /** A search box that lists the matching names as the user types. */
  import { effect, signal, task } from "@fudic/core";

  let field: HTMLInputElement | null = null;
  const text = signal("");
  const found = task(search, () => ({ q: text() }), { initial: [] });

  effect(() => {
    sessionStorage.setItem("app-search", text());
  }, [text]);

  function typed(e: Event) {
    text.set((e.target as HTMLInputElement).value);
  }

  function clear() {
    text.set("");
    field?.focus();
  }
}

<app-search>
  <template shadowrootmode="open">
    <input type="search" aria-label="Name" ref="@field" value=@text() @input=@typed>
    <button type="button" @click=@clear>Clear</button>
    @if (found.pending()) { <span role="status">Searching…</span> }
    @if (found.message() !== "") { <p role="alert">@found.message()</p> }
    <ul>
      @foreach (const hit of found.value()) key (hit.id) {
        <li>@hit.name</li>
      }
    </ul>
  </template>
</app-search>
```

**Ficheros.** Un campo `file` de un formulario se liga a `<input type="file" control=@photoForm.photo>`, un `file[]` a uno con `multiple` (`FUD1484` / `FUD1485` si no casan; un input de fichero sobre un campo que no es fichero es `FUD1486`). El compilador escribe su `accept` con la regla del campo. `photoForm.photo.set(file)` pone un fichero desde código, como hace una zona de soltar. Mientras `form:=` envía, `photoForm.$progress()` es `{ loaded, total, phase }` (`"up"` y luego `"down"`) y `null` el resto del tiempo, para un `<progress>`; `photoForm.$cancel()` corta el envío. Un `task` tiene el mismo `progress()`, y `cancel()`. Declarar ficheros, y un componente que sube uno: topic `fudapi`.

## Formularios: un control form-associated

Los formularios se declaran en un `.fudapi` (`fudic_generate { kind: "form" }`); el autor de un componente solo necesita esto. El control importa `@fudic/forms`: un proyecto que todavía no tiene ningún formulario lo añade antes con `fudic_add { module: "forms" }`. Un componente que es un control de formulario marca su template con `formassociated`, conecta las labels con su elemento interno mediante `shadowrootreferencetarget="<id>"` (un id estático de ese template, `FUD0605`), declara una prop `ctrl: Control<…>` y la enlaza con `control=@ctrl`:

```fud path=src/components/app-input/app-input.fud
@code {
  /** A text field a form binds with control=. */
  import type { Control } from "@fudic/forms";

  const { ctrl, type } = props<{
    /** The form control the page binds. */
    ctrl: Control<unknown>;
    /** The input type: text, email, number… */
    type?: string;
  }>();
}

<app-input>
  <template shadowrootmode="open" formassociated shadowrootreferencetarget="field">
    <input id="field" type=@type control=@ctrl>
  </template>
</app-input>
```

La página escribe su propia label y su marcador de error como para un input nativo: `<label for="email">Email</label>`, `<app-input id="email" .type="email" control=@signup.email></app-input>`, `<small error=@signup.email></small>`. Una `<label>` dentro de un shadow root no puede apuntar fuera de él.

**Un botón que envía el formulario de la página.** Un `<button type="submit">` dentro de un shadow root no envía ningún `<form>` de fuera: el shadow root es un árbol aparte, y `formassociated` es solo para un control con valor. Busca el formulario desde el host (`components#lifecycle`) y llama a `requestSubmit()`, que valida y lanza `submit` como un botón nativo:

```fud path=src/components/app-submit/app-submit.fud
@code {
  /** A button that sends the form of the page it is in. */
  let form: HTMLFormElement | null = null;

  onConnect((host) => {
    form = host.closest("form");
  });

  function send() {
    form?.requestSubmit();
  }
}

<app-submit>
  <template shadowrootmode="open">
    <button type="button" @click=@send><slot></slot></button>
  </template>
</app-submit>
```

La página escribe `<form …><app-submit>Enviar</app-submit></form>`. Un `<button type="submit">` nativo en la página no necesita nada de esto.

## Ciclo de vida

Siete funciones de `@code`, que no se importan, como `props`. Cada una recibe una función que recibe `host`, el elemento del propio componente, y se ejecuta en su momento. Se llaman como sentencias en el nivel superior de `@code`: dentro de una función, un handler, un `if`, un bucle o la vista es `FUD1560`; una declaración o un import con uno de estos nombres es `FUD1562`. Llamar a una varias veces añade funciones, que se ejecutan en el orden en que se escribieron.

| Hook | Se ejecuta | Su función puede devolver |
|---|---|---|
| `beforeHydrate(fn)` | pintado por el servidor: antes de adoptarlo (los `ref` aún valen `null`) | — |
| `afterHydrate(fn)` | después de adoptar y enganchar | su limpieza, que se ejecuta al destruirse el componente |
| `beforeCreate(fn)` | creado en el navegador por un bloque del padre: el shadow root está abierto y vacío | — |
| `afterCreate(fn)` | después de crear y enganchar | su limpieza, que se ejecuta al destruirse el componente |
| `onConnect(fn)` | cada vez que entra en el documento | su limpieza, que se ejecuta en la siguiente desconexión |
| `onDisconnect(fn)` | cada vez que sale del documento | — |
| `onDispose(fn)` | una vez, al destruirse (los `ref` siguen valiendo) | — |

El orden: hidratado, `@code` → `beforeHydrate` → `afterHydrate` → `onConnect`; creado, `@code` → `beforeCreate` → `afterCreate` → `onConnect` cuando el padre lo inserta. Quitado: `onDisconnect` en el acto, y en la microtarea siguiente `onDispose` y las limpiezas de `afterHydrate` / `afterCreate`. Un `@foreach` con clave que reordena sus filas ejecuta `onDisconnect` y `onConnect`, nunca `onDispose`: lo que depende de estar en la página va en `onConnect`, lo que dura toda la vida en `afterHydrate` / `onDispose`. Un hijo se hidrata antes que su padre, así que su `afterHydrate` va primero. `beforeHydrate`, `afterHydrate` u `onConnect` hacen que un componente se hidrate al cargar la página, como un `effect` de nivel superior; uno con solo `onDisconnect` / `onDispose` se hidrata con su primer gesto, como siempre. Un hook que lanza se reporta y los demás se ejecutan igual. El servidor nunca los ejecuta.

```fud path=src/components/app-size/app-size.fud
@code {
  /** Its own width, kept up to date while it is in the page. */
  import { signal } from "@fudic/core";

  const width = signal(0);

  onConnect((host) => {
    const ro = new ResizeObserver(() => width.set(host.clientWidth));
    ro.observe(host);
    return () => ro.disconnect();
  });

  onDispose(() => {
    sessionStorage.removeItem("app-size");
  });
}

<app-size>
  <template shadowrootmode="open">
    <output>@width() px</output>
  </template>
</app-size>
```

```fud broken=FUD1560 path=src/components/app-late/app-late.fud
@code {
  function start() {
    onConnect(() => {
      console.log("connected");
    });
  }
}

<app-late>
  <template shadowrootmode="open">
    <button type="button" @click=@start>Start</button>
  </template>
</app-late>
```

## Reflejar una prop en el host

Escribe un atributo con una expresión en el propio tag del componente, y dale estilo al host por él:

```fud path=src/components/app-tile/app-tile.fud
@code {
  /** A tile; "highlight" draws a gold border. */
  const { variant = "default" } = props<{
    /** How the tile is drawn. */
    variant?: "default" | "highlight";
  }>();
}

<head>
  <style>
    :host { display: block; border: 1px solid #ddd; }
    :host([variant="highlight"]) { border-color: gold; }
  </style>
</head>

<app-tile variant=@variant>
  <template shadowrootmode="open">
    <slot></slot>
  </template>
</app-tile>
```

Un `string`, `number` o `bigint` se escribe como `String(v)`; `true` escribe el atributo vacío; `false`, `null` y `undefined` lo quitan. Cualquier otra cosa es un error de tipos. Lo escribe el servidor, se conserva al hidratar, se reescribe cuando cambia la prop y se escribe cuando el componente se crea en el navegador. El nombre lo eliges tú, y un atributo nativo conserva su efecto: `title` pone un tooltip en todo el componente, y `hidden`, `id`, `lang`, `dir` o `role` cambian cómo se comporta el host. Para una variante de estilo, usa un nombre propio (`variant`) o un `data-*`.

## En lugar de… (hábitos de React)

Lo que escribe un hábito de React, lo que fudic acepta en su lugar y el código que da el hábito.

| En lugar de… | Escribe | Código |
|---|---|---|
| `className="card"` | `class="card"`; una que cambia, `class:active=@on` | `FUD1160` |
| `htmlFor="email"` | `for="email"` | `FUD1160` |
| `onClick={save}` | `@click=@save` | `FUD0909` + `FUD1161` |
| `value={name}`, `title={x}` | `.value=@name` (propiedad), `title=@x` (atributo) | `FUD1161` |
| `onclick="save()"` | `@click=@save` | `FUD0909` |
| `{open && <p>…</p>}` | `@if (open) { <p>…</p> }` | `FUD1162` |
| `{items.map(i => <li>…</li>)}` | `@foreach (const i of items) key (i.id) { <li>…</li> }` | `FUD1162` |
| `key={i.id}` en la fila | `key (i.id)` tras la cabecera del bucle | `FUD0540` si falta |
| `props.title` | `const { title } = props<…>()`, y luego `@title` | `FUD0907` |
| `children` | `<slot></slot>`, y `<slot name="x">` para más | `FUD0907` |
| `import Card from "./Card"` | `<link rel="component" href="…">`, y luego `<app-card>` | `FUD0191` |
| `<Card {...item} />` | `<app-card ...item></app-card>` | — |
| `useState(0)`, `setN(n + 1)` | `const n = signal(0)`, `n.set(n() + 1)` | — |
| `useMemo(() => …, [a])` | `computed(() => …)` | — |
| `useEffect(fn, [a])` | `effect(fn, [a])`: fuentes, no valores | — |
| `useRef(null)` | `let el: HTMLElement \| null = null` y `ref="@el"` | — |
| prop `onChange` | una prop callback `.onChange=@fn`, o `emit` + `bus:` | — |
| `fetch` en un effect | una función de servidor en el `.fudapi`, llamada a través de `task` | — |
| `@if (name)` por truthiness | `@if (name !== "")` | `FUD1151` |
| `.innerHTML=@html` | renderiza el contenido con el template | `FUD0916` |
| `useEffect(fn, [])` para ejecutar una vez tras el primer pintado | `afterHydrate(fn)` (y `afterCreate(fn)` para uno creado en el navegador) | — |
| la limpieza de `useEffect` al desmontar | `onDispose(fn)`, o devolver la limpieza desde `afterHydrate` | — |
| `connectedCallback()` / `disconnectedCallback()` en una clase | `onConnect(fn)` / `onDisconnect(fn)` en `@code` | — |
| `useEffect` / `useLayoutEffect` dentro de una función o un handler | el hook en el nivel superior de `@code` | `FUD1560` |
| `window.addEventListener('beforeunload', …)` / `'unload'` | `onDisconnect(fn)` en el `@code` de la ruta | — |
| `reflect: true` en una propiedad | un atributo con una expresión en el tag de identidad: `<app-card variant=@variant>` | — |

```fud broken=FUD1162 path=src/components/app-tags/app-tags.fud
@code {
  const { tags = [] } = props<{ tags?: readonly string[] }>();
}

<app-tags>
  <template shadowrootmode="open">
    <ul>{tags.map(t => <li>{t}</li>)}</ul>
  </template>
</app-tags>
```

```fud broken=FUD1562 path=src/components/app-ping/app-ping.fud
@code {
  const onConnect = () => console.log("in");
}

<app-ping>
  <template shadowrootmode="open">
    <p>ping</p>
  </template>
</app-ping>
```

## En lugar de… (hábitos de Razor y Blazor)

Las plantillas usan la sintaxis de Razor con TypeScript dentro: lo que se lee igual funciona
igual, y donde fudic se aparta, el hábito es un diagnóstico.

| En lugar de… | Escribe | Código |
|---|---|---|
| `@foreach (var x in xs) { … }` | `@foreach (const x of xs) key (x.id) { … }` | `FUD0544`, `FUD0540` |
| `@code { … }` en C# | `@code { … }` en TypeScript | — |
| `[Parameter] public string Title { get; set; }` | `const { title } = props<{ title: string }>()` | — |
| `@onclick="Save"`, `@onclick="() => Save(id)"` | `@click=@save`, `@click=@save(id)`, `@click=@(() => save(id))` | `FUD0100`, `FUD0092` |
| `<Card Title="@x" />` | `<app-card .title=@x></app-card>`: con el `.` es una prop, sin él un atributo HTML | — |
| `@bind-Value="name"` | `value=@name()` y `@input=@typed`, o `control=@form.name` en un formulario | `FUD0101` |
| `@Html.Raw(html)`, `MarkupString` | `@raw(html)`, único contenido de su elemento, con un valor marcado con `trustedHtml(…)` | `FUD0907`, `FUD0990` |
| `@if (list.Any())`, una condición truthy | `@if (list.length > 0)` | `FUD1151` |
| `@switch` con patrones de C# | `@switch (x) { case "a": … }`, cada `case` un literal | `FUD1148` |
| `@ChildContent`, `RenderFragment` | `<slot></slot>`, y `<slot name="x">` para más | — |
| `@inject IService Svc` | `const svc = inject(Service)`, `inject` de `@fudic/di`, en `@code` | — |
| `@layout MainLayout` | `<link rel="layout" href="…">` en una ruta (`pages#instead-of-razor-and-blazor-habits`) | — |
