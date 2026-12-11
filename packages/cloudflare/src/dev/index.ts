/**
 * `@fudic/cloudflare/dev` (SDD-92 §4.7): `cloudflare:workers` in Node, for `fudic dev`, the prerender
 * and the tests. Its `env` is Wrangler's `getPlatformProxy`, read from the developer's own Wrangler
 * file — the same bindings, simulated, that `wrangler dev` gives the Worker.
 */

import { wranglerFileOf } from '../wrangler-file.js';

/** What of Wrangler this reads. */
interface WranglerLike {
  getPlatformProxy(options: { readonly configPath?: string; readonly persist?: boolean }): Promise<{ readonly env: Record<string, unknown> }>;
}

/** The bindings of the app at `root` (`process.cwd()`, where `fudic dev` runs each app). */
export async function platformEnv(root: string, wrangler: WranglerLike): Promise<Record<string, unknown>> {
  const configPath = wranglerFileOf(root);
  const proxy = await wrangler.getPlatformProxy(configPath === undefined ? { persist: true } : { configPath, persist: true });
  return proxy.env;
}

export const env: Record<string, unknown> = await platformEnv(process.cwd(), (await import('wrangler')) as unknown as WranglerLike);
