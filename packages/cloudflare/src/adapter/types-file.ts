/**
 * `worker-configuration.d.ts` of an app (SDD-92 §4.9): the types of its bindings, as `wrangler
 * types` writes them from the Wrangler file. Written again when the file is newer than they are —
 * by the build and by `fudic dev`.
 */

import { existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { DeployIo } from '@fudic/deploy';
import { runWrangler } from './wrangler.js';

/** The file the app's `tsconfig.json` names in `compilerOptions.types`. */
export const TYPES_FILE = 'worker-configuration.d.ts';

/** Whether the types of `root` are older than `wranglerFile`, or missing. */
export function typesStale(wranglerFile: string, root: string): boolean {
  const types = join(root, TYPES_FILE);
  return !existsSync(types) || statSync(types).mtimeMs < statSync(wranglerFile).mtimeMs;
}

/**
 * `wrangler types` for the app at `root`, run from it: relative paths, so the command the file
 * records is the same on every machine. Only the bindings: the runtime's types are the app's own.
 */
export const typesArgs = (wranglerFile: string, root: string): readonly string[] => [
  'types',
  TYPES_FILE,
  '--config',
  relative(root, wranglerFile).replace(/\\/gu, '/'),
  '--include-runtime=false',
];

/** The types of the app at `root`, written again when stale. */
export async function ensureTypes(io: DeployIo, bin: string, wranglerFile: string, root: string): Promise<void> {
  if (!typesStale(wranglerFile, root)) return;
  const result = await runWrangler(io, bin, typesArgs(wranglerFile, root), root);
  if (result.code !== 0) io.log(`  ${TYPES_FILE} was not written: wrangler types failed`);
}
