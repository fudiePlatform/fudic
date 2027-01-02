/**
 * `browserDom` — the client adapter over the native DOM (SDD-14 §4.2). The only
 * adapter that implements the full `DomClient<Node>` surface: construction plus
 * reactive mutation plus hydration traversal.
 *
 * A direct wrapper (a validated *idea* from the 2019 prototype, never its code):
 * every method is a one-liner over a DOM primitive. No policy lives here.
 */

import { NS, type Ns } from './ns.js';
import { type DomClient, type LiveProperty, type MovedBlock } from './dom.js';
import { guardUrl, iconUrl } from './url.js';
import { htmlOf } from './html.js';
import { trustedHtmlOf } from './trusted.js';
import { attrsDiff } from './attrs.js';
import { styleText } from './styles.js';
import { classDiff, type ClassDiff } from './classes.js';

/**
 * A class change on the element's own list: no other token is touched. An empty side is not
 * called at all: on an element with a class, `add()` with no tokens still rewrites the attribute,
 * which is a mutation every observer sees for nothing.
 */
function applyClass(el: Element, diff: ClassDiff): void {
  // Only the tokens that change: `classList.add` of a token already there still rewrites the
  // attribute, and a spread re-diffs on every change of its component — a write per keystroke
  // that a `MutationObserver` or a CSS transition on `[class]` would see.
  const list = el.classList;
  const remove = diff.remove.filter((token) => list.contains(token));
  const add = diff.add.filter((token) => !list.contains(token));
  if (remove.length > 0) list.remove(...remove);
  if (add.length > 0) list.add(...add);
}

/** The sprite of the page as it is now, off the preload its `<head>` has; `''` when it has none. */
const pageSprite = (): string => document.querySelector('link[data-fud-icons]')?.getAttribute('href') ?? '';

/** One root of a block in front of `ref`, and the reference for the root before it (`DomClient.move`). */
function place(parent: Node, own: readonly Node[], ref: Node | null, node: Node): Node | null {
  const there = ref === null ? parent.lastChild === node : node.nextSibling === ref;
  if (!own.includes(node)) return there ? node : ref;
  if (there) return node;
  if (ref === null) parent.appendChild(node);
  else (ref as ChildNode).before(node);
  return node;
}

export const browserDom: DomClient<Node> = {
  element(tag: string, ns: Ns = 'html'): Node {
    return ns === 'html'
      ? document.createElement(tag)
      : document.createElementNS(NS[ns], tag);
  },
  text(data: string): Node {
    return document.createTextNode(data);
  },
  comment(data: string): Node {
    return document.createComment(data);
  },

  setAttr(el: Node, name: string, value: string): void {
    (el as Element).setAttribute(name, value);
  },
  setUrl(el: Node, name: string, value: unknown): void {
    const tag = (el as Element).localName;
    const url = guardUrl(tag, name, value);
    (el as Element).setAttribute(name, tag === 'use' ? iconUrl(url, pageSprite()) : url);
  },
  setHtml(el: Node, value: unknown): void {
    // Through the `fudic` policy: under Trusted Types a plain string is refused (SDD-84 §4.6).
    (el as Element).innerHTML = trustedHtmlOf(htmlOf(value));
  },
  setAttrs(el: Node, next: readonly unknown[], prev: readonly unknown[] | undefined, except: readonly string[]): void {
    const element = el as Element;
    const diff = attrsDiff(element.localName, next, prev, except);
    for (const name of diff.remove) element.removeAttribute(name);
    for (const [name, value] of diff.set) element.setAttribute(name, value);
    applyClass(element, diff.class);
  },
  toggleClass(el: Node, token: string, on: boolean): void {
    // Only a change is written, for the reason `applyClass` gives: the first pass of a created
    // element toggles every `class:` that is off, and a browser leaves the list alone for those
    // while happy-dom writes `class=""` — the tests would see a tree no browser builds.
    const list = (el as Element).classList;
    if (list.contains(token) !== on) list.toggle(token, on);
  },
  setStyle(el: Node, property: string, value: unknown): void {
    const style = (el as HTMLElement).style;
    const text = styleText(value);
    // Only a change, for the reason `toggleClass` gives.
    if (text === null) {
      if (style.getPropertyValue(property) !== '') style.removeProperty(property);
    } else if (style.getPropertyValue(property) !== text) {
      style.setProperty(property, text);
    }
  },
  swapClass(el: Node, next: unknown, prev: unknown): void {
    applyClass(el as Element, classDiff(next, prev));
  },
  removeAttr(el: Node, name: string): void {
    (el as Element).removeAttribute(name);
  },
  setLive(el: Node, name: LiveProperty, value: unknown): void {
    const control = el as unknown as Record<LiveProperty, unknown>;
    // The same reading the attribute gets: `false` and `null` write none, `true` the empty one.
    const next = name === 'value' ? (value === true || value === false || value == null ? '' : String(value)) : value !== false && value != null;
    if (control[name] !== next) control[name] = next;
  },
  append(parent: Node, child: Node): void {
    parent.appendChild(child);
  },
  before(anchor: Node, node: Node): void {
    (anchor as ChildNode).before(node);
  },
  move(parent: Node, own: readonly Node[], ref: Node | null, roots: readonly (Node | readonly MovedBlock<Node>[])[]): Node | null {
    let at = ref;
    for (const root of roots.toReversed()) {
      if (Array.isArray(root)) for (const block of (root as readonly MovedBlock<Node>[]).toReversed()) at = block.move(at);
      else at = place(parent, own, at, root as Node);
    }
    return at;
  },
  mount(parent: Node, own: readonly Node[], ref: Node | null, nodes: readonly Node[]): void {
    for (const node of nodes) place(parent, own, ref, node);
  },
  drop(own: readonly Node[], teardowns: readonly (() => void)[], nested: readonly (readonly { r(): void }[])[]): void {
    for (const off of teardowns) off();
    for (const blocks of nested) for (const block of blocks) block.r();
    for (const node of own) (node as ChildNode).remove();
  },
  remove(node: Node): void {
    (node as ChildNode).remove();
  },
  attachShadow(
    host: Node,
    delegatesFocus = false,
    referenceTarget?: string,
    clonable = false,
    serializable = false,
  ): Node {
    const el = host as Element;
    // Idempotent: reuse an existing shadow root (e.g. one built by DSD).
    if (el.shadowRoot !== null) return el.shadowRoot;
    // `referenceTarget` is not in every `lib` yet; a browser without the bridge ignores it.
    const init: ShadowRootInit & { referenceTarget?: string } = { mode: 'open', delegatesFocus };
    if (referenceTarget !== undefined) init.referenceTarget = referenceTarget;
    // Only when asked for: the init of every shadow root that did not ask stays what it was.
    if (clonable) init.clonable = true;
    if (serializable) init.serializable = true;
    return el.attachShadow(init);
  },
  host(shadow: Node): Node {
    return (shadow as ShadowRoot).host;
  },

  event(node: Node, type: string, cb: (ev: Event) => void): () => void {
    // The SAME reference goes to both calls. Wrapping `cb` to normalize anything would add
    // a frame per dispatch to every binding in the page, and there is nothing to normalize.
    node.addEventListener(type, cb);
    return () => {
      node.removeEventListener(type, cb);
    };
  },
  bus(host: Node, name: string, cb: (ev: Event) => void): () => void {
    // `ownerDocument` and not the global `document`: the same node in any real page, and
    // the only one that exists when the host lives in a document that is not the global one
    // (a test harness, a render off the main document). The semantics SDD-15 §4.4 fixes —
    // a guaranteed common ancestor of the page — are kept whole.
    const doc = host.ownerDocument ?? document;
    doc.addEventListener(name, cb);
    return () => {
      doc.removeEventListener(name, cb);
    };
  },

  setText(node: Node, data: string): void {
    (node as CharacterData).data = data;
  },
  setProp(el: Node, name: string, value: unknown): void {
    (el as unknown as Record<string, unknown>)[name] = value;
  },
  setDefault(el: Node, name: LiveProperty, value: unknown): void {
    const control = el as Element;
    // The server's reading: `true` empty, `false` and `null` none, the rest its text.
    const text = value === false || value == null ? null : value === true ? '' : String(value);
    // A `<select>` is not here: the compiler calls `selectDefault`, its own piece, so a page with
    // no `<select>` does not carry the walk over its options (decision 42).
    if (name === 'value' && control.localName === 'textarea') {
      (control as HTMLTextAreaElement).defaultValue = text ?? '';
    } else if (text === null) {
      control.removeAttribute(name);
    } else {
      control.setAttribute(name, text);
    }
  },
  firstChild(node: Node): Node | null {
    return node.firstChild;
  },
  nextSibling(node: Node): Node | null {
    return node.nextSibling;
  },
  previousSibling(node: Node): Node | null {
    return node.previousSibling;
  },
  childAt(node: Node, index: number): Node | null {
    return node.childNodes[index] ?? null;
  },
  firstElementChild(node: Node): Node | null {
    return (node as ParentNode).firstElementChild;
  },
  nextElementSibling(node: Node): Node | null {
    return (node as Element).nextElementSibling;
  },
  lastChild(node: Node): Node | null {
    return node.lastChild;
  },
  textAt(parent: Node, found: Node | null, before: Node | null): Node {
    if (found !== null && found.nodeType === 3) return found; // Node.TEXT_NODE
    // `ownerDocument` for the reason `bus` gives: the parent's document, not the global one.
    const text = (parent.ownerDocument ?? document).createTextNode('');
    parent.insertBefore(text, before);
    return text;
  },
};
