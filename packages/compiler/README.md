# @fudic/compiler

The compiler of `.fud` files, the core of [Fudic](https://fudic.dev), a Backend for Frontend (BFF)
built on Web Components. A project does not call it: `@fudic/vite` does.

## What the view may write

The view fills holes, it does not program. Everything written in `@( … )`, in an
attribute value, in a control header or in an `@{ }` is a closed white list that the
compiler can lower with the same meaning to every backend. Anything else is an error.

- **Values and names**: string, number, `true`, `false`, `null` and `undefined` (the one
  global); the names of the template, the `@code` and `data`.
- **One kind of call**: reading a reactive value with no arguments — a signal, a
  `computed`, a form or one of its controls — and `t("…")` as the value of a prop.
  No `new`, no methods of any prototype (`find`, `join`, `toFixed`…), no `Math`, `JSON`,
  `Date` or `Intl`. A date is painted with a pipe: `@(when | longDate)`.
- **Operators**: `+ - * / %`, `=== !==`, `< <= > >=` (between numbers, texts or dates),
  `&& || !` over booleans, `??`, `? :` and the pipe `|`. Conditions are booleans: write
  `name !== null`, never `@if (name)`.
- **Access**: `a.b`, `a?.b`, `xs[i]`, `map[key]`, `.length` of a list or a text, and
  templates without a tag.
- **Destructuring** of objects, with renames, defaults and `...rest`; and attribute
  spreads (`<app-card ...post>`), written in name order on a native element.
- **`@{ }`** declares with `const`/`let` and reassigns variables; no `if`, loops or calls.
- **Handlers and callbacks** (`@click=@(…)`, a prop whose value is a function) are plain
  TypeScript and are not checked: they only ever run in the browser.

### Collections

Five pieces cover any calculation over a list, and each has a direct equivalent in every
backend: `filter`, `map`, `reduce` (always with an initial value), `toSorted` and
`.length`, each with a one-expression arrow.

| Need | Written |
|---|---|
| Count matching | `tasks().filter(t => t.done).length` |
| Any? / all? | `xs.filter(x => x.ok).length > 0` · `xs.filter(x => !x.ok).length === 0` |
| First matching | `xs.filter(x => x.id === id)[0]` |
| Sum | `lines.reduce((s, l) => s + l.price * l.qty, 0)` |
| Join text | ``authors.reduce((s, a, i) => i === 0 ? a.name : `${s}, ${a.name}`, "")`` |
| Sort | `xs.toSorted((a, b) => a.title < b.title ? -1 : a.title > b.title ? 1 : 0)` |

### Events in a list: delegate them

An `@event` inside a loop adds one listener per item, and the compiler warns about it
(`FUD1380`). Put one handler on an element outside the loop and mark each row instead:

```html
<tbody @change=@toggle(p, $event) @click=@remove(p.id, p.name)>
  @foreach (const p of people()) key (p.id) {
    <tr>
      <td><input type="checkbox" checked=@p.active delegate:p="change"></td>
      <td><button delegate:p="click">Remove</button></td>
    </tr>
  }
</tbody>
```

- **The handler reads the row by its name**, anywhere in its arguments: `p`, `p.id`. It arrives
  typed, so `function remove(id: number, name: string)` checks with no cast.
- **The marker says which events it serves.** `delegate:p="click"` is read only by `@click`, so a
  click on the checkbox does not remove the row. With no value, every handler that reads `p`
  reads it.
- **One marker per variable**: `delegate:p delegate:i` lets the handler read `p` and `i`. A fixed
  value is written in the handler, `@remove(p.id, 123)`.
- **`$value` is the value of the control**, typed, like `$event` only in the arguments of a
  handler's call: `@change=@toggle(p, $value)` hands `toggle` the `checked` of the box of that
  row, a `boolean`. Delegated, it reads the marked element that serves the handler, never the
  `target`; on its own element, the element that carries the `@event`. The readers are the ones
  `control=` binds with: a `number` is `number | null`, a `<select multiple>` `string[]`. On the tag of
  a `formassociated` component it is the value of the field named in `shadowrootreferencetarget`. Where
  there is no control to read — a `<div>`, `bus:`, `@fudic:*` — it is `FUD1462`.
- **Two handlers of one event take a name each**: `@click.remove=@remove(p) @click.view=@view(p)`
  on the `<tbody>`, `delegate:p="click.remove"` and `delegate:p="click.view"` on the buttons. A
  marker with a name is read only by the handler of that name, so *View* never reaches *Remove*.
  A named handler exists only delegated (`FUD1466`), and each one is one listener of its event on
  the parent, whatever the number of rows.
- A click outside every row calls nothing. Nothing is written to the DOM for the marker.

### `@empty`

"Nothing to show" is said with `@empty`, right after the body of `@foreach`, `@for` or
`@while`. It is painted when the loop makes no turn, and swapped in and out live:

```
@foreach (const post of data.posts) key (post.slug) {
  <app-card .title=@post.title></app-card>
} @empty {
  <p>No posts yet.</p>
}
```

### `@await`

A field of `load` marked `later` in the route's `.fudapi` arrives after the first byte. The
page goes out as soon as `load` returns what is already resolved, and each `@await` paints its
part when its field settles:

```
<h1>@data.title</h1>
@await data.users {
  <user-table .rows=@data.users></user-table>
} @catch (e) {
  <p>Could not load the list (@e.status).</p>
}
```

- **Where it goes.** In the view of a route or a page: its body or one of its `@section`s. Not
  in the `<head>`, a component, a layout or the body of a snippet (`FUD1322`). A component
  gets the resolved value as a prop.
- **Inside**, `data.users` is the value; outside its `@await`, reading it is `FUD1321`. `e` is
  a `Problem`: `status`, `title`, and `detail` in development only.
- **Without `@catch`** a failed field paints nothing, the error goes to `onError` (the overlay
  in development), and the page goes on.
- **The slow, below.** The page is written in document order: an `@await` waits for the one
  before it, so a slow field holds back everything after it. The promises themselves all
  start at once, when `load` creates them.
- **What decides the status is not a promise.** Once the first byte is out the answer is a
  `200`. A missing user, a missing permission or a redirect is decided in `load` before it
  returns, by throwing an `HttpError`, as ever.

### What the server evaluates of the `@code`

What the view reads of the `@code` follows the same list: `props<T>()`, `signal(v)`,
`computed(() => e)`, a `const` of the list, a literal of data typed with a named type, a
store of the project or a module of data. The current instant is `signal(now())`, from
`@fudic/core`. `examples/basic/src/routes/vista.fud` is the catalog of what is allowed,
and `examples/vista-errores` shows each error with the code it gives.

## Scripts

```sh
pnpm typecheck    # strict type-check
pnpm test         # run the test suite (Vitest)
pnpm coverage     # tests with coverage
pnpm build        # emit to ./dist
```

## Toolchain

| Tool | Version |
|---|---|
| TypeScript | 5.9.3 |
| Vite | 8.0.16 |
| Vitest | 4.1.9 |
| oxc-parser | 0.137.0 |

Versions are pinned **exactly** (no `^`/`~`) for reproducibility. See
[SDD-00](../../docs/sdd/SDD-00-toolchain.md).

## License

[MIT](../../LICENSE)
