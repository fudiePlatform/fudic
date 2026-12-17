/**
 * `deploy` in `fudic.json` (SDD-92 §3.5): where `fudic deploy` publishes the app. `target` names
 * the connector (`cloudflare` is `@fudic/cloudflare`; any other, its package's name);
 * `group` joins the apps that go out together; `deploy.<target>` is what only that connector reads,
 * and its own schema validates it, not this reader.
 */

import { ID_PATTERN } from './constants.js';

/** What a project says about where it is published. */
export interface DeployConfig {
  /** The connector: `cloudflare` is `@fudic/cloudflare`; `static` is `dist/` on any file server; any other, the package of a connector (`@acme/fudic-netlify`). */
  readonly target: string;
  /** The apps of one group go out together. The app's `id` when the file declares none. */
  readonly group: string;
  /** `deploy.<target>`, as written: its connector validates it. `{}` when absent. */
  readonly options: Readonly<Record<string, unknown>>;
}

/** What a target is called: one of fudic's (`cloudflare`), or an npm package name (`@acme/fudic-netlify`). */
export const TARGET_PATTERN = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/u;

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** `deploy` read: the config, or why it is not one. */
export type DeployRead = { readonly deploy: DeployConfig } | { readonly reason: string };

/** `deploy` of a `fudic.json` whose `id` is `id`. */
export function readDeploy(value: unknown, id: string): DeployRead {
  if (!isObject(value)) return { reason: 'it is not an object' };
  const { target, group, ...rest } = value;
  if (typeof target !== 'string' || !TARGET_PATTERN.test(target)) {
    return { reason: `"target" must name a connector, like "cloudflare", "static" or the package of a connector; it is ${JSON.stringify(target)}` };
  }
  if (group !== undefined && (typeof group !== 'string' || !ID_PATTERN.test(group))) {
    return { reason: `"group" must be lowercase and may contain hyphens, like an "id"; it is ${JSON.stringify(group)}` };
  }
  const unknown = Object.keys(rest).find((key) => key !== target);
  if (unknown !== undefined) return { reason: `"${unknown}" is not "target", "group" or "${target}"` };
  const options = rest[target];
  if (options !== undefined && !isObject(options)) return { reason: `"${target}" is not an object` };
  const named = group ?? id;
  if (named === '') return { reason: '"group" is missing, and the file has no "id" to take it from' };
  return { deploy: { target, group: named, options: options ?? {} } };
}
