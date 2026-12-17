/**
 * The adapter of a target, from the project's own `node_modules` (SDD-92 §3.7), at the exact
 * version the project installed: `cloudflare` is `@fudic/cloudflare`, and any other target is the
 * name of the package of a connector someone else wrote (`@acme/fudic-netlify`). Errors are
 * diagnostics.
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { FUD0447, FUD1615, type ProjectDiagnostic } from '@fudic/diagnostics';
import type { Adapter } from './types.js';

/** The targets fudic publishes an adapter for. */
export const KNOWN_TARGETS: readonly string[] = ['cloudflare'];

/** What `fudic new --target` and `fudic add` accept: every adapter, and `static`, which needs none. */
export const AVAILABLE_TARGETS: readonly string[] = ['static', ...KNOWN_TARGETS];

/** The package of a target's adapter: fudic's own under `@fudic/`, any other is its package's name. */
export const adapterPackage = (target: string): string => (KNOWN_TARGETS.includes(target) ? `@fudic/${target}` : target);

/** The command that installs what a target needs into a project. */
export const installCommand = (target: string): string => `fudic add ${target}`;

/** The folder of package `name` as `from` resolves it: the nearest `node_modules` up the tree. */
export function packageDir(from: string, name: string): string | undefined {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', ...name.split('/'));
    if (existsSync(join(candidate, 'package.json'))) return candidate;
    if (dirname(dir) === dir) return undefined;
  }
}

/** The file a package's `import` of its main entry loads. */
function entryOf(dir: string): string {
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    readonly main?: string;
    readonly exports?: { readonly '.'?: { readonly import?: string; readonly default?: string } | string };
  };
  const dot = manifest.exports?.['.'];
  return join(dir, (typeof dot === 'string' ? dot : (dot?.import ?? dot?.default)) ?? manifest.main ?? 'index.js');
}

/**
 * Package `name` as the project at `from` installed it, imported; `undefined` when it has none.
 * A platform's tool is the project's, at its exact version, never a dependency of an adapter.
 */
export async function importFromProject(from: string, name: string): Promise<unknown> {
  const dir = packageDir(from, name);
  return dir === undefined ? undefined : import(pathToFileURL(entryOf(dir)).href);
}

export type AdapterLookup = { readonly adapter: Adapter } | { readonly diagnostic: ProjectDiagnostic };

/** The adapter of `target`, loaded from the project at `projectRoot`. */
export async function adapterFor(target: string, projectRoot: string): Promise<AdapterLookup> {
  const name = adapterPackage(target);
  const dir = packageDir(projectRoot, name);
  if (dir === undefined) {
    return {
      diagnostic: KNOWN_TARGETS.includes(target)
        ? FUD1615({ target, missing: name, install: installCommand(target) })
        : FUD0447({ target, available: [...AVAILABLE_TARGETS] }),
    };
  }
  const loaded = (await import(pathToFileURL(entryOf(dir)).href)) as { readonly adapter?: Adapter };
  if (loaded.adapter?.target !== target) {
    return { diagnostic: FUD0447({ target, available: [...AVAILABLE_TARGETS] }) };
  }
  return { adapter: loaded.adapter };
}
