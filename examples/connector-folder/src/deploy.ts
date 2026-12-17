/**
 * `fudic deploy` of a group: a copy of what was prepared, as a new release.
 *
 *     <to>/                    `deploy["fudic-connector-folder"].to`; with --env, <to>/<env>/
 *     ├── releases/1/, 2/ …    each publication, kept
 *     ├── current              the number of the release served
 *     ├── secret               FUDIC_SECRET: created once, never touched again
 *     ├── start.mjs            node start.mjs serves the current release
 *     └── undo.mjs             node undo.mjs serves the one before
 */

import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { shownPath, type DeployIo, type DeployOptions, type DeployResult, type Prepared } from '@fudic/deploy';
import { optionsOf } from './options.js';
import { RUNTIME } from './prepare.js';
import { randomSecret } from './preview.js';

/** The releases already in `target`, by number. */
export function releasesIn(target: string): readonly number[] {
  const dir = join(target, 'releases');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => /^\d+$/u.test(name))
    .map(Number)
    .sort((a, b) => a - b);
}

/** Where a group publishes: its `to`, or the folder of `env` in it. */
export const targetOf = (to: string, env?: string): string => (env === undefined ? to : join(to, env));

export function deployUnit(prepared: Prepared, io: DeployIo, options: DeployOptions): Promise<DeployResult> {
  const target = targetOf(optionsOf(prepared.unit).to, options.env);
  const release = (releasesIn(target).at(-1) ?? 0) + 1;
  const into = join(target, 'releases', String(release));
  if (options.dryRun) {
    io.log(`  would publish release ${release} to ${shownPath(io.root, into)}`);
    return Promise.resolve({ urls: [], diagnostics: [] });
  }
  mkdirSync(into, { recursive: true });
  cpSync(prepared.dir, into, { recursive: true });
  writeFileSync(join(target, 'current'), `${release}\n`);
  // A secret that exists is never touched: changing it would sign out every open session.
  if (!existsSync(join(target, 'secret'))) {
    writeFileSync(join(target, 'secret'), `${randomSecret()}\n`);
    io.log('  FUDIC_SECRET: a new one, in secret');
  }
  for (const name of ['start.mjs', 'undo.mjs']) copyFileSync(join(RUNTIME, name), join(target, name));
  io.log(`  release ${release} in ${shownPath(io.root, target)}: node ${shownPath(io.root, join(target, 'start.mjs'))} serves it`);
  return Promise.resolve({
    urls: [],
    version: String(release),
    undo: `node ${shownPath(io.root, join(target, 'undo.mjs'))}`,
    diagnostics: [],
  });
}
