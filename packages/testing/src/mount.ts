/**
 * `mount`: one component, in happy-dom, by either of the two roads a shadow root is born on
 * (§3.2, §4.2, §4.3).
 *
 * - `'ssr'`: a host page instantiates it, the page is painted to HTML as `vite dev` paints a
 *   route, the HTML becomes the document with its declarative shadow roots applied, and
 *   hydration is installed. Its props travel as literals of that page, so they have to be JSON.
 * - `'client'`: its `?client` chunk defines the tag, and the harness creates it as a parent
 *   creates a child at runtime — `createElement`, then the props in the order the component
 *   declares them.
 */

import { isDeepStrictEqual } from 'node:util';
import { graphRegistry, type ComponentDeclaredProps } from '@fudic/compiler';
import { cached } from './cache.js';
import { FILE_EXPORT } from './constants.js';
import { hostAttribute, pageShell, showPage } from './document.js';
import { graphOf } from './graph.js';
import { HOST_LAYOUT_NAME, hostLayout, hostPage } from './host.js';
import { chunkMap, hydrate, type ChunkMap } from './hydrate.js';
import { renderPage } from './page.js';
import { localized, projectOf } from './project.js';
import { settled, track } from './pending.js';
import type { ProviderOverride } from './providers.js';
import { serverRoot } from './api.js';
import { enterWorld, harnessOf, type Harness, type WorldOptions } from './session.js';
import { explainUnregistered } from './unregistered.js';
import { enterLocale } from './upgrade.js';

/** What `import * as X from './x.fud'` gives in the `fudic` environment. */
export interface FudModule {
  readonly tag: string;
  readonly css: string;
  readonly render: (...args: never[]) => unknown;
  /** The file it was compiled from (§4.2). Only in the `fudic` environment. */
  readonly [FILE_EXPORT]: string;
}

/** The part of a module `mount` reads: its tag and its file. */
export type MountTarget = Pick<FudModule, 'tag' | typeof FILE_EXPORT>;

export interface MountOptions<P> extends WorldOptions {
  /** Its props; a case of its fixture as it is, `$content` (its children, as HTML) included. */
  readonly props?: P;
  /** `'ssr'` (by default): the server's HTML, DSD and hydration. `'client'`: `createElement`. */
  readonly via?: 'ssr' | 'client';
  /** The URL of the page it lives in. `/` by default. */
  readonly url?: string;
}

export interface Mounted<P> extends Harness {
  /** The component's element. */
  readonly host: HTMLElement;
  /** Its shadow root. */
  readonly root: ShadowRoot;
  /** Change props as a parent would, and wait for the repaint. */
  props(next: Partial<P>): Promise<void>;
  unmount(): void;
}

/** What a parent calls on the element of a component (SDD-17, entry points 2 and 3). */
interface ComponentElement extends HTMLElement {
  c(props: readonly unknown[]): void;
  u(props: readonly unknown[]): void;
}

/** The slots before the props in the payload `u` takes: the DOM adapter and the shadow root. */
const PAYLOAD_OFFSET = 2;

/** The props `tag` declares, in the order its payload carries them. */
function declaredProps(file: string, tag: string): readonly ComponentDeclaredProps[] {
  // `file` is `tag`'s own module, so its registry always knows it.
  return graphRegistry(graphOf(file)).propsOf!(tag)!;
}

/**
 * The position of each prop of `props`, with its value as a parent hands it — a callback as the
 * cell that reads it, `() => fn`, which is what the child calls to reach it (finding 70) — or an
 * error naming the one `tag` does not declare.
 */
function positions(tag: string, declared: readonly ComponentDeclaredProps[], props: object): [number, unknown][] {
  return Object.entries(props).map(([name, value]) => {
    const at = declared.findIndex((prop) => prop.name === name);
    if (at === -1) throw new Error(`<${tag}> declares no prop "${name}"`);
    return [at, declared[at]!.channel === 'fn' ? () => value : value];
  });
}

/**
 * Fail when `props` leaves out a prop `tag` requires: rendered without it, the component breaks
 * wherever it reads it, with an error about the template instead of the test (finding 140).
 */
function assertRequired(tag: string, declared: readonly ComponentDeclaredProps[], props: object): void {
  const missing = declared.filter((prop) => prop.required && !Object.hasOwn(props, prop.name)).map((prop) => `"${prop.name}"`);
  if (missing.length > 0) {
    throw new Error(`mount(<${tag}>) needs the prop${missing.length === 1 ? '' : 's'} ${missing.join(', ')}: pass ${missing.length === 1 ? 'it' : 'them'} in props`);
  }
}

/**
 * A `Date` as `fud-state` carries it, at any depth: its milliseconds (SDD-61 §4.4). `this[key]`
 * and not `field`, which `Date.prototype.toJSON` has already turned into text.
 */
function marked(this: Record<string, unknown>, key: string, field: unknown): unknown {
  const raw = this[key];
  return raw instanceof Date ? { $d: raw.getTime() } : field;
}

/** The reverse, as `@fudic/core` reads the block: an object with `$d` and nothing else. */
function revived(_key: string, field: unknown): unknown {
  const keys = typeof field === 'object' && field !== null ? Object.keys(field) : [];
  return keys.length === 1 && keys[0] === '$d' ? new Date((field as { $d: number }).$d) : field;
}

/**
 * Fail unless `value` is JSON: what the server renders for a prop travels to the browser in
 * the hydration state, and a value that does not survive `JSON` arrives as something else.
 * A `Date` survives: the hydration state marks it.
 */
function assertJson(tag: string, name: string, value: unknown): void {
  const json = JSON.stringify(value, marked) as string | undefined;
  if (json === undefined || !isDeepStrictEqual(JSON.parse(json, revived), value)) {
    throw new Error(
      `mount(<${tag}>): prop "${name}" is not JSON, and via 'ssr' renders it on the server — mount it with via: 'client'`,
    );
  }
}

/**
 * The host page of `component` with `props` named on it, painted to HTML: one page per
 * component and set of prop names, compiled once, whatever values each test hands it — the page
 * takes them from its `data`. Its components are noted, so their server functions answer.
 *
 * `signals`: the props that cross as a `Signal`, handed by name, as a parent hands its own — a
 * `signal` of the page with the value the test's holds now (finding 70). Only the client road
 * names them, and keeps nothing the server painted inside the host: on the server road they are
 * no JSON, and `mount` has said so already.
 */
async function paintHost(component: MountTarget, props: object, url: string, signals: ReadonlySet<string> = new Set()): Promise<string> {
  const { tag } = component;
  const local = (name: string): string => `prop_${name}$`;
  const attrs = Object.keys(props).map((name) =>
    signals.has(name) ? ` .${name}=@${local(name)}` : ` .${name}=@(data[${JSON.stringify(name)}])`,
  );
  const named = [...signals].filter((name) => Object.hasOwn(props, name));
  const code =
    named.length === 0
      ? undefined
      : ['import { signal } from "@fudic/core";', ...named.map((name) => `const ${local(name)} = signal(data[${JSON.stringify(name)}]());`)].join('\n');
  // The layout every host page links, beside it in the cache (SDD-88), named by its content:
  // a project that changes its language gets a new one rather than a stale file.
  const layout = cached(HOST_LAYOUT_NAME, 'fud', hostLayout(projectOf().lang));
  const page = cached(
    'mount',
    'fud',
    hostPage(
      { links: [{ rel: 'component', href: component[FILE_EXPORT] }], ...(code === undefined ? {} : { code }), body: `<${tag}${attrs.join('')}></${tag}>` },
      layout.slice(layout.lastIndexOf('/') + 1),
    ),
  );
  return renderPage(localized(page), { hasDi: true }, '/', url, props);
}

async function viaSsr(
  component: MountTarget,
  props: object,
  url: string,
  chunks: ChunkMap,
  providers: readonly ProviderOverride[],
): Promise<ComponentElement> {
  const { tag } = component;
  for (const [name, value] of Object.entries(props)) assertJson(tag, name, value);
  const body = showPage(await paintHost(component, props, url));
  hydrate(body, chunks, providers);
  return body.querySelector<ComponentElement>(tag)!;
}

async function viaClient(
  component: MountTarget,
  props: object,
  url: string,
  declared: readonly ComponentDeclaredProps[],
  chunks: ChunkMap,
  providers: readonly ProviderOverride[],
): Promise<ComponentElement> {
  const { tag } = component;
  // The page around it: its `<head>` carries the stylesheets the component adopts by specifier,
  // and the host the server painted says which ones (`data-fud-adopt`). Painted with the props as
  // they are, in this process — without them a required one, a `Signal`, breaks the paint — but
  // a callback, which a paint never calls; nothing painted inside the host is kept (finding 70).
  const byName = new Map(declared.map((prop) => [prop.name, prop.channel]));
  const painted = Object.fromEntries(Object.entries(props).filter(([name]) => byName.get(name) !== 'fn'));
  const signals = new Set(declared.filter((prop) => prop.channel === 'signal').map((prop) => prop.name));
  const html = await paintHost(component, painted, url, signals);
  const body = pageShell(html);
  // The runtime every page has, over a page that painted nothing: what a child this component
  // creates is raised with — its definition, asked for by its tag — and the container tree, which
  // with no tree printed stands from a lone root, with the overrides in it.
  hydrate(body, chunks, providers);
  await settled();
  // Every component has a `?client` chunk, and importing it defines the tag.
  await track(import(/* @vite-ignore */ chunks.get(tag)!));
  const payload: unknown[] = Array.from({ length: declared.length });
  for (const [at, value] of positions(tag, declared, props)) payload[at] = value;
  // As a parent creates a child (SDD-17, entry point 2): the element, the sheets it adopts, and
  // its props in the order it declares them.
  const host = document.createElement(tag) as ComponentElement;
  const adopt = hostAttribute(html, tag, 'data-fud-adopt');
  if (adopt !== null) host.setAttribute('data-fud-adopt', adopt);
  host.c(payload);
  body.append(host);
  return host;
}

/** Mount `component` and hand back what a test reads and drives. */
export async function mount<P extends object = Record<string, unknown>>(
  component: MountTarget,
  options: MountOptions<P> = {},
): Promise<Mounted<P>> {
  // `$content` is the children of a case of the fixture, not a prop: written inside the host,
  // as the bench does, so a case is mounted as it is (finding 120).
  const { $content: content, ...props } = (options.props ?? {}) as Record<string, unknown>;
  const url = options.url ?? '/';
  const providers = enterWorld(options, url);
  await serverRoot();
  const declared = declaredProps(component[FILE_EXPORT], component.tag);
  // Checked before anything is painted: a prop the component does not declare is the test's
  // mistake, whichever road it takes.
  positions(component.tag, declared, props);
  assertRequired(component.tag, declared, props);
  const page =graphOf(component[FILE_EXPORT]).components.values();
  const chunks = chunkMap([{ tag: component.tag, path: component[FILE_EXPORT] }, ...page]);
  enterLocale(projectOf().locale, chunks.keys());
  // A provided service the test does not give fails in the render; the error says who injects it
  // and how the test gives it (finding 86).
  const host = await (options.via === 'client'
    ? viaClient(component, props, url, declared, chunks, providers)
    : viaSsr(component, props, url, chunks, providers)
  ).catch((error: unknown) => {
    throw explainUnregistered(error, component[FILE_EXPORT], component.tag);
  });
  if (content !== undefined) host.insertAdjacentHTML('beforeend', String(content));
  await settled();
  const root = host.shadowRoot!;
  // Onto the harness, not spread from it: `invalidated` is a getter, and a spread would freeze it.
  return Object.assign(harnessOf(root), {
    host,
    root,
    async props(next: Partial<P>) {
      const payload: unknown[] = [];
      for (const [at, value] of positions(component.tag, declared, next)) payload[PAYLOAD_OFFSET + at] = value;
      host.u(payload);
      await settled();
    },
    unmount() {
      host.remove();
    },
  });
}

/**
 * The HTML the server answers for `component` with `props` — the whole host page — without a
 * DOM (§3.4): the contract a test reads with `toContainTemplate`. Its props are JSON, as they
 * are on the server road.
 */
export async function renderToHtml<P extends object = Record<string, unknown>>(
  component: MountTarget,
  options: { readonly props?: P; readonly url?: string } = {},
): Promise<string> {
  const props: object = options.props ?? {};
  const declared = declaredProps(component[FILE_EXPORT], component.tag);
  positions(component.tag, declared, props);
  assertRequired(component.tag, declared, props);
  for (const [name, value] of Object.entries(props)) assertJson(component.tag, name, value);
  return paintHost(component, props, options.url ?? '/');
}
