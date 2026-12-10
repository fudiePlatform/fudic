/**
 * Upgrading an element in place, as a browser does it.
 *
 * In a browser, `customElements.define` upgrades every connected instance of the tag IN
 * PLACE: the same element, now of its class, with the shadow root the parser gave it. happy-dom
 * instead REPLACES each one with a new element and leaves the shadow root behind with the old
 * one — so a host the server painted would come up empty, and the runtime, which snapshots the
 * instances when a gesture starts and defines the tag afterwards, would hand its state to an
 * element that is no longer in the page.
 *
 * While the environment lives, `define` is wrapped: happy-dom's replacements for the tag are
 * withdrawn before it runs, and each connected instance is then upgraded where it stands —
 * its class's constructor run on that very element, as the upgrade algorithm does.
 *
 * And `upgrade`, which happy-dom leaves empty, does what a browser's does: an element of a tag
 * defined by then becomes an instance of it. It is how a child a component creates comes alive
 * (SDD-85 §4.2): cloned from a template parsed before its tag was defined, it is a plain element
 * in happy-dom, and `live` raises it with `upgrade`.
 *
 * And a page of each locale has a registry of its own, as a browser loads each page with one. In
 * an app with two locales each compiles its own module of a component, and both define the same
 * tag; a test file keeps one window for all its pages. So a definition belongs to the locale of
 * the page that made it: before a page of another locale is parsed, its components' tags are
 * taken out of the registry, and a page of the first locale puts its definitions back.
 */

/** What waits for a tag to be defined: a `whenDefined`, or happy-dom's replacer of an instance. */
type Waiting = ((...args: never[]) => unknown)[];

/** A definition as `define` was handed it, to put back in the registry. */
interface Definition {
  readonly ctor: CustomElementConstructor;
  readonly options: ElementDefinitionOptions | undefined;
}

/** happy-dom's name for the callback that replaces an instance once its tag is defined. */
const REPLACER = /onCustomElementConnected/u;

/** Every element under `root`, shadow roots included. */
function* deep(root: ParentNode): Generator<Element> {
  for (const el of root.querySelectorAll('*')) {
    yield el;
    if (el.shadowRoot !== null) yield* deep(el.shadowRoot);
  }
}

/** The class in `ctor`'s chain that extends `HTMLElement` directly. */
function topOf(ctor: CustomElementConstructor): object {
  let top: object = ctor;
  while (Object.getPrototypeOf(top) !== HTMLElement) top = Object.getPrototypeOf(top) as object;
  return top;
}

/**
 * Run `ctor` on `el`: its `super()` hands back `el` itself, so every field and every
 * constructor of the chain lands on the element that is already in the page.
 */
function upgradeInPlace(el: Element, ctor: CustomElementConstructor): void {
  const top = topOf(ctor);
  Object.setPrototypeOf(top, function (this: unknown) {
    return el;
  });
  try {
    Reflect.construct(ctor, []);
  } finally {
    Object.setPrototypeOf(top, HTMLElement);
  }
  Object.setPrototypeOf(el, ctor.prototype as object);
}

/** The happy-dom whose internals this module was written against. */
export const HAPPY_DOM = '20.10.6';

/**
 * One of happy-dom's maps inside the registry — `callbacks`, what waits for each tag; `registry`,
 * the definitions by tag; `classRegistry`, the tags by class — or an error when it is not there.
 */
function internal<K, V>(registry: CustomElementRegistry, name: string): Map<K, V> {
  const key = Object.getOwnPropertySymbols(registry).find((s) => s.description === name);
  const map = key === undefined ? undefined : (registry as unknown as Record<symbol, unknown>)[key];
  if (!(map instanceof Map)) {
    throw new Error(
      `@fudic/testing upgrades custom elements in place through happy-dom ${HAPPY_DOM}'s registry, ` +
        `and this happy-dom keeps no ${name} list there: install happy-dom ` + HAPPY_DOM,
    );
  }
  return map as Map<K, V>;
}

/**
 * Where `upgradeInPlaceOnDefine` leaves, on the registry it wrapped, how to make it the one a page
 * of a locale sees. On the registry and not in this module: the setup and a `mount` may hold two
 * copies of the module — the package's source and its build — and share only the window.
 */
const ENTER_LOCALE = Symbol.for('fudic.testing.enterLocale');

type EnterLocale = (locale: string | undefined, tags: Iterable<string>) => void;

/**
 * The page about to be shown is of `locale` (none in an app with fewer than two), with the
 * components `tags`: each is defined as its locale defined it on an earlier page, or not at all
 * when only another locale did. A tag no page of this file loads — a library's — is left alone.
 */
export function enterLocale(locale: string | undefined, tags: Iterable<string>, registry: CustomElementRegistry = customElements): void {
  (registry as unknown as Record<symbol, EnterLocale>)[ENTER_LOCALE]!(locale, tags);
}

/** Whether `el` is an element of a tag `registry` defines that is not an instance of it yet. */
function pending(el: Element, registry: CustomElementRegistry): CustomElementConstructor | undefined {
  const ctor = registry.get(el.localName);
  return ctor !== undefined && Object.getPrototypeOf(el) === HTMLElement.prototype ? ctor : undefined;
}

/** Wrap `registry.define` and `registry.upgrade` so they upgrade in place. Once per environment. */
export function upgradeInPlaceOnDefine(registry: CustomElementRegistry = customElements): void {
  const callbacks = internal<string, Waiting>(registry, 'callbacks');
  const byTag = internal<string, unknown>(registry, 'registry');
  const byClass = internal<CustomElementConstructor, string>(registry, 'classRegistry');
  const define = registry.define.bind(registry);
  /** The locale of the page shown now, and what each locale defined, by tag. */
  let locale: string | undefined;
  const byLocale = new Map<string | undefined, Map<string, Definition>>();
  const definitionsOf = (at: string | undefined): Map<string, Definition> => {
    const found = byLocale.get(at) ?? new Map<string, Definition>();
    byLocale.set(at, found);
    return found;
  };
  /** `define` itself, for the page shown now, without happy-dom's replacements for the tag. */
  const defineHere = (name: string, ctor: CustomElementConstructor, options: ElementDefinitionOptions | undefined): void => {
    const waiting = callbacks.get(name);
    // Only the replacements go: a `whenDefined` waits in the same list and must still resolve.
    if (waiting !== undefined) callbacks.set(name, waiting.filter((cb) => !REPLACER.test(cb.name)));
    define(name, ctor, options);
    definitionsOf(locale).set(name, { ctor, options });
  };
  /** Take `name` out of the registry, as if no page had defined it. */
  const withdraw = (name: string): void => {
    byClass.delete(registry.get(name)!);
    byTag.delete(name);
  };
  registry.define = (name, ctor, options) => {
    defineHere(name, ctor, options);
    for (const el of deep(document)) {
      if (el.localName === name && Object.getPrototypeOf(el) === HTMLElement.prototype) upgradeInPlace(el, ctor);
    }
  };
  (registry as unknown as Record<symbol, EnterLocale>)[ENTER_LOCALE] = (next, tags) => {
    locale = next;
    for (const name of tags) {
      const ctor = registry.get(name);
      const own = definitionsOf(next).get(name);
      // Defined as this locale defined it, or by no page yet: nothing to change.
      if (ctor === own?.ctor) continue;
      if (ctor !== undefined) withdraw(name);
      // Another locale's definition goes before the page is parsed: its instances are plain
      // elements, as in a page that has not loaded the tag, and the page's own module defines it.
      if (own !== undefined) defineHere(name, own.ctor, own.options);
    }
  };
  registry.upgrade = (root) => {
    if (!('querySelectorAll' in root)) return; // a text or a comment holds no element
    for (const el of root instanceof Element ? [root, ...deep(root)] : deep(root as ParentNode)) {
      const ctor = pending(el, registry);
      if (ctor !== undefined) upgradeInPlace(el, ctor);
    }
  };
}
