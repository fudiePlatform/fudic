/**
 * What the app's deploy target says about its server code (SDD-92 §4.7): the modules the platform
 * gives (`cloudflare:*`), which the server build leaves as imports, and what they are in Node —
 * in dev, in the prerender and in `vite preview` — the same file the connector hands over.
 */

import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { DeployConfig } from '@fudic/config';
import { checkOptions, connectorFor } from '@fudic/deploy/host';
import type { FudDiagnostic } from '@fudic/diagnostics';

/** The platform of the app's deploy target, as the build and dev ask it. */
export interface Platform {
  /** Whether the server build leaves `id` as an import for the platform. */
  external(id: string): boolean;
  /** What each of those modules is in Node: specifier → file. */
  readonly aliases: Readonly<Record<string, string>>;
}

/** The target's platform, and what is wrong with it; `null` without a target that has a connector. */
export interface PlatformLookup {
  readonly platform: Platform | null;
  readonly diagnostics: readonly FudDiagnostic[];
}

/** The platform of `deploy`, from the connector installed in the project at `root`. */
export async function platformOf(root: string, deploy: DeployConfig | undefined): Promise<PlatformLookup> {
  if (deploy === undefined || deploy.target === 'static') return { platform: null, diagnostics: [] };
  const found = await connectorFor(deploy.target, root);
  if ('diagnostic' in found) return { platform: null, diagnostics: [found.diagnostic] };
  const { connector } = found;
  return {
    platform: { external: (id) => connector.external(id), aliases: await connector.devAliases(root) },
    diagnostics: checkOptions(deploy, connector.schema),
  };
}

/** The alias sets already taught to this process's loader. */
const registered = new Set<string>();

/**
 * Teaches Node's loader `aliases`, once per set: what the prerender and `vite preview` import from
 * `.fudic/edge` names the platform's modules, and Node has none of them.
 */
export function registerAliases(aliases: Readonly<Record<string, string>>): void {
  const urls = Object.fromEntries(Object.entries(aliases).map(([from, to]) => [from, pathToFileURL(to).href]));
  const key = JSON.stringify(urls);
  if (Object.keys(urls).length === 0 || registered.has(key)) return;
  registered.add(key);
  const hooks = [
    'let map = {};',
    'export async function initialize(data) { map = data; }',
    'export async function resolve(specifier, context, next) {',
    '  const to = map[specifier];',
    '  return to === undefined ? next(specifier, context) : { url: to, shortCircuit: true };',
    '}',
  ].join('\n');
  register(`data:text/javascript,${encodeURIComponent(hooks)}`, { data: urls });
}
