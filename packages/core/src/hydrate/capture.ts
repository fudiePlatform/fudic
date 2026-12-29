/**
 * The capturer: ONE listener, in the CAPTURE phase, and the three paths (SDD-17 §4.2, §4.3).
 *
 * Capture is what makes the decision possible at all: the runtime sees the event BEFORE any
 * listener a component installed (those run on the bubble), so it can decide whether to
 * download before the gesture is lost.
 *
 * The nearest `[data-fud-id]` host is found by walking `composedPath()`, which crosses the
 * shadow boundary — `closest()` does not. With no host, the event is not ours.
 *
 * **Path 1 — the instance is already hydrated.** The runtime withdraws immediately and the
 * component's own listener handles the event with its real `ev`: `stopPropagation` and
 * `preventDefault` behave exactly as in any DOM listener. This is the closure that prevents
 * the double fire — nothing is counted "once", a state is checked and the runtime leaves.
 *
 * **Path 2 — first interaction, tag NOT defined.** There is no own listener and the gesture
 * would be lost. The instance is marked BEFORE any `await` (so a re-entrant dispatch falls
 * into path 1), the half-done gesture is cancelled, and the long path is delegated.
 *
 * **Path 3 — first interaction, tag already defined by another instance.** This instance
 * already got its slice and hooked up when the tag was defined (`attachAll`), so its own
 * listener exists and ALREADY received the original event on the bubble — same propagation,
 * the runtime is merely earlier in it. Mark, report, withdraw: no download, no stop, and NO
 * replay, which here would be a second execution.
 */

import { escapeOf } from './escape.js';
import { ID_ATTR, idOf, type ElementRegistry, type InstanceState } from './registry.js';

export interface CaptureConfig {
  readonly state: InstanceState;
  readonly registry: ElementRegistry;
  /**
   * How a gesture is held and repeated (`replay.ts`). Handed in rather than imported: the
   * listeners the load installs own them, and hold a gesture with them before this module has
   * even arrived.
   */
  readonly withhold: (event: Event, target: EventTarget) => void;
  readonly replayer: (event: Event, target: EventTarget) => () => boolean;
  /**
   * Path 2, delegated. The capturer decides WHICH path an event takes; the order
   * bus→cascade→host→replay is the orchestrator's, and that is why this module depends on
   * neither of them.
   */
  readonly onCold: (host: Element, id: number, replay: () => void) => void;
  /** Path 3 — nothing to do but say so. */
  readonly onShared: (host: Element, id: number) => void;
  /**
   * A host on its way up that no gesture asked for: the page raised it on load. Settled once it is up.
   * A gesture on it waits as any other: its listeners are not there yet. Absent, none is.
   */
  readonly coming?: (id: number) => Promise<void> | undefined;
  /**
   * Whether a host listens AROUND its child hosts (`fud-around`, SDD-85 decision 43): an
   * `@event` on an element that is, or holds, one of them. Absent, no host does.
   */
  readonly listensAround?: (host: Element) => boolean;
  /**
   * Whether a host is a control-component: what it edits is handed to it by whoever holds it, so
   * every host around it that is not up yet goes first. Absent, no host is.
   */
  readonly isControl?: (host: Element) => boolean;
}

/**
 * The host a gesture raises, and the real target under it.
 *
 * The nearest host of the composed path — unless a host further out listens around it and is
 * not up yet: then the outermost such one, because its listener hears this gesture too and the
 * cascade brings everything under it up first, the nearest host included. Without it a click on
 * a delegated child raised the child and nobody heard it.
 *
 * «Not up yet» includes an owner whose path 2 is IN FLIGHT: the hover that raised it is followed
 * by the click, and that click has to wait in the owner's queue. Sent to the nearest host
 * instead, it was replayed when the child came up, before its owner, and was heard by nobody.
 *
 * Under a control-component every host around it counts: raised alone it would have no control.
 */
function targeted(
  path: readonly EventTarget[],
  notUp: (id: number) => boolean,
  listensAround: (host: Element) => boolean,
  isControl: (host: Element) => boolean,
): { host: Element; target: EventTarget } | null {
  const target = path[0];
  if (target === undefined) {
    return null; // an event that is not being dispatched has no path
  }
  let nearest: Element | null = null;
  let around: Element | null = null;
  for (const node of path) {
    if (!(node instanceof Element) || !node.hasAttribute(ID_ATTR)) continue;
    if (nearest === null) nearest = node;
    else if (notUp(idOf(node)) && (listensAround(node) || isControl(nearest))) around = node;
  }
  const host = around ?? nearest;
  return host === null ? null : { host, target };
}

const NOBODY = (): boolean => false;
const NOTHING_COMING = (): undefined => undefined;

export function createCapturer(config: CaptureConfig): (event: Event) => void {
  const { state, registry, onCold, onShared, withhold, replayer, listensAround = NOBODY, isControl = NOBODY, coming = NOTHING_COMING } = config;
  /**
   * The gestures that landed on an instance while its path 2 is in flight, in arrival order.
   *
   * Without it the first gesture raises the instance and every later one falls into path 1
   * with no listener there yet: a focus starts the download and the click that follows it by
   * a hundred milliseconds is lost. They wait with the first, and are replayed after it.
   */
  const pending = new Map<number, (() => void)[]>();
  /** Not hydrated, or hydrating: what a gesture still has to wait for. */
  const notUp = (id: number): boolean => !state.hydrated.has(id) || pending.has(id) || coming(id) !== undefined;

  /** Hold a gesture, and hand back its turn: repeated, and for an Escape, what the browser does. */
  const hold = (event: Event, target: EventTarget): (() => void) => {
    withhold(event, target);
    const replay = replayer(event, target);
    const escape = escapeOf(event);
    return () => {
      if (replay()) escape?.();
    };
  };
  /**
   * The `change` of a field whose component is on its way. It does not cross the shadow boundary, so
   * nothing above hears it; but no field changes without the focus or an `input` before, and those do.
   * From them on it is listened for in the field itself, until its turn comes.
   */
  const holdChange = (event: Event, target: EventTarget, queue: (() => void)[]): void => {
    if (event.type !== 'focusin' && event.type !== 'input') return;
    const late = (change: Event): void => {
      change.stopImmediatePropagation();
      queue.push(replayer(change, target));
    };
    target.addEventListener('change', late, true);
    queue.push(() => {
      target.removeEventListener('change', late, true);
    });
  };
  /** The first gesture that waits for a host, and the turn of it and of the ones behind it. */
  const waitFor = (id: number, event: Event, target: EventTarget): (() => void) => {
    const waiting = [hold(event, target)];
    holdChange(event, target, waiting);
    pending.set(id, waiting);
    return () => {
      // Out of the queue BEFORE replaying, so each replay re-enters as path 1.
      pending.delete(id);
      for (const replay of waiting) replay();
    };
  };
  /**
   * An Escape this capturer does not hold, with gestures still waiting: the focus is not always in
   * what was pressed, and what they open is what it closes.
   */
  const behind = (event: Event): void => {
    const queue = [...pending.values()].at(-1);
    if (queue === undefined) return;
    const escape = escapeOf(event);
    if (escape === null) return;
    queue.push(() => {
      if (!event.defaultPrevented) escape();
    });
  };

  return (event: Event): void => {
    const hit = targeted(event.composedPath(), notUp, listensAround, isControl);
    if (hit === null) {
      behind(event);
      return;
    }
    const id = idOf(hit.host);
    const queue = pending.get(id);
    if (queue !== undefined) {
      // PATH 2, still in flight: this one waits behind the first.
      queue.push(hold(event, hit.target));
      holdChange(event, hit.target, queue);
      return;
    }
    const flying = coming(id);
    if (flying !== undefined) {
      const turn = waitFor(id, event, hit.target);
      void flying.then(turn, turn);
      return;
    }
    if (state.hydrated.has(id)) {
      behind(event);
      return; // PATH 1
    }
    const tag = hit.host.localName;
    const wasDefined = registry.get(tag) !== undefined;
    // Before any await: a re-entrant dispatch — the replay itself — falls into path 1.
    state.hydrated.add(id);

    if (wasDefined) {
      onShared(hit.host, id); // PATH 3
      return;
    }

    // PATH 2. The half-done gesture must not take effect: it is replayed in full once
    // everything the user's handler presupposes alive is alive.
    onCold(hit.host, id, waitFor(id, event, hit.target));
  };
}
