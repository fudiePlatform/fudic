/**
 * The connector of a target, from the project's own `node_modules`, at the exact version the
 * project installed: `cloudflare` is `@fudic/cloudflare`, and any other target is the name of the
 * package of a connector someone else wrote (`@acme/fudic-netlify`). It must speak this copy's
 * `CONTRACT`. Errors are diagnostics.
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { FUD0447, FUD1615, FUD1630, type ProjectDiagnostic } from '@fudic/diagnostics';
import { CONTRACT } from './contract.js';
import type { Connector } from './types.js';

/** The targets fudic publishes a connector for. */
export const KNOWN_TARGETS: readonly string[] = ['cloudflare'];

/** What `fudic new --target` and `fudic add` accept: every connector, and `static`, which needs none. */
export const AVAILABLE_TARGETS: readonly string[] = ['static', ...KNOWN_TARGETS];

/** The package of a target's connector: fudic's own under `@fudic/`, any other is its package's name. */
export const connectorPackage = (target: string): string => (KNOWN_TARGETS.includes(target) ? `@fudic/${target}` : target);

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

interface Manifest {
  readonly version?: string;
  readonly main?: string;
  readonly exports?: { readonly '.'?: { readonly import?: string; readonly default?: string } | string };
}

const manifestOf = (dir: string): Manifest => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest;

/** The file a package's `import` of its main entry loads. */
function entryOf(dir: string): string {
  const manifest = manifestOf(dir);
  const dot = manifest.exports?.['.'];
  return join(dir, (typeof dot === 'string' ? dot : (dot?.import ?? dot?.default)) ?? manifest.main ?? 'index.js');
}

/**
 * Package `name` as the project at `from` installed it, imported; `undefined` when it has none.
 * A platform's tool is the project's, at its exact version, never a dependency of a connector.
 */
export async function importFromProject(from: string, name: string): Promise<unknown> {
  const dir = packageDir(from, name);
  return dir === undefined ? undefined : import(pathToFileURL(entryOf(dir)).href);
}

/** The package a connector came from, as its `package.json` says. */
export interface ConnectorPackage {
  readonly name: string;
  /** `''` when its `package.json` has none. */
  readonly version: string;
}

export type ConnectorLookup =
  | { readonly connector: Connector; readonly package: ConnectorPackage }
  /** `otherContract`: the package is a connector, for another contract (`FUD1630`). */
  | { readonly diagnostic: ProjectDiagnostic; readonly otherContract: boolean };

/** The connector of `target`, loaded from the project at `projectRoot`. */
export async function connectorFor(target: string, projectRoot: string): Promise<ConnectorLookup> {
  const name = connectorPackage(target);
  const dir = packageDir(projectRoot, name);
  if (dir === undefined) {
    return {
      diagnostic: KNOWN_TARGETS.includes(target)
        ? FUD1615({ target, missing: name, install: installCommand(target) })
        : FUD0447({ target, available: [...AVAILABLE_TARGETS] }),
      otherContract: false,
    };
  }
  const found: ConnectorPackage = { name, version: manifestOf(dir).version ?? '' };
  const loaded = (await import(pathToFileURL(entryOf(dir)).href)) as { readonly connector?: Connector; readonly adapter?: unknown };
  const unavailable = { diagnostic: FUD0447({ target, available: [...AVAILABLE_TARGETS] }), otherContract: false };
  const other = (contract: number): ConnectorLookup => ({ diagnostic: FUD1630({ ...found, contract, expected: CONTRACT }), otherContract: true });
  if (loaded.connector === undefined) {
    // An `adapter` is a connector written before the contract had a number: contract 0.
    return loaded.adapter === undefined ? unavailable : other(0);
  }
  const contract = typeof loaded.connector.contract === 'number' ? loaded.connector.contract : 0;
  if (contract !== CONTRACT) return other(contract);
  if (loaded.connector.target !== target) return unavailable;
  return { connector: loaded.connector, package: found };
}
