# @fudic/core

The client runtime of fudic. Two faces, and a page uses both: the **hydration
runtime**, the single module a page downloads on load, and **`FudicElement`**,
the base class the chunk of a component resolves against once it is downloaded.

## The hydration runtime

The page has one listener, in the capture phase, written in its `<head>` by
`@fudic/ssr` (`listen`, of `@fudic/dom`): it is there before the user can touch
anything, and it keeps the gestures that come early.
`installHydration({ root, resolveChunk, warm })` asks it for them, and downloads
nothing. A page with nothing to hydrate has neither. The page is already painted — HTML, CSS
and declarative shadow roots — and no component has JavaScript until the user
touches one.

The bootstrap the build emits calls it for you. **The layout must load that
bootstrap**, and the CLI templates already do:

```html
<script type="module" src="/fudic-main.js"></script>
```

Without that line a page paints and never reacts to a click.

### The three paths of a click

The capturer finds the nearest `[data-fud-id]` host along `composedPath()` and
decides by state:

1. **The instance is already live** — it withdraws. The component's own listener
   handles the event with the real `ev`. This is what makes a replay impossible
   to double-fire.
2. **First interaction, tag not defined** — nobody would have handled the
   gesture, so it is cancelled, the bus receivers of the tag are raised first,
   then the composition subtree in post-order, then the host, and the original
   event is dispatched again, once. The user's handler runs with everything it
   presupposes alive.
3. **First interaction, tag already defined by another instance** — the listener
   already existed in this same propagation. The runtime marks the instance and
   withdraws: no download, no replay.

Downloads are per tag, hydration is per instance: two instances of a tag share
one chunk and still hydrate each on its own first click.

### The two ports

The runtime never branches on how the page was built; the bootstrap injects the
two answers that depend on it.

| port | with a Service Worker | without one |
|---|---|---|
| `resolveChunk(tag)` | the URL derived from the build id | the URL the dev server publishes |
| `warm(urls, tags)` | a `postMessage` to the worker | `<link rel="modulepreload">` |

### Without a Service Worker

Hydration does not need one, and three of the four real cases have none: an app
with no `sw.json`, `pnpm dev`, and every first load before the worker takes
control. What changes is only the anticipated network:

- With a worker, chunks land in Cache Storage and survive navigations, and a
  warmed tag brings the files its chunk imports with it.
- Without one, `modulepreload` fetches and parses without evaluating, for this
  page only, and the browser does not fetch the imports of a preloaded module:
  the first gesture of the page pays for the shared code once, and every warmed
  tag after it costs no network.

Warm is an optimization in both: hydration is correct with it and without it.

### Warm

A tag is anticipated when the first of its instances enters the viewport — once
per tag, closure included (its bus receivers and its subtree), ordered in idle,
at a low priority. A component below the fold costs no network until the user
scrolls near it.

Three events are published on `document` for instrumentation: `fud:ready`,
`fud:hydrated` (`{ id, tag, ms, from }`) and `fud:warmed` (`{ tag }`).

## `now()`

```ts
import { now, signal } from '@fudic/core';

const at = signal(now());
```

The current instant, as part of fudic's portable catalog. It is only valid as the whole
initializer of a signal in the `@code`: the server evaluates it once per render, the value
travels in the page's state, and a client that hydrates reads it from there instead of
calling `now()` again. Paint it with a date pipe, and move it on from a handler
(`at.set(new Date())`), where any code is allowed.

## Pipes

```html
@code {
  import { currency, date } from '@fudic/core';
  const euros = currency('EUR');
  const long = date({ dateStyle: 'long', timeZone: 'Europe/Madrid' });
}
<p>Total: @(price | euros), @(published | long)</p>
```

A pipe formats a value as text for the page's locale. The six presets — `date`, `number`,
`currency`, `percent`, `relativeTime`, `list` — are over `Intl`, each with only its own
formatter, so a page downloads only what it formats with. The locale is never written: the
compiler adds the page's, and an app without `"locales"` is `en`. In code, `format(value, euros)`
does the same, and `locale` reads the page's locale. `date` requires a `timeZone`, so the
server and the browser write the same time.

A pipe of your own is declared in a `.fudapi` and implemented once in TypeScript, in
`src/pipes`; `fudic g pipe <name>` writes both and a test:

```
# src/pipes/truncate.fudapi
# Cuts a text at `max` characters.
pipe truncate
  on str
  max u32
```

```ts
// src/pipes/truncate.ts
import { truncate } from 'fudic:pipes/truncate';

export default truncate.implement((value, { max }) => (value.length <= max ? value : `${value.slice(0, max)}…`));
```

```html
@code {
  import truncate from '../pipes/truncate';
  const short = truncate({ max: 40 });
}
<p>@(post.summary | short)</p>
```

Parameters are fixed in the `@code` with literals; the view only writes `|`. Without
parentheses the pipe goes against the value, `@post.summary|short`. The same file paints on the
server, in the prerender, in the Service Worker and in the browser. For a backend in another
language fudic generates the pipe's interface and the record of its parameters; implementing it
is that backend's.

## `task()`

```ts
import { signal, task } from '@fudic/core';

const text = signal('');
const found = task(search, () => ({ q: text() }), { initial: [] }); // on every change of text
const slow = task(slowSearch);                                      // only with slow.run(…)
const saving = task(save);                                          // a PUT: queued
```

```html
@if (found.pending()) { <span>Searching…</span> }
@if (found.state() === "cancelled") { <span>Cancelled.</span> }
@foreach (const p of found.value()) key (p.id) { <li>@p.name</li> }
```

A call with its cancellation, its state and its order. Pass the function, not a call: the task
hands over the `AbortSignal` and reads the verb. `source` is the arguments, built from signals:
creating the task only learns what it reads, and each change after that makes a call. Without
`source` the task calls only on `run(args)`. What `fn` reads does not count. A task never calls
on start: the first data of a page comes from `load`, through `initial`.

Two orders, picked by the verb and changed with `mode`:

- **`latest`** — a GET, or any function without a verb. A new call aborts the one in flight, and
  the answer of a replaced call is never written, even when `fn` ignores its signal.
- **`queue`** — POST, PUT, PATCH, DELETE. A new call waits until the previous one settles, then
  leaves. Nothing is dropped and nothing overtakes: marking and unmarking a checkbox fast sends
  both `save`s in that order, and the server ends with the last one.

| What happens | `state()` | `value()` | `error()` |
|---|---|---|---|
| Created | `'idle'` | `initial` or `undefined` | `undefined` |
| A call leaves | `'pending'` | the previous one | `undefined` |
| The answer arrives (none left) | `'done'` | the answer | `undefined` |
| It fails (none left) | `'failed'` | the previous one | the error |
| `cancel()` with a call in flight | `'cancelled'` | the previous one | `undefined` |
| `cancel()` with nothing in flight | unchanged | unchanged | unchanged |

`run` never rejects: it resolves with the answer, or with `undefined` if the call was replaced,
cancelled or failed. An abort is never an error. `cancel()` aborts the call in flight and drops
the ones waiting; it does not undo what already reached the server.

`errorPages` acts first, inside the call: a 401, 403 or 500 it handles navigates away and the
task stays `'pending'` while the page goes. Only what it lets through — a 422, a status a form
keeps — reaches `error()`.

**Removal.** A task or an `effect` created while a component's `@code` runs is torn down with
the component: the call in flight is aborted, the task stops listening to `source`, and a later
`run` resolves with `undefined` without calling. One created inside a handler has no owner and
lives as long as the page.

On the server a task never calls: `state()` is `'idle'` and `value()` is `initial`, which is
where the browser hydrates from — and why the view can read a task and stay portable.

## `effect()`

(SDD-31 §4.3, SDD-76.)

```ts
effect(() => {
  title.textContent = `${user().name} — ${filters().length} filters`;
});                                   // reruns when user or filters change

effect(() => {
  load(userId(), filters());
}, [userId]);                         // reruns only when userId changes

effect(() => {
  const id = setInterval(tick, 1000);
  return () => clearInterval(id);
}, []);                               // once; the cleanup runs on removal
```

**Without dependencies** the effect depends on everything it reads, recomputed on every run: an
`if` in the body changes what it depends on. It subscribes to the signals at the bottom, so a
`computed` that comes back to the same value still reruns it.

**With dependencies** it depends on those sources only. Each one is a function: a signal, a
`computed`, or an arrow (`[() => user().id]` depends on the id, not on the whole user). It reruns
only when one of their values changed (`Object.is`), and the body runs untracked, so whatever
else it reads is never a dependency. `[]` runs once. `[count()]` passes a value, not a source,
and does not compile.

Both run on creation. A returned function is the cleanup: it runs before the next run and on
removal, and every cleanup runs exactly once. `effect` returns the disposer, and one created while a component's
`@code` runs is torn down with the component. An effect that writes what it depends on throws
after 100 chained runs.

Prefer the default; declare the dependencies when the body reads more than should trigger it.

## The signals and the element base

(SDD-14, SDD-15 §3.7.)

- **`signal`** — fine-grained reactivity: value + live subscriber set; a call is a
  tracked read inside an `effect` or a `computed` (SDD-31), DOM-first rehydration.
- **`FudicElement`** — the base class of every N3 custom element. The emitted
  chunk of a component carries its `static c($props)` factory and the
  `customElements.define`, and nothing else; the instance scaffolding lives here.
  - `h(props)` — the instance came from SSR: the shadow root is already populated
    by the DSD, so the controller adopts those nodes. `props` is the instance's
    slice of the payload, handed over by the runtime.
  - `c(props)` — the instance was created at runtime by the parent controller:
    a shadow is opened and the nodes are fabricated.
  - `connectedCallback()` / `disconnectedCallback()` only forward to the
    controller's `onConnect` / `onDisconnect` hooks; the second also releases it,
    because teardown is the browser's decision.
  - **`h`/`c` are not lifecycle callbacks.** A component does not know its own
    `data-fud-id`, so it cannot read its own slice: the runtime hands out slices per
    tag, at the moment it defines the tag, and invokes `h`/`c` from outside.
- **`Controller` / `FudicElementCtor`** — the types of that contract. The second
  exists because TypeScript has no `static abstract` member.

The base must travel in the runtime module the page already loads on startup, so
that a chunk downloaded on the first interaction resolves its
`import { FudicElement }` against an already-evaluated module: no extra request
inside the gesture, and the bytes saved by not emitting the scaffolding do not
turn into an INP cost.

Retired with SDD-15 / SDD-17:

- `Render` / `RenderFactory` / `SsrBuild` — this was the *component* lifecycle of
  SDD-14, driven by the old `FudicElement`. Keeping it relabelled as the block
  contract was a mistake: its `mount` meant subscription where the emit's `m`
  means structural mount, its `hydrate` took a `Cursor` where the emit bakes
  positional traversal, and `RenderFactory` demanded `DomClient`, which forbids
  the one-controller-two-adapters rule (SDD-15 §3.8). The block render contract
  will be defined by whichever SDD ends up owning `@if` / `@foreach` emission.
- `hydrateRoot` / `mountRoot` — root hydration is now the global capturer's job
  (SDD-17 §4.4, `attachAll`).
- `defineLazy` / `HydrationStrategy` — hydration is decided by the page, not
  declared by the component (grammar decisions 63-65 retired).
- `delegate` — hookup is per instance in the controller's `s()`.
- `styles` / `StyleRegistry` — `<style host>` abandoned; component styles are a
  shared sheet (`<style type="module">` + `shadowrootadoptedstylesheets`, SDD-18,
  emitted by SDD-15 §4.8), with a polyfill until native support is universal.
