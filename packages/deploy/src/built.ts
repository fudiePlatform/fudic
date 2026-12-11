/** `.fudic/edge/deploy.json` of an app, as the build wrote it (SDD-92 §3.2). */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BuiltApp } from './types.js';

/** Where the build writes it, inside the app. */
const DEPLOY_JSON = '.fudic/edge/deploy.json';

/** The built app at `root`, or `undefined` when it was not built. */
export function readBuiltApp(root: string): BuiltApp | undefined {
  const file = join(root, DEPLOY_JSON);
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as BuiltApp) : undefined;
}
