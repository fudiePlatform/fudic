/**
 * What `fudic add cloudflare` writes and installs (SDD-92 §3.6, §3.8): the developer's Wrangler
 * file, `@fudic/cloudflare` and `wrangler` at exact versions, and the types of the bindings in the
 * app's `tsconfig.json`.
 *
 * An app alone keeps `wrangler.jsonc` beside its `fudic.json`; an app of a workspace, its group's
 * `wrangler.<group>.jsonc` at the root of the workspace — even a group of one, so that another app
 * that joins it later finds the same file.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ScaffoldInput, ScaffoldPlan } from '@fudic/deploy';
import { groupWranglerFile } from '../wrangler-file.js';
import { TYPES_FILE } from './types-file.js';
import { DEFAULT_COMPATIBILITY_DATE } from './wrangler-config.js';

/** The version of Wrangler fudic measured with, installed exactly. */
export const WRANGLER_VERSION = '4.172.1';

/** This package's own version: what the app installs. */
const OWN_VERSION = (JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { readonly version: string }).version;

/** Where the Wrangler file of `project` goes: in a workspace, the group's file it already finds, if any. */
export function wranglerFileFor(project: ScaffoldInput): string {
  if (project.workspace === undefined) return join(project.root, 'wrangler.jsonc');
  return groupWranglerFile(dirname(project.root), project.group) ?? join(project.workspace, `wrangler.${project.group}.jsonc`);
}

export function scaffoldPlan(project: ScaffoldInput): ScaffoldPlan {
  const content = [
    `// Your Wrangler settings for the Worker of group "${project.group}": routes, vars, your own bindings.`,
    '// fudic writes name, main, assets, upload_source_maps and the FUDIC_UPLOADS binding itself.',
    '{',
    `  "compatibility_date": "${DEFAULT_COMPATIBILITY_DATE}",`,
    '  "observability": { "enabled": true }',
    '}',
    '',
  ].join('\n');
  const file = wranglerFileFor(project);
  return {
    files: [{ path: file, content, about: "yours, for what is your account's (routes, vars, bindings)" }],
    devDependencies: { '@fudic/cloudflare': OWN_VERSION, wrangler: WRANGLER_VERSION },
    types: [TYPES_FILE],
    // Wrangler's binaries come from install scripts, which pnpm runs only when allowed.
    allowBuilds: ['esbuild', 'workerd'],
    // Beside the Wrangler file: the secrets of `wrangler dev` and what it keeps between runs.
    ignored: { dir: dirname(file), entries: ['.dev.vars*', '.wrangler/'] },
  };
}
