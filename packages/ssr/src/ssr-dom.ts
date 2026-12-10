/**
 * `SsrDom` — the build adapter (SDD-14 §3.2, §4.3). Implements ONLY `Dom<SsrNode>`
 * (the construction contract), building a detached tree. It does NOT implement
 * `DomClient`: in SSR there is no hydration and no in-place reactive mutation, so
 * there is no traversal or `setText`/`setProp` to offer — and therefore no method
 * that throws. The inability to hydrate in SSR is a property of the type.
 *
 * Parent→child props are resolved by the SSG passing values into the child's
 * `ctx`, not via DOM properties; that is why `setProp` is not part of this
 * contract at all.
 *
 * It also collects the page's hydration payload — `claim`, `state`,
 * `hydrationState` (SDD-15 §3.1, §3.3) — and those are NOT in `Dom<N>` on
 * purpose. Only the server assigns identity: the client's `h` path READS the
 * `data-fud-id` the parser left in the DOM and never writes one. A method on
 * the shared contract would be a signature `browserDom` had to implement in
 * order never to call it.
 */

import {
  attrsDiff,
  classDiff,
  classTokens,
  guardUrl,
  htmlOf,
  styleText,
  withDeclaration,
  type ClassDiff,
  type Dom,
  type LiveProperty,
  type Ns,
} from '@fudic/dom';
import { type SsrNode, SsrNodeImpl, asImpl } from './tree.js';

/** The identity attribute of a hydratable instance (SDD-15 §3.1). */
export const ID_ATTR = 'data-fud-id';

/**
 * The state payload of one rendered page: `offsets` of length `n+1` and the flat `data`
 * (SDD-15 §3.3). `offsets[id]` opens the slice of instance `id` and `offsets[id+1]` closes
 * it, so the id IS the index and there is no intermediate table.
 */
export interface HydrationState {
  readonly offsets: readonly number[];
  readonly data: readonly unknown[];
}

/** The state of one part of a page (SDD-70): the slices from instance `first` on. */
export interface HydrationPart extends HydrationState {
  readonly first: number;
}

/**
 * One CELL an instance publishes: something parent and child have to end up holding the very
 * same object of (BUG-24 §4.2).
 *
 * Two fields and the difference between them is the whole of `$` versus `$f`. `of` is the
 * live thing — the signal, or the function — and it is only ever an IDENTITY here: the server
 * never calls it, it registers it, so that anyone who later serialises that same object writes
 * its address instead. `value` is what the slot carries, and a cell that has none is a
 * callback: `@code { @client }` does not run on this side, so there is nothing to write down.
 */
export interface CellDecl {
  readonly of: unknown;
  readonly value?: unknown;
}

/**
 * The marker a consumer's slot carries in place of the value: the address of the cell.
 *
 * It is a WIRE format, not a shared type — `@fudic/core` declares the same two shapes at the
 * reading end and the two packages depend on neither each other nor a third. That is the same
 * arrangement `fud-state` itself already has, and it is what keeps the runtime out of the
 * server's dependency graph.
 */
type CellRef = readonly [owner: number, slot: number];
type CellMark = { readonly $: CellRef } | { readonly $f: CellRef };

/**
 * The marker an INSTANT carries in a slot: its milliseconds since the epoch (SDD-61 §3.12).
 *
 * JSON has no date, and `JSON.stringify` would quietly write one as its ISO text, so the client
 * would read a string where the server held a `Date` — and a `signal(now())` that hydrates would
 * hold text. A number and not the ISO text, because it is exact and an invalid date has one too:
 * `NaN`, which travels as `null`. Like the cell marker, a wire format `@fudic/core` declares at
 * the reading end. Marked at any depth of a list or a plain object: a DTO of the `.fudapi` with a
 * `Date` field, handed to a component that hydrates, has to arrive a `Date` too.
 */
type InstantMark = { readonly $d: number };

/** Whether `value` is an object JSON writes field by field: no class, no `toJSON` of its own. */
const isPlain = (value: object): boolean => {
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
};

/**
 * `value` with every instant in it marked. What holds none is handed back as it is — the same
 * object, not a copy — so a slot with no date costs one walk and nothing more.
 */
function wire(value: unknown): unknown {
  if (value instanceof Date) return { $d: value.getTime() } satisfies InstantMark;
  if (typeof value !== 'object' || value === null || !(Array.isArray(value) || isPlain(value))) return value;
  const entries = Object.entries(value);
  const wired = entries.map(([key, field]) => [key, wire(field)] as const);
  if (wired.every(([, field], i) => field === entries[i]![1])) return value;
  return Array.isArray(value) ? wired.map(([, field]) => field) : Object.fromEntries(wired);
}

export class SsrDom implements Dom<SsrNode> {
  /**
   * The id given to each claimed host, and the slice reserved for it. Two structures, one
   * counter: `#slices.length` IS the next id, so they cannot come apart.
   */
  readonly #ids = new WeakMap<SsrNodeImpl, number>();
  readonly #slices: (readonly unknown[])[] = [];

  /**
   * Every cell published so far, by the live object it is a cell OF.
   *
   * Keyed by identity and not by name, and that is what makes forwarding work for free: a
   * component that hands a prop it received on to a grandchild is holding the very object its
   * own parent held, so the address it serialises is the ORIGINAL owner's. A name would have
   * had to be requalified at every hop, and one hop that forgot would mint a second cell for
   * one signal — the exact bug BUG-24 exists to prevent.
   */
  readonly #cells = new Map<unknown, CellMark>();

  /**
   * Take the next `data-fud-id` for a hydratable host, and RESERVE its slice.
   *
   * Identity is assigned while RENDERING and not while compiling: a `@foreach` over
   * `data.items` produces N instances that only exist once the data arrives, so the single
   * pre-order pass SDD-15 §3.2 asks for is this one — the emitter fabricates a host before
   * it descends into its shadow, and the counter lives here.
   *
   * Reserving the slice is what keeps the two halves square. The id is known by the PARENT,
   * which builds the host; the values are known by the CHILD, in its own `render`. If they
   * were two counters, a hydratable child whose `render` never called `state` would shift
   * every following offset by one. With the reservation that case is an empty slice
   * (`offsets[id] === offsets[id+1]`), which is exactly what it means.
   *
   * A host already claimed is not renumbered: the id is the node's, not the call's.
   */
  claim(host: SsrNode): void {
    const h = asImpl(host);
    if (this.#ids.has(h)) return;
    this.#ids.set(h, this.#slices.length);
    h.attrs.set(ID_ATTR, String(this.#slices.length));
    this.#slices.push([]);
  }

  /**
   * Fill the slice of the host that owns `shadow` with the values its `render` destructured.
   *
   * The link is `attachShadow`'s: it leaves `shadow.parent = host`, so the adapter can go
   * from the one thing the child holds to the one thing the parent named. A shadow whose
   * host was never claimed — the emit's own hydration harness calls `render` with a shadow
   * made by hand — has no slice, and filling nothing is the honest answer.
   *
   * The slice itself is `stateOf`'s, and this is the shadow-shaped door into it.
   */
  state(
    shadow: SsrNode,
    values: readonly unknown[],
    cells: readonly CellDecl[] = [],
    ioc?: number,
  ): void {
    const host = asImpl(shadow).parent;
    if (host === null) return;
    this.stateOf(host as SsrNode, values, cells, ioc);
  }

  /**
   * Fill the slice of a host held DIRECTLY, rather than through the shadow it owns
   * (SDD-39 §3.2).
   *
   * `state` reaches the host through `shadow.parent`, which is all a component's `render`
   * ever holds. A ROUTE holds the node itself — the `<body>` — and there is no shadow to go
   * through: the layout hands it to `blocks($dom, $parent)`, which is the one moment anybody
   * knows where the body ends (SDD-21 §4.5). So `state` delegates here and there is one
   * implementation of the slice rather than two that could drift.
   *
   * A host that was never claimed — the emit's own hydration harness calls `render` with a
   * shadow made by hand, and a route that is not reactive claims no `<body>` — has no slice,
   * and filling nothing is the honest answer.
   *
   * ## The cells go BEHIND the props (BUG-24 §4.2)
   *
   *     slice = [ ...values, ...cells ]
   *
   * so no index that exists today moves, and a component with no cell serialises exactly the
   * bytes it serialised before. Two things happen here and the order between them matters:
   * every cell is REGISTERED first, under the address it is about to occupy, and only then are
   * the values written down — because a value may itself BE a cell somebody published earlier,
   * and what goes in the slot then is its marker, not the live object it could never be.
   *
   * That substitution is the whole of the client's half. The child's slot says «my value is
   * that cell», the runtime resolves it before handing the slice over, and parent and child
   * end up holding one object because nobody ever built a second one.
   */
  stateOf(
    host: SsrNode,
    values: readonly unknown[],
    cells: readonly CellDecl[] = [],
    ioc?: number,
  ): void {
    const id = this.#ids.get(asImpl(host));
    if (id === undefined) return;
    cells.forEach((cell, i) => {
      const ref: CellRef = [id, values.length + i];
      // No value to serialise is not a degenerate cell, it is a CALLBACK — and `$f` is what
      // tells the runtime it has to raise the owner before it can hand this slice over.
      this.#cells.set(cell.of, 'value' in cell ? { $: ref } : { $f: ref });
    });
    this.#slices[id] = [
      ...values,
      // JSON has no `undefined`: a callback's reserved slot is written as `null`, which is
      // exactly what «reserved, with nothing in it» has to look like on the wire.
      ...cells.map((cell) => cell.value ?? null),
      // The container's node, LAST — behind the props and behind the cells, so no index
      // that exists today moves (SDD-38 §4.5). A number and not a container: what crosses
      // the wire are values, and the browser rebuilds the tree from the published map.
      ...(ioc === undefined ? [] : [ioc]),
    ];
    // The values go in RAW and are resolved when the payload is built, not here. A consumer
    // is rendered BEFORE its owner in one case that matters: a ROUTE owns the `<body>`, and
    // the body is only claimable once it is finished (SDD-39 §4.2), so a component the route
    // handed a signal to has already serialised its slot by the time the cell exists. Eager
    // substitution wrote the number there and the two ends stopped sharing an object.
  }

  /**
   * The payload accumulated so far. The offsets are computed HERE, as prefix sums over the
   * slices in id order, and never maintained incrementally: a child finishes its `render`
   * before a later sibling claims its own id, so the order slices ARRIVE in is not the order
   * of the ids. The order of the reservations is.
   */
  hydrationState(): HydrationState {
    return this.#statesFrom(0);
  }

  /**
   * The state of the instances claimed since the last call, for a page that goes out in parts
   * (SDD-70 §3.5): `first` is the id of the first one, and the ids keep counting across parts.
   * Each slice goes out once, in the part that claimed it.
   */
  hydrationPart(): HydrationPart {
    const first = this.#sent;
    this.#sent = this.#slices.length;
    return { first, ...this.#statesFrom(first) };
  }

  /** Slices already sent by `hydrationPart`. */
  #sent = 0;

  #statesFrom(from: number): HydrationState {
    const offsets: number[] = [0];
    const data: unknown[] = [];
    for (const slice of this.#slices.slice(from)) {
      // The cell substitution happens HERE, when every cell of the page has been registered:
      // a slot holding the very object somebody published is written as that object's
      // ADDRESS, and the runtime resolves it back before handing the slice over. Doing it at
      // `state` time would depend on the order the tree happened to be walked in, and the
      // route's own cells are registered last by construction (SDD-39 §4.2).
      data.push(...slice.map((value) => this.#cells.get(value) ?? wire(value)));
      offsets.push(data.length);
    }
    return { offsets, data };
  }

  element(tag: string, ns: Ns = 'html'): SsrNode {
    return SsrNodeImpl.element(tag, ns);
  }
  text(data: string): SsrNode {
    return SsrNodeImpl.leaf('text', data);
  }
  comment(data: string): SsrNode {
    return SsrNodeImpl.leaf('comment', data);
  }

  setAttr(el: SsrNode, name: string, value: string): void {
    asImpl(el).attrs.set(name, value);
  }
  /** The guard the browser applies, the same function: both sides write the same bytes. */
  setUrl(el: SsrNode, name: string, value: unknown): void {
    const node = asImpl(el);
    // Only an element carries attributes, and an element always has its tag.
    node.attrs.set(name, guardUrl(node.tag!, name, value));
  }
  /** The browser's `innerHTML`, as a tree: one verbatim node holding what `htmlOf` returns. */
  setHtml(el: SsrNode, value: unknown): void {
    const node = asImpl(el);
    for (const child of [...node.children]) detach(child);
    this.append(el, SsrNodeImpl.leaf('html', htmlOf(value)));
  }
  /** The same diff the browser applies: the server writes once, so `prev` removes nothing. */
  setAttrs(el: SsrNode, next: readonly unknown[], prev: readonly unknown[] | undefined, except: readonly string[]): void {
    const node = asImpl(el);
    const diff = attrsDiff(node.tag!, next, prev, except);
    for (const name of diff.remove) node.attrs.delete(name);
    // The class goes in at its place by name, as every other attribute of a spread: a backend
    // that writes the spread from the type writes the same HTML.
    const after = diff.set.findIndex(([name]) => name > 'class');
    const [before, rest] = after === -1 ? [diff.set, []] : [diff.set.slice(0, after), diff.set.slice(after)];
    for (const [name, value] of before) node.attrs.set(name, value);
    applyClass(node, diff.class);
    for (const [name, value] of rest) node.attrs.set(name, value);
  }
  toggleClass(el: SsrNode, token: string, on: boolean): void {
    applyClass(asImpl(el), on ? { remove: [], add: [token] } : { remove: [token], add: [] });
  }
  setStyle(el: SsrNode, property: string, value: unknown): void {
    const node = asImpl(el);
    const style = withDeclaration(node.attrs.get('style'), property, styleText(value));
    if (style === null) node.attrs.delete('style');
    else node.attrs.set('style', style);
  }
  swapClass(el: SsrNode, next: unknown, prev: unknown): void {
    applyClass(asImpl(el), classDiff(next, prev));
  }
  removeAttr(el: SsrNode, name: string): void {
    asImpl(el).attrs.delete(name);
  }
  /**
   * A live property as the markup that says it with no script (SDD-74 §4.4). An `<input>` and
   * an `<option>` take the attribute any interpolated value writes. A `<textarea>` has no
   * `value` attribute: its value is its text, and the parser drops a first line feed, so one
   * that starts with one gets another. A `<select>` has none either: the serializer marks
   * `selected` on the option that holds the value.
   */
  setLive(el: SsrNode, name: LiveProperty, value: unknown): void {
    const node = asImpl(el);
    const text = value === false || value == null ? undefined : value === true ? '' : String(value);
    const tag = node.tag!.toLowerCase();
    if (tag === 'textarea') {
      for (const child of [...node.children]) detach(child);
      if (text !== undefined && text !== '') this.append(el, SsrNodeImpl.leaf('text', text.startsWith('\n') ? `\n${text}` : text));
    } else if (tag === 'select') {
      node.selectValue = text ?? '';
    } else if (text === undefined) {
      node.attrs.delete(name);
    } else {
      node.attrs.set(name, text);
    }
  }

  append(parent: SsrNode, child: SsrNode): void {
    const p = asImpl(parent);
    const c = asImpl(child);
    detach(c);
    c.parent = p;
    p.children.push(c);
  }

  before(anchor: SsrNode, node: SsrNode): void {
    const a = asImpl(anchor);
    const n = asImpl(node);
    const p = a.parent;
    if (p === null) {
      return; // an un-parented anchor has no sibling order to insert into
    }
    detach(n);
    n.parent = p;
    p.children.splice(p.children.indexOf(a), 0, n);
  }

  remove(node: SsrNode): void {
    detach(asImpl(node));
  }

  attachShadow(
    host: SsrNode,
    delegatesFocus = false,
    referenceTarget?: string,
    clonable = false,
    serializable = false,
  ): SsrNode {
    const h = asImpl(host);
    if (h.shadow === null) {
      const shadow = SsrNodeImpl.fragment();
      shadow.parent = h;
      h.shadow = shadow;
    }
    // Recorded on the HOST and not on the fragment, because that is where it is serialized:
    // `shadowrootdelegatesfocus` rides the `<template>` the host opens (SDD-34 §4.5). Once
    // set it stays set — a second `attachShadow` on the same host is the idempotent path.
    if (delegatesFocus) h.delegatesFocus = true;
    // The bridge of a control-component (decision 132), on the same template.
    if (referenceTarget !== undefined) h.referenceTarget = referenceTarget;
    if (clonable) h.clonable = true;
    if (serializable) h.serializable = true;
    return h.shadow;
  }

  /**
   * The host of a shadow root. The inverse link already exists — `attachShadow` above
   * leaves `shadow.parent = host` — so this adapter needs no extra field to answer it,
   * which is the check that keeps `Dom.host` free of cost on this side.
   *
   * A fragment that no `attachShadow` produced has no host, and the cast says so: the only
   * caller is the emitted `$host = $dom.host($shadow)`, whose `$shadow` came from there.
   */
  host(shadow: SsrNode): SsrNode {
    return asImpl(shadow).parent as SsrNode;
  }

  /**
   * Hookup, in SSR: nothing (SDD-15 §3.8). This is what lets the SAME `static c($props)`
   * run on both sides — the server fabricates and mounts the nodes, and the listeners
   * simply do not happen. Neither method touches the tree, so `renderToString` cannot see
   * them: hookup leaves no trace in the HTML.
   */
  event(_node: SsrNode, _type: string, _cb: (ev: Event) => void): () => void {
    return NOOP;
  }
  bus(_host: SsrNode, _name: string, _cb: (ev: Event) => void): () => void {
    return NOOP;
  }
}

/**
 * The disposer both no-ops hand back — one constant for the whole module, not a fresh
 * closure per call: a disposer nobody can tell apart from another needs no identity, and
 * `$d` may hold one per binding of every instance the page renders.
 */
const NOOP = (): void => {};

/**
 * A class change, as the browser's `classList` makes it: the tokens of the `class` attribute in
 * order, a new one at the end, and with none left no attribute at all.
 */
function applyClass(node: SsrNodeImpl, diff: ClassDiff): void {
  // A spread with no class leaves alone a `class=""` the element wrote, as the browser does.
  if (diff.remove.length === 0 && diff.add.length === 0) return;
  const tokens = classTokens(node.attrs.get('class') ?? '').filter((token) => !diff.remove.includes(token));
  for (const token of diff.add) if (!tokens.includes(token)) tokens.push(token);
  if (tokens.length === 0) node.attrs.delete('class');
  else node.attrs.set('class', tokens.join(' '));
}

/** Unlink a node from its current parent, if any. */
function detach(n: SsrNodeImpl): void {
  const p = n.parent;
  if (p === null) {
    return;
  }
  const i = p.children.indexOf(n);
  if (i !== -1) {
    p.children.splice(i, 1);
  }
  n.parent = null;
}
