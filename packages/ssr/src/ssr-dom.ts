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

import { guardUrl, htmlOf, type Dom, type LiveProperty, type Ns } from '@fudic/dom';
import { liveText, setAttrsOn, setStyleOn, swapClassOn, textareaText, toggleClassOn } from './attr-ops.js';
import { HydrationSlices, type CellDecl, type HydrationPart, type HydrationState } from './slices.js';
import { type SsrNode, SsrNodeImpl, asImpl } from './tree.js';

export type { CellDecl, HydrationPart, HydrationState } from './slices.js';

/** The identity attribute of a hydratable instance (SDD-15 §3.1). */
export const ID_ATTR = 'data-fud-id';

export class SsrDom implements Dom<SsrNode> {
  /** The id given to each claimed host. */
  readonly #ids = new WeakMap<SsrNodeImpl, number>();
  readonly #slices = new HydrationSlices();

  /**
   * Take the next `data-fud-id` for a hydratable host, and RESERVE its slice. The emitter
   * fabricates a host before it descends into its shadow, so the ids come out in pre-order.
   * A host already claimed is not renumbered: the id is the node's, not the call's.
   */
  claim(host: SsrNode): void {
    const h = asImpl(host);
    if (this.#ids.has(h)) return;
    const id = this.#slices.claim();
    this.#ids.set(h, id);
    h.attrs.set(ID_ATTR, String(id));
  }

  /**
   * Fill the slice of the host that owns `shadow` with the values its `render` destructured.
   * `attachShadow` leaves `shadow.parent = host`, so the adapter goes from the one thing the
   * child holds to the one thing the parent named. A shadow whose host was never claimed has no
   * slice, and filling nothing is the honest answer.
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
   * (SDD-39 §3.2): a ROUTE holds its `<body>`, and there is no shadow to go through.
   */
  stateOf(
    host: SsrNode,
    values: readonly unknown[],
    cells: readonly CellDecl[] = [],
    ioc?: number,
  ): void {
    const id = this.#ids.get(asImpl(host));
    if (id === undefined) return;
    this.#slices.fill(id, values, cells, ioc);
  }

  /** The payload accumulated so far. */
  hydrationState(): HydrationState {
    return this.#slices.state();
  }

  /** The state of the instances claimed since the last call (SDD-70 §3.5). */
  hydrationPart(): HydrationPart {
    return this.#slices.part();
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
  setAttrs(el: SsrNode, next: readonly unknown[], prev: readonly unknown[] | undefined, except: readonly string[]): void {
    const node = asImpl(el);
    setAttrsOn(node.attrs, node.tag!, next, prev, except);
  }
  toggleClass(el: SsrNode, token: string, on: boolean): void {
    toggleClassOn(asImpl(el).attrs, token, on);
  }
  setStyle(el: SsrNode, property: string, value: unknown): void {
    setStyleOn(asImpl(el).attrs, property, value);
  }
  swapClass(el: SsrNode, next: unknown, prev: unknown): void {
    swapClassOn(asImpl(el).attrs, next, prev);
  }
  removeAttr(el: SsrNode, name: string): void {
    asImpl(el).attrs.delete(name);
  }
  /**
   * A live property as the markup that says it with no script (SDD-74 §4.4). An `<input>` and
   * an `<option>` take the attribute any interpolated value writes. A `<textarea>` has no
   * `value` attribute: its value is its text. A `<select>` has none either: the serializer marks
   * `selected` on the option that holds the value.
   */
  setLive(el: SsrNode, name: LiveProperty, value: unknown): void {
    const node = asImpl(el);
    const text = liveText(value);
    const tag = node.tag!.toLowerCase();
    if (tag === 'textarea') {
      for (const child of [...node.children]) detach(child);
      const content = textareaText(value);
      if (content !== '') this.append(el, SsrNodeImpl.leaf('text', content));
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
   * The host of a shadow root: `attachShadow` above leaves `shadow.parent = host`. The only
   * caller is the emitted `$host = $dom.host($shadow)`, whose `$shadow` came from there.
   */
  host(shadow: SsrNode): SsrNode {
    return asImpl(shadow).parent as SsrNode;
  }

  /**
   * Hookup, in SSR: nothing (SDD-15 §3.8). This is what lets the SAME `static c($props)`
   * run on both sides — the server fabricates and mounts the nodes, and the listeners
   * simply do not happen.
   */
  event(_node: SsrNode, _type: string, _cb: (ev: Event) => void): () => void {
    return NOOP;
  }
  bus(_host: SsrNode, _name: string, _cb: (ev: Event) => void): () => void {
    return NOOP;
  }
}

/** The disposer both no-ops hand back — one constant for the whole module. */
const NOOP = (): void => {};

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
