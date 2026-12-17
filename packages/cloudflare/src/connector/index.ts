/** The Cloudflare connector: Workers with static files, prepared and published with Wrangler. */

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CONTRACT, type Connector } from '@fudic/deploy';
import { wranglerFileOf } from '../wrangler-file.js';
import { SCHEMA } from './limits.js';
import { prepareUnit } from './prepare.js';
import { previewUnit } from './preview.js';
import { publishUnit } from './publish.js';
import { scaffoldPlan } from './scaffold.js';
import { typesArgs, typesStale } from './types-file.js';
import { WRANGLER_ENV, wranglerBin } from './wrangler.js';

/** `cloudflare:workers` in Node: `@fudic/cloudflare/dev`, as this install of the package has it. */
const DEV_ENTRY = fileURLToPath(new URL('../dev/index.js', import.meta.url));

/**
 * The stand-ins of the platform's modules for the app at `root`, and its binding types written again
 * when its Wrangler file changed (`fudic dev` asks this when it starts).
 */
export function devAliasesOf(root: string): Readonly<Record<string, string>> {
  const file = wranglerFileOf(root);
  const bin = wranglerBin(root);
  if (file !== undefined && bin !== undefined && typesStale(file, root)) {
    spawnSync(process.execPath, [bin, ...typesArgs(file, root)], {
      cwd: root,
      env: { ...process.env, ...WRANGLER_ENV },
      stdio: 'ignore',
    });
  }
  return { 'cloudflare:workers': DEV_ENTRY };
}

export const connector: Connector = {
  target: 'cloudflare',
  contract: CONTRACT,
  schema: SCHEMA,
  external: (id) => id.startsWith('cloudflare:'),
  devAliases: (root) => Promise.resolve(devAliasesOf(root)),
  prepare: prepareUnit,
  preview: previewUnit,
  deploy: publishUnit,
  scaffold: scaffoldPlan,
};
