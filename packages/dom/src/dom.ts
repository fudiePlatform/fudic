/**
 * The isomorphic node contract (SDD-14 §3.1). Segregated into two interfaces so
 * that neither adapter is ever forced to implement a method it cannot honor
 * (ISP/LSP): `Dom<N>` is the construction surface both adapters implement in
 * full; `DomClient<N>` adds the browser-only surface (reactive mutation and
 * hydration traversal). The SSR adapter implements ONLY `Dom<N>` — it has no
 * throwing stubs, because what it cannot do is simply absent from its contract.
 *
 * A fina indirection over the DOM primitives: it masks the primitives, NOT the
 * policy. No VDOM, no diffing.
 *
 * **`event` and `bus` are methods of the adapter, and that is a deliberate
 * deviation** from the refunded `SDD-eventos-captura-contexto`, where `event`
 * was a free function imported from `@fudic/core/dom`. The semantics are
 * identical (subscribe, do not reorder, return the unsubscription with the same
 * reference); what changes is that a free import would tie the EMITTED code to
 * the browser and force a second emit for SSR. As methods they sit in `Dom<N>`,
 * so one controller runs against both adapters: the server fabricates and
 * mounts, and the hookup simply does nothing.
 */

import { type Ns } from './ns.js';

/** The properties of a control the user moves, which the view writes back (SDD-74 §4.4). */
export type LiveProperty = 'checked' | 'value' | 'selected';

/**
 * Construction contract — generic in `N` (the node type). Everything `create()`
 * needs, and nothing else. `browserDom` (N = Node, live DOM) implements it; the server writes
 * bytes and has no nodes, so it implements nothing of it (SDD-95).
 */
export interface Dom<N> {
  element(tag: string, ns?: Ns): N;
  text(data: string): N;
  comment(data: string): N;
  setAttr(el: N, name: string, value: string): void;
  /**
   * Write a URL attribute whose value is not known at build time (SDD-51 §3.7): `setAttr`
   * through the guard, which replaces a scheme a view may not produce (`javascript:`…) with an
   * inert value. Every adapter applies the same pure function, so the server and the browser
   * write the same bytes. The value is taken UNSTRINGIFIED: a `trustedUrl(…)` is recognised by
   * what it is, and a string carries no mark.
   */
  setUrl(el: N, name: string, value: unknown): void;
  /**
   * Replace the content of `el` with what `@raw(expr)` writes (decision 18): `htmlOf(value)`,
   * the same string on every adapter. The value is taken UNSTRINGIFIED: a `trustedHtml(…)` is
   * recognised by what it is, and anything else is written as escaped text.
   */
  setHtml(el: N, value: unknown): void;
  /**
   * Write what a spread on a native element (`<input ...resto>`) puts on it: `attrsDiff`, the
   * same function on every adapter. `next` is the spread's objects in order, `prev` the ones
   * it wrote last (`undefined` the first time), so an attribute an object no longer writes is
   * taken off. `except` are the attributes the element writes itself, which the spread leaves.
   */
  setAttrs(el: N, next: readonly unknown[], prev: readonly unknown[] | undefined, except: readonly string[]): void;
  /**
   * Put `token` in the element's class list when `on`, take it out otherwise: `class:x=@cond`.
   * Only that token moves, so a class some other code added stays. On the server the list is
   * written as the `class` attribute, and with no token left there is no attribute.
   */
  toggleClass(el: N, token: string, on: boolean): void;
  /**
   * Set one CSS property of the element from `style:property=@value`, or take it off: the value
   * is read by `styleText`, which takes it off for `null`, `undefined`, `false` and what could
   * fetch a resource. Only that property moves, so what else the `style` holds stays. On the
   * server it is written into the `style` attribute, and with nothing left there is no attribute.
   */
  setStyle(el: N, property: string, value: unknown): void;
  /**
   * Take out the tokens of `prev` that are not in `next` and put in the ones of `next`:
   * `class=@expr` and the `class` of a spread. `prev` is `''` (or `undefined`) the first time. Each
   * side is read by `classText` — a string, a number or a bigint is its text, anything else writes
   * no token — and split on ASCII white space, as the browser splits a class list.
   */
  swapClass(el: N, next: unknown, prev: unknown): void;
  removeAttr(el: N, name: string): void;
  /**
   * Write a live property of a control — `checked`, `value`, `selected` — from `name=@expr`
   * (SDD-74 §4.4). The server writes it as the attribute an interpolated value writes: `true`
   * empty, `false` and `null` absent, the rest its text. The browser writes the PROPERTY, and
   * only when the DOM holds something else: what the user typed or ticked goes back to what the
   * view says on every pass, whether or not the value moved since the last one.
   */
  setLive(el: N, name: LiveProperty, value: unknown): void;
  append(parent: N, child: N): void;
  /** `anchor.before(node)`: in the browser fires `connectedCallback`; in SSR it fixes tree order. */
  before(anchor: N, node: N): void;
  /**
   * The roots of a block in front of `ref`, or at the end of `parent` with none, in their order: a
   * node goes where it goes, a list is the blocks nested there. Back to front, each before the one
   * that follows it, and the answer is where the block begins.
   *
   * One already in its place is left alone: moving the ancestor of the focused element blurs it. And
   * one that is not among the block's `own` is not moved at all, only stepped over when it stands
   * right there: it is the level's, the same node for every row.
   */
  move(parent: N, own: readonly N[], ref: N | null, roots: readonly (N | readonly MovedBlock<N>[])[]): N | null;
  /** The nodes of a block just made, one after another in front of `ref`. */
  mount(parent: N, own: readonly N[], ref: N | null, nodes: readonly N[]): void;
  /** What a block leaves behind: its teardowns run, its nested blocks go, and then its nodes. */
  drop(own: readonly N[], teardowns: readonly (() => void)[], nested: readonly (readonly { r(): void }[])[]): void;
  remove(node: N): void;
  /**
   * Browser: `host.attachShadow({mode:'open'})`. SSR: opens `<template shadowrootmode="open">`.
   *
   * `delegatesFocus` is the one option that has to cross, and it crosses because a
   * form-associated component is not labelable without it (SDD-34 §4.5): a `<label for>`
   * outside the component would move the focus to the HOST and not to the `<input>` inside
   * its shadow root. On the server it becomes `shadowrootdelegatesfocus` on the template, so
   * the parser materialises the same shadow root the client would have opened.
   *
   * `referenceTarget` is the bridge of a control-component (decision 132): the id of the element
   * of its shadow root that what points at the host is forwarded to. On the server it becomes
   * `shadowrootreferencetarget` on the template.
   *
   * `clonable` and `serializable` are what a component's author wrote on its root template
   * (SDD-57 §6.9); on the server they become `shadowrootclonable` and `shadowrootserializable`.
   */
  attachShadow(host: N, delegatesFocus?: boolean, referenceTarget?: string, clonable?: boolean, serializable?: boolean): N;
  /**
   * The host a shadow root hangs from — the inverse of `attachShadow`.
   *
   * It belongs to `Dom<N>` and not to `DomClient<N>` because the factory that calls it is
   * the same one that runs against the SERVER adapter (SDD-15 §6.14): a call that only
   * existed on the client would break that execution. Nothing had to be added to carry it,
   * either — the shadow already knows its host on both sides (`shadow.host` in the browser,
   * the parent link `attachShadow` leaves in the SSR tree), which is why the compiler reads
   * it from here instead of taking one more position in `$props`.
   */
  host(shadow: N): N;

  /**
   * Subscribe `cb` to `type` on `node`. Returns the unsubscription (SDD-15 §3.8).
   *
   * It neither wraps `cb` nor reorders its arguments: the unsubscription is handed the
   * IDENTICAL reference, because any wrapper would add the very frame the emitted binding
   * exists not to pay (§4.5).
   */
  event(node: N, type: string, cb: (ev: Event) => void): () => void;

  /**
   * Subscribe `cb` to a bus channel (§4.4). Returns the unsubscription.
   *
   * The listener goes on the DOCUMENT, never on `host` — emitter and subscriber are
   * SIBLINGS, so a `CustomEvent` bubbling out of the emitter climbs ITS ancestors and never
   * enters the subscriber. `host` is what says WHICH document, and the handler's context is
   * the caller's business: the emitted binding calls it with the host itself.
   */
  bus(host: N, name: string, cb: (ev: Event) => void): () => void;
}

/**
 * Client contract — extends construction with what only exists in the browser:
 * fine-grained reactive mutation (`setText`/`setProp`) and traversal for
 * hydration. Only the browser implements it.
 */
/** A block nested in another: what moving its parent asks of it. */
export interface MovedBlock<N> {
  move(ref: N | null): N | null;
}

export interface DomClient<N> extends Dom<N> {
  /** Retouch the data of an existing text/comment node (the fine-grained `update()`). */
  setText(node: N, data: string): void;
  /** JS property (not an attribute): parent→child props, `.value`, signals. */
  setProp(el: N, name: string, value: unknown): void;
  /**
   * Write a live property of a control as the server writes it — its DEFAULT, the attribute —
   * once, on a control the browser creates (SDD-85 §4.2): `checked` and `selected` present or
   * absent, the `value` attribute of an `<input>` and the text of a `<textarea>`. A control that
   * has not been touched shows its default, so its state follows; `setLive` goes on writing the
   * state, never this. The default of a `<select>` is `selectDefault`, its own piece, so the
   * adapter every page loads carries no `<select>` (decision 42).
   */
  setDefault(el: N, name: LiveProperty, value: unknown): void;
  firstChild(node: N): N | null;
  nextSibling(node: N): N | null;
  previousSibling(node: N): N | null;
  childAt(node: N, index: number): N | null;
  /**
   * Element-only traversal — how hydration actually walks a level.
   *
   * A tree that goes through HTML and back does not preserve text-node boundaries:
   * two adjacent text nodes serialize to one run of characters and the parser hands
   * back ONE node. Elements have no such ambiguity, so an element cursor is the only
   * position that survives the round trip. Text is reached from the element beside
   * it, not by counting.
   */
  firstElementChild(node: N): N | null;
  nextElementSibling(node: N): N | null;
  /**
   * The other end of a level, for the text that no element follows: with the element
   * cursor spent, an interpolated run is the parent's last node — everything after it
   * is text, and text adjacent to text is the same node.
   */
  lastChild(node: N): N | null;
  /**
   * The text node an interpolated run adopts: `found` when it IS one, or a new empty one put
   * before `before` (at the end when `null`). An interpolation the server painted as `''`
   * leaves no node in the HTML — there is nothing to serialize — so the run is not there to be
   * found, and what stands in its place is the next node, or nothing.
   */
  textAt(parent: N, found: N | null, before: N | null): N;
}
