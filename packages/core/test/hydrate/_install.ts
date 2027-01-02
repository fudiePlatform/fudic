/**
 * The runtime over a page whose `<head>` listens, as every page that hydrates has it: the listener
 * first, and `installHydration` asking it for the gestures.
 */

import { listen } from '@fudic/dom';
import { installHydration as install, type Hydration, type HydrationOptions } from '../../src/hydrate/install.js';

export type { HydrationOptions };

/** The roots that already have theirs: a page has one. */
const listening = new WeakSet<EventTarget>();

/** The `<head>` of the page: what is done from here on is kept, though the runtime is not there. */
export function listenOn(root: EventTarget): void {
  if (listening.has(root)) return;
  listening.add(root);
  listen(root);
}

export function installHydration(options: HydrationOptions): Hydration {
  listenOn(options.root);
  const installed = install(options);
  // Taken: the next page of the same test file has its own.
  listening.delete(options.root);
  return installed;
}
