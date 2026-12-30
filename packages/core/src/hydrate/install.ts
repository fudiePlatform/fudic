/**
 * What a fudic page downloads before it is painted, and all of it: the listeners that catch a
 * gesture (SDD-17 §4.2) and, on a page in parts, the receiver that queues the parts. Nothing
 * else of hydration is here. The capturer, the maps, the cascade and the viewport observer are
 * `start.ts`, a piece of their own asked for once the browser is idle.
 *
 * A gesture that lands on a component before that piece has arrived is held — cancelled the way
 * the capturer cancels one — and asks for the piece at once. When it is in, the gesture is
 * repeated and the capturer handles it like any gesture on a cold component: it is held again,
 * the component comes up, and the gesture is repeated once more. The user's handler sees it
 * once, at the end.
 *
 * Everything this module imports is paid for by every hydrating page at the start, so it imports
 * only what holds and repeats a gesture. `start.ts` is imported with `import()` and never by name.
 */

import type { PartBlock } from './maps.js';
import type { PartsOptions } from './parts.js';
import type { Cells } from './cells.js';
import type { ImportModule, ResolveChunk } from './chunks.js';
import type { ImportDeferred } from './deferred.js';
import type { ElementRegistry } from './registry.js';
import type { WarmChannel } from './warm/channel.js';
import type { Held } from './before.js';
import type { Started, startHydration } from './start.js';
import { replayer, withhold } from './replay.js';

/**
 * The event types the capturer listens to.
 *
 * A listener in the CAPTURE phase on the document hears every event that crosses the shadow
 * boundary (`composed`), whether it bubbles or not. So what decides the list is not what can
 * reach the root but what is a GESTURE: the discrete pointer ones, the keyboard, editing and
 * focus. `focusin`/`focusout` and not `focus`/`blur`, because they are the same moment and one
 * pair is enough.
 *
 * Out on purpose: the continuous ones (`mousemove`, `pointermove`, `mouseover`, `wheel`,
 * `touchmove`, `scroll`), which fire hundreds of times a second — anticipating a download is
 * the viewport's job, not the hover's. And the ones that do not cross a shadow (`change`,
 * `submit`, `invalid`, `toggle`): they never reach the document from inside a component, and
 * a form is already up at install.
 */
const CAPTURED_TYPES: readonly string[] = [
  'click',
  'dblclick',
  'auxclick',
  'contextmenu',
  'keydown',
  'keyup',
  'beforeinput',
  'input',
  'focusin',
  'focusout',
];

/** The identity attribute of a hydratable instance: what makes a gesture one to hold. */
const ID_ATTR = 'data-fud-id';

export interface HydrationOptions {
  /** Where the single capture listener goes — the root of the application area (§4.2). */
  readonly root: EventTarget;
  /** The URL of a tag's hydration chunk (§4.6). Injected: the bootstrap knows the mode. */
  readonly resolveChunk: ResolveChunk;
  /**
   * The anticipated-network port (§4.7). Injected by the bootstrap alongside `resolveChunk`
   * because the two answers depend on the same fact — how the page was emitted — and its
   * trigger is the viewport observer, which is a separate axis from hydration.
   */
  readonly warm?: WarmChannel;
  /** The document that publishes the maps and receives the lifecycle events. */
  readonly document?: Document;
  /** How a chunk is fetched. Injected so the runtime is testable off-network. */
  readonly importModule?: ImportModule;
  /**
   * How the pieces of §4.4.1 are fetched — the DOM adapter and the signal, which the load
   * does not pay for. Injected for the same reason as `importModule`, and the default is the
   * real pair of requests.
   */
  readonly importDeferred?: ImportDeferred;
  /** The custom-element registry. Injected for the same reason (§4.4). */
  readonly registry?: ElementRegistry;
  /**
   * Whatever has to be in place before the FIRST chunk is raised (SDD-38 §4.2): today the
   * container tree. Awaited inside path 2, never before installing, so the listeners are up
   * meanwhile and a click during that window is deferred, not lost.
   */
  readonly ready?: PromiseLike<unknown>;
  /**
   * The reader of a page that arrives in parts (SDD-70 §4.4), injected because it is a piece
   * of its own that only a route with `@await` downloads. Without it the page is read whole,
   * from the blocks at the end of its body.
   */
  readonly parts?: (options: PartsOptions) => Promise<void>;
  /**
   * How the container tree of the page is stood up from its map and its seed (SDD-38), once
   * the page has published them — at once for a page read whole, after its last part for one
   * in parts. Its promise joins `ready`: no chunk runs before the tree stands.
   */
  readonly inject?: (map: unknown, seed: Readonly<Record<string, unknown>> | undefined) => PromiseLike<unknown>;
  /**
   * When the runtime does its work: everything but listening, once the browser is idle. Injected
   * so a test can hold it, or run it at once; the default is `requestIdleCallback` with no
   * timeout, or a `setTimeout(…, 0)` where there is none.
   */
  readonly idle?: (start: () => void) => void;
  /** How the rest of the runtime is fetched. Injected so the runtime is testable off-network. */
  readonly importStart?: () => Promise<typeof startHydration>;
}

/**
 * The browser's next idle moment. With no timeout: the page is already painted by its
 * declarative shadow roots, and nothing the runtime does is worth taking a frame from it. A
 * gesture does not wait for this — it asks for the runtime itself.
 */
function onIdle(start: () => void): void {
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(() => {
      start();
    });
    return;
  }
  setTimeout(start, 0);
}

/** The rest of the runtime, as a URL the browser fetches when it is first needed. */
const importStart = async (): Promise<typeof startHydration> => (await import('./start.js')).startHydration;

/**
 * What installing hydration hands back — the pieces of the page a NAVIGATION has to touch, once
 * the runtime is up (BUG-24 §4.8).
 */
export interface Hydration {
  readonly started: Promise<{ readonly cells: Cells }>;
}

/** Whether a gesture's path crosses a hydratable instance: only those are held. */
function onInstance(path: readonly EventTarget[]): boolean {
  return path.some((node) => (node as Partial<Element>).hasAttribute?.(ID_ATTR) === true);
}

/**
 * Install hydration in two halves (§3.5 of the startup): the listeners now, the rest once the
 * browser is idle or a gesture asks for it.
 */
export function installHydration(options: HydrationOptions): Hydration {
  const doc = options.document ?? document;
  let started: Started | null = null;
  let starting: Promise<Started> | null = null;
  /** The parts that arrived before the second half, and whether the last one has. */
  const early: PartBlock[] = [];
  let earlyDone = false;
  /** What is held until then, so nobody says it twice. */
  const held: Held[] = [];
  /** Settled when the second half is up, whoever asked for it; asking is not this. */
  let up!: (value: Started) => void;
  const whenUp = new Promise<Started>((resolve) => {
    up = resolve;
  });
  const boot = (): Promise<Started> =>
    (starting ??= (options.importStart ?? importStart)().then((start) => {
      started = start(options, { withhold, replayer }, early, () => earlyDone, held);
      up(started);
      return started;
    }));

  if (options.parts !== undefined) {
    void options
      .parts({
        document: doc,
        onPart: (block) => {
          if (started === null) early.push(block);
          else started.onPart(block);
        },
      })
      .then(() => {
        if (started === null) earlyDone = true;
        else started.onPartsDone();
      });
  }

  const hold = (event: Event, target: EventTarget): void => {
    withhold(event, target);
    held.push([event.type, target]);
    void boot().then(replayer(event, target));
  };
  const capture = (event: Event): void => {
    if (started !== null) {
      started.capture(event);
      return;
    }
    const path = event.composedPath();
    const target = path[0];
    // An Enter counts anywhere: the button that sends its form may still be on its way (`enter.ts`).
    if (target === undefined || (!onInstance(path) && (event as KeyboardEvent).key !== 'Enter')) return;
    // Nothing is up yet: the gesture waits for the runtime, and is repeated once it is in.
    hold(event, target);
    // A `change` does not reach the root from inside a component, and an `input` always comes before.
    if (event.type === 'input') {
      target.addEventListener('change', (change) => {
        if (started === null) hold(change, target);
      }, { capture: true, once: true });
    }
  };
  for (const type of CAPTURED_TYPES) {
    options.root.addEventListener(type, capture, true);
  }
  // A form sent with a control that is not up would leave it out of its data, and unchecked: the
  // send brings them up, waits for them, and goes again. Only the document's own forms reach here; one
  // inside a component is raised by the gesture that sends it.
  options.root.addEventListener(
    'submit',
    (event) => {
      // Before the runtime is up nothing is: the send waits for it, and for what it raises.
      const form = event.target as HTMLFormElement;
      const pending = started === null ? boot().then((s) => s.formReady(form)) : started.formReady(form);
      if (pending === null) return;
      event.preventDefault();
      // The page's own listeners would take it for sent, and hear it again when it is.
      event.stopImmediatePropagation();
      const submitter = (event as SubmitEvent).submitter;
      void pending.then(() => {
        // The user is sending it, though no press comes with it: its fields say what is wrong.
        form.dispatchEvent(new Event('fud:send', { bubbles: true }));
        form.requestSubmit(submitter ?? undefined);
      });
    },
    true,
  );

  (options.idle ?? onIdle)(() => {
    void boot();
  });
  return { started: whenUp };
}
