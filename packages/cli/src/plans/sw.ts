/**
 * `fudic g sw`: the Service Worker of an app that started without one. It writes the two files
 * `fudic new --sw` would have written — `sw.json`, what it caches, and `sw.headers`, the headers
 * of `/fudic-sw.js` — from the same `swFiles`, so an app that adds it later has the same policy
 * as one that started with it. The worker itself is never a user file: the plugin emits it.
 *
 * A file already there is kept, and only the other is written: an app from before `sw.headers`
 * existed gets it without losing what its `sw.json` says. With both there the app already has a
 * Service Worker (FUD0789), unless `--force` writes them anew. A library is not served, so it has no Service Worker (FUD0788).
 */

import { FUD0788, FUD0789 } from '@fudic/diagnostics';
import { absolute } from '../paths.js';
import { targetChange } from '../project.js';
import { projectName } from '../workspace/modules.js';
import { resolveTarget } from '../workspace/target.js';
import { nodeReadIo, type ReadIo } from '../io.js';
import { EMPTY_PLAN, type FileChange, type Plan, type TargetedOptions } from '../types.js';
import { SW_FILES, swFiles } from './scaffold.js';

export function planSw(opts: TargetedOptions, io: ReadIo = nodeReadIo()): Promise<Plan> {
  const resolved = resolveTarget(opts, io);
  if (resolved.target === undefined) return Promise.resolve({ ...EMPTY_PLAN, errors: resolved.errors });
  const target = resolved.target;
  if (target.config.kind === 'lib') return Promise.resolve({ ...EMPTY_PLAN, errors: [FUD0788({ project: projectName(target) })] });

  const files = swFiles(target.dir);
  const there = files.filter(([file]) => io.exists(absolute(opts.cwd, file)));
  if (there.length === files.length && !opts.force) {
    return Promise.resolve({ ...EMPTY_PLAN, errors: [FUD0789({ project: projectName(target) })] });
  }

  const changes: FileChange[] = [];
  const kept: string[] = [];
  files.forEach(([file, contents], at) => {
    if (there.some(([present]) => present === file) && !opts.force) {
      kept.push(SW_FILES[at]!);
      return;
    }
    // Text, and either missing or `--force`: `targetChange` gives a change, never an error.
    changes.push(targetChange(opts.cwd, file, contents as string, opts.force, io).change!);
  });

  return Promise.resolve({
    ...EMPTY_PLAN,
    changes,
    report: [
      '',
      `Service Worker for ${projectName(target)}`,
      ...files.map((_, at) => `  ${SW_FILES[at]!.padEnd(12)}${kept.includes(SW_FILES[at]!) ? 'kept as it was' : at === 0 ? 'what it caches' : 'the headers of /fudic-sw.js'}`),
      '  the build emits /fudic-sw.js and every page registers it',
    ],
  });
}
