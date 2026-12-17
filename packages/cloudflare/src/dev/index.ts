/**
 * `@fudic/cloudflare/dev` (SDD-92 §4.7): `cloudflare:workers` in Node, for `fudic dev`, the prerender
 * and the tests. Its `env` is Wrangler's `getPlatformProxy`, read from the developer's own Wrangler
 * file — the same bindings, simulated, that `wrangler dev` gives the Worker.
 *
 * Wrangler is the project's, loaded from where the app runs, as `fudic build` runs its binary: the
 * connector never depends on it, so installing it does not move the connector (nor the CLI, which
 * depends on the connector) to another folder of pnpm's store.
 */

import { importFromProject } from '@fudic/deploy';
import { format } from '@fudic/diagnostics';
import { noWrangler } from '../connector/wrangler.js';
import { wranglerFileOf } from '../wrangler-file.js';

/** What of Wrangler this reads. */
export interface WranglerLike {
  getPlatformProxy(options: { readonly configPath?: string; readonly persist?: boolean }): Promise<{ readonly env: Record<string, unknown> }>;
}

/** The Wrangler of the project at `root`; without one, the error says how to install it (`FUD1615`). */
export async function projectWrangler(root: string): Promise<WranglerLike> {
  const wrangler = await importFromProject(root, 'wrangler');
  if (wrangler === undefined) throw new Error(format(noWrangler()));
  return wrangler as WranglerLike;
}

/** The bindings of the app at `root` (`process.cwd()`, where `fudic dev` runs each app). */
export async function platformEnv(root: string, wrangler: WranglerLike): Promise<Record<string, unknown>> {
  const configPath = wranglerFileOf(root);
  const proxy = await wrangler.getPlatformProxy(configPath === undefined ? { persist: true } : { configPath, persist: true });
  return proxy.env;
}

export const env: Record<string, unknown> = await platformEnv(process.cwd(), await projectWrangler(process.cwd()));
