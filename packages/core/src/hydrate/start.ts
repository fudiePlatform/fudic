/**
 * The global capturer, assembled (SDD-17 §4.4), and the only place the order of path 2 is
 * written down. Its own piece, downloaded at low priority and run once the browser is idle: what
 * the load pays for is `install.ts`, the listeners that hold a gesture until this arrives.
 *
 *     3. preHydrateBus(tag)   — the bus receivers, IN SEQUENCE
 *     4. prepareTag(tag)      — the subtree of EVERY instance of the tag, in post-order
 *     5. ensureDefined + attachAll — the host, LAST
 *     6. replay               — the original gesture, once
 *
 * What this module imports is what hydrating pays for, and SDD-45 §4.4.1 is the
 * reason the list is short: the adapter a component paints with and the signal an instance is
 * handed arrive with the warm channel, not with the capturer. Adding a static import of either
 * one back undoes that without anybody noticing.
 *
 * The order 3 → 4 → 5 is this SDD's, and no previous document stated it: bus and cascade
 * were prototyped apart. Bus first because its receivers are siblings EXTERNAL to the host
 * while the subtree is INTERNAL to it, and a child emitting during its own hookup must not
 * find the receivers dead. When the user's handler finally runs, in the replay, everything
 * it presupposes alive is alive.
 *
 * Everything else in this file is the two lifecycle events the page publishes for
 * instrumentation, and nothing depends on anyone listening to them.
 */

import { readPageMaps, type PartBlock } from './maps.js';
import type { HydrationOptions } from './install.js';
import { createCells, type Cells } from './cells.js';
import {
  createChunkLoader,
  importChunk,
  type ImportModule,
  type ResolveChunk,
} from './chunks.js';
import { createCascade } from './cascade.js';
import { createBusPrehydrator } from './bus.js';
import { createCapturer } from './capture.js';
import { createEnter } from './enter.js';
import { doneBefore, type Held } from './before.js';
import {
  deferredOnce,
  importDeferred,
  type DeferredPieces,
  type ImportDeferred,
} from './deferred.js';
import {
  browserRegistry,
  ID_ATTR,
  idOf,
  instanceState,
  instancesOf,
  openTurn,
  publishTagSource,
  ROUTE_HOST,
  up,
  stopwatch,
  type ElementRegistry,
  type HydratedFrom,
  type ReportHydrated,
} from './registry.js';

import { startWarmObserver } from './warm/observer.js';
import { followPage } from './page-life.js';

/** Runtime installed, and not one line of component JavaScript evaluated yet. */
export const READY_EVENT = 'fud:ready';
/** One instance is live. `detail: { id, tag, ms, from }` (SDD-17 §3). */
export const HYDRATED_EVENT = 'fud:hydrated';

export interface HydratedDetail {
  readonly id: number;
  readonly tag: string;
  readonly ms: string;
  readonly from: HydratedFrom;
}

/** The eager path has no gesture behind it, so there is nothing to replay (SDD-34 §4.5). */
const NOTHING = (): void => {};

/**
 * The outermost hydratable ancestor of an instance, or the instance itself when it has none.
 *
 * The OUTERMOST and not the nearest, because what has to be up is the whole chain: the node a
 * control-component edits may have been composed by a parent that received it from ITS parent,
 * and only the root of that chain can be asked to raise everything under it in one post-order
 * walk. Raising the nearest owner alone would leave the same hole one level higher.
 */
function outermostOwner(instance: Element): Element {
  let out = instance;
  for (let node = up(instance); node !== null; node = up(node)) {
    const el = node as Element;
    if (typeof el.hasAttribute === 'function' && el.hasAttribute(ID_ATTR)) out = el;
  }
  return out;
}

/**
 * Whether a control-component cannot wait for a gesture: it holds a checkbox neither on nor off, which
 * no HTML says (`data-indeterminate`, `@fudic/forms`), or something outside it names it, describes it
 * or turns it off, and none of that reaches the field inside until the component is up. Somebody who
 * goes through the page with a screen reader, touching nothing, would hear a field with no name, or
 * one in use that is not. A label of its own is in its shadow root, and needs nothing.
 */
function cannotWait(host: Element): boolean {
  if (host.shadowRoot?.querySelector('[data-indeterminate]')) return true;
  if (['aria-label', 'aria-labelledby', 'aria-describedby'].some((name) => host.hasAttribute(name))) return true;
  if (host.closest('label, fieldset') !== null) return true;
  const labels = (host.getRootNode() as ParentNode).querySelectorAll('label');
  return host.id !== '' && [...labels].some((label) => label.htmlFor === host.id);
}

/** What the second half of installing leaves running: the capturer and the part receiver. */
export interface Started {
  readonly cells: Cells;
  readonly capture: (event: Event) => void;
  readonly onPart: (block: PartBlock) => void;
  readonly onPartsDone: () => void;
  /**
   * Brings up what a form needs before it is sent: its controls, and who gives them their node.
   * Settled once they are up, or tried; `null` when there is nothing to wait for.
   */
  readonly formReady: (form: HTMLFormElement) => Promise<void> | null;
}

/** How the first half holds a gesture and gives it back: it owns them, and lends them here. */
export interface GestureHands {
  readonly withhold: (event: Event, target: EventTarget) => void;
  readonly replayer: (event: Event, target: EventTarget) => () => boolean;
}

/**
 * The second half of installing: the page's blocks read, and everything that runs on them. Its
 * own piece, asked for once the browser is idle, or at the first gesture: none of it is what
 * catches a gesture, so none of it is downloaded before the page is painted.
 */
export function startHydration(
  options: HydrationOptions,
  hands: GestureHands,
  early: readonly PartBlock[],
  earlyDone: () => boolean,
  held: readonly Held[] = [],
): Started {
  const doc = options.document ?? document;
  const registry = options.registry ?? browserRegistry;
  const state = instanceState();
  const maps = readPageMaps(doc);
  const loader = createChunkLoader({
    resolveChunk: options.resolveChunk,
    registry,
    importModule: options.importModule ?? importChunk,
  });

  // What a parent needs to raise a child nothing painted: this page's way of defining a tag.
  // Published here because the loader is this function's, and a chunk cannot be handed one.
  // The loader's own function and not a wrapper around it: `ensureDefined` closes over its
  // memoization and never reads `this`, so the reference IS the capability.
  //
  // Published into the registry rather than pushed into the bridge, and that is what keeps
  // `core/live` out of the load (SDD-45 §4.4.1): the bridge reads the pair from there and
  // arrives inside the chunk of the component that fabricates.
  publishTagSource(loader.ensureDefined, registry);

  /**
   * The pieces the load does not pay for (SDD-45 §4.4.1), ordered by the warm channel and
   * awaited at the top of path 2.
   *
   * `landed` is written the moment they arrive and read without a guard on purpose: every
   * path that can materialise a cell or paint a route awaits them first — the request goes
   * out before `ready` and the await is before the bus, the cascade and any chunk. A cell
   * built before the piece landed would be a signal nobody else shares, so the assertion is
   * the contract of this file and not optimism about it.
   */
  const deferred = deferredOnce(options.importDeferred ?? importDeferred);
  let landed: DeferredPieces | null = null;

  const report: ReportHydrated = (id, tag, ms, from) => {
    const detail: HydratedDetail = { id, tag, ms, from };
    doc.dispatchEvent(new CustomEvent(HYDRATED_EVENT, { detail }));
  };

  const cells = createCells(maps, (initial) => landed!.signal(initial));
  const cascade = createCascade({ maps, cells, loader, registry, state, root: doc, report });
  const preHydrateBus = createBusPrehydrator({
    maps,
    loader,
    registry,
    cascade,
    state,
    root: doc,
    report,
  });

  /**
   * A page in parts (SDD-70 §4.4): `finished` once its last part is in, and the hosts whose
   * slice has not arrived yet wait in `waiting`. A page read whole is finished from the start.
   */
  let finished = options.parts === undefined;
  let waiting: { readonly id: number; readonly wake: () => void }[] = [];
  const arrival = (id: number): Promise<void> =>
    new Promise((wake) => {
      waiting.push({ id, wake });
    });
  const wakeArrived = (): void => {
    const still = waiting.filter((w) => !finished && w.id >= maps.count);
    for (const w of waiting) if (!still.includes(w)) w.wake();
    waiting = still;
  };
  // Assigned below whenever there are parts, which is the only time it is called.
  let markDone!: () => void;
  const done = finished
    ? Promise.resolve()
    : new Promise<void>((resolve) => {
        markDone = resolve;
      });

  // The container tree, from the map and the seed the page published — read from memory, so
  // a block removed from the DOM is no loss (SDD-70 §4.4).
  const inject = options.inject;
  const injected =
    inject === undefined
      ? undefined
      : // A seed with no owner on the page still seeds the root (hallazgo 87): `null` is the
        // root alone, and only a page with neither has no tree to stand up.
        done.then(() => (maps.ioc === null && maps.di === null ? undefined : inject(maps.ioc, maps.di ?? undefined)));
  const ready =
    injected === undefined ? (options.ready ?? Promise.resolve()) : Promise.all([options.ready, injected]);

  /**
   * Path 2 for the ROUTE (SDD-39 §4.6), which is the same path with two substitutions.
   *
   * What is downloaded is a module with a default export instead of a tag's definition, and
   * what comes up under it is the hosts the route hands values to — `fud-tree` filed under the
   * route's name — instead of the subtree of a tag. Everything around it is untouched: the
   * instance was marked before the `await`, the gesture was cancelled, and the replay happens
   * once at the end.
   *
   * The route's own slice is resolved like anybody else's: `cells.resolve(id)` turns the
   * markers into the very cells its children are holding, which is what lets a signal declared
   * in the route be the same object a component two levels down reads.
   */
  const raiseRoute = async (
    host: Element,
    id: number,
    replay: () => void,
    arriving: Promise<DeferredPieces>,
  ): Promise<void> => {
    // The route's view spans every part, so it comes up once the last one is in (SDD-70 §4.4).
    await done;
    const name = maps.route!;
    await ready;
    // 2c — the pieces of §4.4.1, in flight since the top of path 2 and normally warmed. The
    // adapter is what the route paints with, and the signal is what its cells are made of.
    landed = await arriving;
    await cascade.prepareRoute(name, host);
    const elapsed = stopwatch();
    const factory = await loader.loadRoute(name);
    // A chunk that carries no factory is a URL that answered with something else. The page
    // stays as the server painted it — which is a page that works — and the gesture is
    // replayed anyway, because cancelling it was this runtime's doing.
    if (factory !== null) {
      // And the `later` fields, settled: what each `@await` of the route paints with.
      const route = factory([landed.dom, host, maps.data, ...cells.resolve(id)], maps.fields);
      route.h();
      // Its hooks of connecting and leaving follow the page's own transitions.
      followPage(route, window);
      report(id, name, elapsed(), 'downloaded');
    }
    replay();
  };

  /** The hosts on their way up, whoever asked for them, until their gesture is repeated. */
  const coming = new Map<number, Promise<void>>();

  /**
   * Path 2, in the one order §4.4 fixes.
   *
   * It is also the one TURN of SDD-45 §4.12: the document is walked once, here, and every
   * finder the steps below use reads that index instead of walking again. The index is closed
   * with the turn — it is a snapshot, and the only thing that keeps a snapshot honest is that
   * it does not outlive the gesture it was taken for.
   */
  const raise = (host: Element, id: number, replay: () => void): Promise<void> => {
    const landed = (): void => {
      coming.delete(id);
    };
    const running = raiseAndReplay(host, id, () => {
      // Before the replay: a gesture that sends its form does not wait for itself.
      landed();
      replay();
    });
    coming.set(id, running);
    return running.finally(landed);
  };

  const raiseAndReplay = async (host: Element, id: number, replay: () => void): Promise<void> => {
    const closeTurn = openTurn(doc);
    try {
      await raiseInTurn(host, id, replay);
    } catch (error) {
      // The gesture is replayed anyway: it was cancelled by this runtime, and left pending it
      // keeps every later gesture on the host waiting too — a page whose links stop working
      // because a chunk threw. The error still reaches the console.
      replay();
      throw error;
    } finally {
      closeTurn();
    }
  };

  const raiseInTurn = async (host: Element, id: number, replay: () => void): Promise<void> => {
    // 1 — the two pieces of §4.4.1, ASKED FOR HERE and awaited two lines below. At the top of
    // path 2 so the request is on the network while `ready` is still pending, and on a page
    // with a warm channel it was ordered long ago, when this component came into view.
    const arriving = deferred();
    // A host the parser has shown but whose part is not in yet: its slice is on its way.
    if (!finished && id >= maps.count) await arrival(id);
    // The `<body>` is the route's root and nobody else's (SDD-39 §4.2): a custom element
    // needs a dash in its name, so `body` can never be a tag the cascade would know.
    if (maps.route !== null && host.localName === ROUTE_HOST) {
      await raiseRoute(host, id, replay, arriving);
      return;
    }
    const tag = host.localName;
    await ready; // 2b — what the page must have in place before any chunk runs
    // 2c — before the bus and the cascade, because either of them can hand an instance its
    // slice, and a slice is where a cell is materialised.
    landed = await arriving;
    await preHydrateBus(tag); // 3 — the receivers, before anything internal
    await cascade.prepareTag(tag); // 4 — the subtree of every instance, post-order
    const elapsed = stopwatch();
    await loader.ensureDefined(tag); // 5 — the host, last
    // The owner of every empty cell this host depends on, before it is handed anything
    // (BUG-24 §4.6). An owner is an ANCESTOR, so the subtree walk above never reached it:
    // this is the one step of path 2 that climbs.
    await cascade.prepareCells(tag);
    cascade.attachAll(tag);
    report(id, tag, elapsed(), 'downloaded');
    replay(); // 6 — one replay, and only on this path
  };

  const capturer = createCapturer({
    state,
    registry,
    ...hands,
    onCold: (host, id, replay) => {
      void raise(host, id, replay);
    },
    coming: (id) => coming.get(id),
    onShared: (host, id) => {
      // Nothing was downloaded and nothing waited: the instance was ready before the click.
      report(id, host.localName, '0.0', 'shared-chunk');
    },
    // Read at the gesture and not here: a page in parts grows its maps as they arrive. The
    // `<body>` is listed by the route's name, as everywhere else (SDD-39 §4.2); it carries an id
    // only when the route has one, and a `null` name is in no list anyway.
    listensAround: (host) =>
      (maps.around as readonly (string | null)[]).includes(host.localName === ROUTE_HOST ? maps.route : host.localName),
    isControl: (host) => maps.controls.includes(host.localName),
  });

  // **The one hydration nobody asked for.** Every other instance in this framework comes up because
  // the user touched it. These run something on load, or are a control that something outside names
  // (`cannotWait`), and an accessible name does not wait for a gesture.
  //
  // It goes through the SAME path a gesture takes, with nothing to replay.
  //
  // **What comes up is the OWNER, not the tag alone.** The node a control-component edits is not in
  // its payload: the parent names it with `control="@f.body"` and hands it over as a prop (SDD-34
  // §4.6), and the cascade hooks children up in post-order, so the child is always hooked up BEFORE
  // the parent composes what it gives it. Raising the outermost hydratable ancestor puts the whole
  // chain up in one post-order walk, and the child gets its node through the same `u` any other prop
  // travels in.
  //
  // A page in parts runs this again as each part arrives (SDD-70 §4.4): the hosts of that part
  // come up with the same rules, and an id already up is skipped.
  /** The passes of `raiseHosts` still running: what a form sent now has to wait for. */
  let passes: Promise<void> | null = null;
  const raiseHosts = (hosts: ReadonlyMap<number, Element>): void => {
    if (hosts.size === 0) return;
    const pass = (async (): Promise<void> => {
      for (const [id, host] of hosts) {
        if (state.hydrated.has(id)) continue;
        // The route waits for the last part (SDD-70 §4.4), and the hosts of this one do not
        // wait for it: it comes up in the pass that runs once the page is finished.
        if (!finished && host.localName === ROUTE_HOST) continue;
        // Before the await, exactly as the capturer does it: a gesture that lands on this
        // very instance while its chunk is in flight must find it taken (§4.3, path 1).
        state.hydrated.add(id);
        await raise(host, id, NOTHING);
      }
    })();
    // Chained after the passes before it, and cleared once the last one ends, failed or not:
    // a form waits for what was tried, not for what succeeded.
    const running: Promise<void> = Promise.all([passes, pass]).then(
      () => undefined,
      () => undefined,
    );
    passes = running;
    void running.then(() => {
      if (passes === running) passes = null;
    });
    // The error of a pass still reaches the console, as it did before anyone waited on it.
    void pass.then(undefined, (error: unknown) => Promise.reject(error));
  };
  /** An instance to raise, behind the owner that gives it what it edits. */
  const withOwner = (hosts: Map<number, Element>, instance: Element): void => {
    const owner = outermostOwner(instance);
    hosts.set(idOf(owner), owner);
    hosts.set(idOf(instance), instance);
  };
  const raiseEager = (): void => {
    const eagerHosts = new Map<number, Element>();
    for (const tag of maps.eager) {
      // The ROUTE is in this list under its own name, not a tag (SDD-39 §4.6): a `control`
      // written straight in the route, or an `effect` in its `@client`, comes up at install for
      // the same reasons a component's does. `outermostOwner` would land on the `<body>` anyway
      // — it climbs to the outermost `[data-fud-id]` — but the route has no instances to look
      // up, so it is named rather than queried.
      if (tag === maps.route) {
        // `instancesOf` over the one tag a route can be: it already asks for both halves of
        // the question — the element is the `<body>`, and it carries an id.
        for (const body of instancesOf(ROUTE_HOST, doc)) eagerHosts.set(idOf(body), body);
        continue;
      }
      // `instancesOf` and not `querySelectorAll`: a control-component lives INSIDE the shadow
      // root of the component that owns the form, and a query on the document stops there.
      for (const instance of instancesOf(tag, doc)) {
        // The owner FIRST and then the instance, and the second half is what a route made
        // necessary (SDD-39 §4.10). Raising an owner brings its subtree up with it — through
        // `fud-tree`, which for a component lists every hydratable tag it renders. A ROUTE's
        // entry lists only what it hands a prop to, so a component that receives nothing from
        // it is not on that walk; and since the `<body>` is now the outermost owner of
        // everything, `app-clock` inside a route would be raised by nobody. Asking for it
        // afterwards costs nothing when the cascade already got there — the loop below skips
        // an id that is already hydrated — and is the whole difference when it did not.
        withOwner(eagerHosts, instance);
      }
    }
    for (const tag of maps.controls) {
      for (const instance of instancesOf(tag, doc)) if (cannotWait(instance)) withOwner(eagerHosts, instance);
    }
    raiseHosts(eagerHosts);
  };
  const formReady = (form: HTMLFormElement): Promise<void> | null => {
    const inside = [...form.querySelectorAll(`[${ID_ATTR}]`)];
    const outside = form.id === '' ? [] : [...doc.querySelectorAll(`[${ID_ATTR}][form]`)].filter((el) => el.getAttribute('form') === form.id);
    const controls = [...inside, ...outside].filter((el) => maps.controls.includes(el.localName));
    const hosts = new Map<number, Element>();
    // The route that binds the form, by its name: it has no tag to be found by.
    if (maps.route !== null && maps.controls.includes(maps.route)) {
      for (const body of instancesOf(ROUTE_HOST, doc)) hosts.set(idOf(body), body);
    }
    for (const control of controls) withOwner(hosts, control);
    const flying = [...hosts.keys()].flatMap((id) => coming.get(id) ?? []);
    if ([...hosts.keys()].some((id) => !state.hydrated.has(id))) raiseHosts(hosts);
    if (flying.length === 0) return passes;
    return Promise.allSettled([...flying, passes]).then(() => undefined);
  };
  // Each part, as it arrives: into memory, its cells swept, the hosts waiting for it woken,
  // and its eager hosts up. The block and the marker are already out of the DOM.
  const onPart = (block: PartBlock): void => {
    maps.absorb(block);
    cells.sweep();
    wakeArrived();
    raiseEager();
  };
  const onPartsDone = (): void => {
    finished = true;
    wakeArrived();
    markDone();
    raiseEager();
  };
  // What arrived before this half ran: absorbed now, in order, and the page finished if its
  // last part is in. Then what comes up at load, once, over everything read.
  for (const block of early) {
    maps.absorb(block);
    cells.sweep();
    wakeArrived();
  }
  if (earlyDone()) {
    finished = true;
    wakeArrived();
    markDone();
  }
  raiseEager();
  if (options.warm !== undefined) {
    const channel = options.warm;
    // A separate axis from everything above: it observes viewports and orders network,
    // and it neither defines nor upgrades anything. A page with no channel simply has
    // no anticipated network — hydration does not change one line (§4.7).
    startWarmObserver({
      maps,
      resolveChunk: options.resolveChunk,
      // The pieces of §4.4.1 travel with the chunk they exist for, in the SAME idle batch
      // (SDD-45 §4.4.1): a component came into view, so something is about to be hydrated,
      // and what hydrating needs is its chunk plus the adapter and the signal. Wrapped here
      // and not decided inside the observer, because which pieces the load skipped is this
      // file's business and warming is a policy about chunks.
      //
      // The order is a real `import` and not a deposit, and the difference does not matter:
      // these are framework pieces that declare and start nothing, so evaluating them runs no
      // line of anybody's component — the founding invariant of §4.7 is untouched.
      channel: {
        warm: (urls, tags) => {
          void deferred();
          channel.warm(urls, tags);
        },
      },
      root: doc,
    });
  }
  // Before the capturer, which may hold the event: an Enter whose button is still to come.
  const enter = createEnter(formReady);
  const capture = (event: Event): void => {
    enter(event);
    capturer(event);
  };
  doc.dispatchEvent(new CustomEvent(READY_EVENT));
  // Once this has returned and `capture` is in use, and before what the first half holds, which
  // the user did later: that waits for the promise of this very call.
  queueMicrotask(doneBefore(doc, held));
  return { cells, capture, onPart, onPartsDone, formReady };
}
