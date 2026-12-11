/**
 * The developer's Wrangler file (SDD-92 §3.8): what is the account's and not fudic's — the domain,
 * `vars`, bindings of its own. `wrangler.jsonc` beside `fudic.json` in an app alone;
 * `wrangler.<group>.jsonc` at the root of a workspace.
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The names Wrangler reads, in the order it prefers them. */
const OWN_NAMES = ['wrangler.jsonc', 'wrangler.json', 'wrangler.toml'];

/** The group of the app at `root`: its `deploy.group`, else its `id`. */
function groupOf(root: string): string | undefined {
  const file = join(root, 'fudic.json');
  if (!existsSync(file)) return undefined;
  const config = JSON.parse(readFileSync(file, 'utf8')) as { readonly id?: unknown; readonly deploy?: { readonly group?: unknown } };
  const group = config.deploy?.group ?? config.id;
  return typeof group === 'string' && group !== '' ? group : undefined;
}

/** The Wrangler file of a group, from `from` up: `wrangler.<group>.jsonc` (or `.json`). */
export function groupWranglerFile(from: string, group: string): string | undefined {
  for (let dir = from; ; dir = dirname(dir)) {
    const found = [`wrangler.${group}.jsonc`, `wrangler.${group}.json`].map((name) => join(dir, name)).find(existsSync);
    if (found !== undefined) return found;
    if (dirname(dir) === dir) return undefined;
  }
}

/** The Wrangler file of the app at `root`, or `undefined` when it has none. */
export function wranglerFileOf(root: string): string | undefined {
  const own = OWN_NAMES.map((name) => join(root, name)).find(existsSync);
  if (own !== undefined) return own;
  const group = groupOf(root);
  return group === undefined ? undefined : groupWranglerFile(dirname(root), group);
}
