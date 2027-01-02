/**
 * The client chunks: one ES module per component, carrying its `static c($props)` factory
 * and its `customElements.define` (SDD-15 §3.7, §6.8).
 *
 * **Every component gets one, with no level filter.** A component has no level of its own:
 * one that is N1 in isolation becomes N3 the moment an ancestor hands it a reactive prop,
 * and a component's `.fud` cannot see the page it is used in. Worse, the decision is not the
 * build's to make at all — rendering happens in two places, and in both of them it happens
 * WITH DATA: the server (or the edge) at request time, and the Service Worker at navigation
 * time. What a template paints is not known until the data reaches it, so the chunk has to
 * exist before anyone can ask who hydrates. A chunk nobody requests costs nothing.
 *
 * There is no map from tag to chunk URL, and there is not going to be one: the URL of a
 * tag's hydration chunk is derivable from the manifest alone through
 * `createUrlResolver(base, build).hydrateUrl(tag)` (SDD-27 §4.1). What the page does publish
 * is the `data-fud-id` of each hydratable instance and the three JSON blocks (SDD-15 §3.1,
 * §3.3–§3.5), which the render writes; this module only emits the files and names them.
 */

import {
  eagerTags,
  fudBus,
  fudTree,
  hasDependencyInjection,
  pageHydratableTags,
  inParts,
  iocName,
  isReactiveRoute,
  needsRuntime,
  ownsContainer,
  usesDependencyInjection,
  type ResolveIo,
  type TagMap,
} from '@fudic/compiler';
import { safeName } from '@fudic/transport';
import { type RouteBuild } from './discover.js';
import { graphOf } from './build-memory.js';
import { CLIENT_NAME_PREFIX } from './constants.js';

/** The query that turns a component id into its client chunk: `<path>.fud?client`. */
export const CLIENT_QUERY = 'client';

/** The module id of a component's client chunk. */
export const clientId = (path: string): string => `${path}?${CLIENT_QUERY}`;

/**
 * The query that turns a component id into its IoC module: `<path>.fud?ioc` (SDD-38 §4.5).
 *
 * A separate artifact from `?client`, and it has to be: the component that declares a
 * provider may be N1 and have no client chunk anyone ever fetches, while its factory still
 * has to reach the browser. Two consumers, two files.
 */
export const IOC_QUERY = 'ioc';

/** The module id of a component's IoC module. */
export const iocId = (path: string): string => `${path}?${IOC_QUERY}`;

/**
 * The chunk NAME of an IoC module: the tag plus `.ioc`, in the same directory the hydration
 * chunks live in.
 *
 * Same directory on purpose — the browser derives its URL with the very `resolveChunk` it
 * already holds, handing it `"<tag>.ioc"` where it would hand a tag. No second resolver, no
 * second map, and nothing new in the manifest.
 */
export const iocChunkName = (tag: string): string => `${CLIENT_NAME_PREFIX}/${iocName(tag)}`;

/**
 * The chunk NAME, which decides the output path: `assets/h/<tag>-<hash>.js`. Its own
 * directory, because the next stage keys these by tag and a flat `assets/` would mix them
 * with the render chunks that share the same tag names.
 */
export const clientChunkName = (tag: string): string => `${CLIENT_NAME_PREFIX}/${tag}`;

/** A component that gets a client chunk. */
export interface ClientChunk {
  readonly tag: string;
  /** Absolute path to the component's `.fud`. */
  readonly path: string;
  /** Whether it declares a provider, and so also gets an IoC module (SDD-38 §4.5). */
  readonly owns: boolean;
  /** Whether it injects or provides at all — what decides that the app carries DI. */
  readonly usesDi: boolean;
}

/**
 * Every component reachable from the built routes, deduped by tag and in a stable order.
 *
 * Reachability is the graph, not the directory: `resolveDocument` follows
 * `<link rel="component">` transitively AND through the layout chain, so a component used
 * only by a layout, or only by another component, is found. An EXCLUDED route contributes
 * nothing — it is not in the build — but a component it shares with a published one is
 * still found through that one.
 */
export function discoverComponents(
  builds: readonly RouteBuild[],
  io: ResolveIo,
): readonly ClientChunk[] {
  const byTag = new Map<string, ClientChunk>();
  for (const rb of builds) {
    if (rb.decision.mode === 'excluded') {
      continue;
    }
    for (const comp of graphOf(rb.absPath, io).components.values()) {
      if (!byTag.has(comp.tag)) {
        byTag.set(comp.tag, {
          tag: comp.tag,
          path: comp.path,
          owns: ownsContainer(comp),
          usesDi: usesDependencyInjection(comp),
        });
      }
    }
  }
  // Sorted, so the same project emits the same chunk list twice running: the order the
  // graph happens to be walked in is not a fact anyone should be able to observe.
  return [...byTag.values()].sort((a, b) => a.tag.localeCompare(b.tag));
}

/**
 * Whether the route at `absPath` reaches a single DI call.
 *
 * Asked per route because the wrapper is per route: a route without one opens no container,
 * imports nothing of the injector and publishes no map.
 */
export function routeUsesDi(absPath: string, io: ResolveIo): boolean {
  return hasDependencyInjection(graphOf(absPath, io));
}

/**
 * Whether the route at `absPath` has anything to hydrate, and therefore a coordinator
 * (SDD-45 §4.4).
 *
 * Asked with the EMIT's own predicate and not with a second one. The head writes the runtime
 * tag under exactly this condition, so a build that disagreed would either emit a tag for a
 * file nobody wrote or write a file no page ever names — and both are silent.
 */
export function routeHydrates(absPath: string, io: ResolveIo): boolean {
  const doc = graphOf(absPath, io);
  return needsRuntime(
    pageHydratableTags(doc),
    hasDependencyInjection(doc),
    isReactiveRoute(doc),
  );
}

/** Whether the route at `absPath` goes out in parts (SDD-70): the emit's own predicate. */
export function routeInParts(absPath: string, io: ResolveIo): boolean {
  return inParts(graphOf(absPath, io).entry);
}

/**
 * Everything a route's page RAISES at load, by the name the runtime asks for it: what
 * `raiseEager` brings up, computed over the same maps it walks.
 *
 * For each tag of `fud-eager`, its outermost owners in the static tree of the route — the
 * runtime climbs to the outermost `[data-fud-id]` — and, from each, the closure through
 * `fud-tree` (the subtree a cascade raises) and `fud-bus` (the receivers raised before it). A
 * reactive route claims the `<body>`, which is then the outermost owner of everything: the
 * route comes up, and with it what it hands a value to. The marked tags themselves are in it
 * too, because the runtime raises each instance after its owner.
 *
 * Empty when nothing is eager: then nothing comes up until a gesture or the viewport asks.
 */
export function loadRaisedTags(
  eager: readonly string[],
  tree: TagMap,
  bus: TagMap,
  routeName?: string,
): readonly string[] {
  if (eager.length === 0) return [];
  const parents = new Map<string, string[]>();
  for (const [parent, children] of Object.entries(tree)) {
    if (parent === routeName) continue;
    for (const child of children) parents.set(child, [...(parents.get(child) ?? []), parent]);
  }
  const roots = (tag: string, seen: Set<string>): readonly string[] => {
    const up = (parents.get(tag) ?? []).filter((p) => !seen.has(p));
    if (up.length === 0) return [tag];
    for (const p of up) seen.add(p);
    return up.flatMap((p) => roots(p, seen));
  };
  const marked = eager.filter((tag) => tag !== routeName);
  // Under a reactive route the `<body>` is the outermost owner of every instance, so what comes
  // up is the route and then each marked instance; otherwise the root of each one's chain.
  const start =
    routeName === undefined
      ? marked.flatMap((tag) => [...roots(tag, new Set([tag])), tag])
      : [routeName, ...marked];
  const out = new Set<string>();
  const visit = (tag: string): void => {
    if (out.has(tag)) return;
    out.add(tag);
    for (const next of [...(bus[tag] ?? []), ...(tree[tag] ?? [])]) visit(next);
  };
  for (const tag of start) visit(tag);
  return [...out].toSorted();
}

/**
 * What a route's page raises at load (`loadRaisedTags`), asked of its graph: the compiler's own
 * `fud-eager`, `fud-tree` and `fud-bus`, and the route under its chunk name when it has a client
 * half.
 */
export function routeLoadTags(absPath: string, io: ResolveIo, pattern: string): readonly string[] {
  const doc = graphOf(absPath, io);
  const hydratable = pageHydratableTags(doc);
  const routeName = isReactiveRoute(doc) ? safeName(pattern) : undefined;
  return loadRaisedTags(eagerTags(doc, hydratable, routeName), fudTree(doc, hydratable, routeName), fudBus(doc), routeName);
}

/**
 * Everything a route's page can warm, by the name the runtime asks for it: every tag of its
 * graph that hydrates, and the route itself under its chunk name when it has a client half.
 * What the coordinator of a page with no worker carries the graph of, so the page never asks
 * for the manifest.
 */
export function routeWarmTags(absPath: string, io: ResolveIo, pattern: string): readonly string[] {
  const doc = graphOf(absPath, io);
  return [...pageHydratableTags(doc), ...(isReactiveRoute(doc) ? [safeName(pattern)] : [])].toSorted();
}

/** A ROUTE that has a client half, and therefore a chunk of its own (SDD-39 §4.5). */
export interface RouteChunk {
  /** `safeName(pattern)` — the name the page publishes and the runtime derives the URL from. */
  readonly name: string;
  /** Absolute path to the route's `.fud`. */
  readonly path: string;
  /** The URL pattern, for a diagnostic that has to name the route the author wrote. */
  readonly pattern: string;
  /** The locale it is built for (SDD-58), when the app has `locales`. */
  readonly locale?: string;
}

/**
 * The routes of the build that get a client chunk — the ones `isReactiveRoute` says have a
 * half to run (SDD-39 §4.5).
 *
 * Unlike a component, a route IS filtered here, and the asymmetry is the level rule itself: a
 * component has no level of its own because an ancestor can make it reactive by handing it a
 * prop, while nobody hands a route anything. What the route says about itself is the whole
 * answer, and a route that says nothing costs no chunk and no request.
 *
 * By PATTERN and not by URL: `/blog/uno` and `/blog/dos` are the same route, the same chunk
 * and the same name.
 */
export function discoverReactiveRoutes(
  builds: readonly RouteBuild[],
  io: ResolveIo,
): readonly RouteChunk[] {
  const out: RouteChunk[] = [];
  for (const rb of builds) {
    if (rb.decision.mode === 'excluded') continue;
    if (!isReactiveRoute(graphOf(rb.absPath, io))) continue;
    out.push({
      name: safeName(rb.route.pattern),
      path: rb.absPath,
      pattern: rb.route.pattern,
      ...(rb.locale === undefined ? {} : { locale: rb.locale }),
    });
  }
  return out;
}

/** A path as the module graph spells it: forward slashes, whatever the host filesystem uses. */
const posix = (path: string): string => path.replace(/\\/gu, '/');

/**
 * `.fud` path → the route's chunk name, for the THREE passes that compile a render module.
 *
 * The host plugin, the link pass and the edge pass each run the emit over the same files, and
 * a route that published its name in one and not in the others would be a page whose HTML
 * disagrees with itself depending on who rendered it. One lookup, resolved once per pass.
 *
 * A FUNCTION and not a map, so the normalization cannot be forgotten at one of the three
 * call sites: `discoverRoutes` spells a path the way the filesystem does and Vite hands the
 * same file back with forward slashes — on Windows those are two different strings, and the
 * lookup silently missed every route.
 */
export function routeNameLookup(
  builds: readonly RouteBuild[],
  io: ResolveIo,
): (path: string, locale?: string) => string | undefined {
  // By file AND locale (SDD-58): one `.fud` is one route per locale, each under its own name.
  const key = (path: string, locale: string | undefined): string => `${posix(path)}#${locale ?? ''}`;
  // The route of each file, and whether it is reactive asked only of the one compiled: a page
  // that needs its own name does not have to resolve every other route's graph first (finding
  // 172). The same answer `discoverReactiveRoutes` gives, route by route.
  const routes = new Map(builds.filter((rb) => rb.decision.mode !== 'excluded').map((rb) => [key(rb.absPath, rb.locale), rb]));
  return (path, locale) => {
    const rb = routes.get(key(path, locale));
    return rb !== undefined && isReactiveRoute(graphOf(rb.absPath, io)) ? safeName(rb.route.pattern) : undefined;
  };
}
