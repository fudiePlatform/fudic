/**
 * `fudic new <nombre>` (SDD-22 §6.1): a tree that builds. Layout + root route wired
 * against it with `<link rel="layout">`, the Vite config, and with `--sw` the `sw.json` and
 * `sw.headers` that `fudic g sw` adds later otherwise. The Service Worker itself is NOT a user
 * file: the plugin emits `fudic-sw.js`, and the project only declares the policy (SDD-20 §4.7).
 *
 * Without `--workspace` it is a standalone project, with its own `tsconfig.json` and its own
 * `fudic-globals.d.ts` (SDD-44 §4.2), and that is what keeps the one-command start for the
 * case that is still the common one.
 */

import { appFiles, scaffoldChanges, scaffoldRefusal } from './scaffold.js';
import { DEV_PORT } from '../workspace/bases.js';
import { nodeReadIo, type ReadIo } from '../io.js';
import { EMPTY_PLAN, type NewOptions, type Plan, type PlanCommand } from '../types.js';

export function planNew(name: string, opts: NewOptions, io: ReadIo = nodeReadIo()): Promise<Plan> {
  const refused = scaffoldRefusal(name, opts, io);
  if (refused !== null) return Promise.resolve({ ...EMPTY_PLAN, errors: [refused] });

  const { changes, errors } = scaffoldChanges(
    opts,
    appFiles({ dir: name, pkgName: name, up: null, uses: '', guide: true, welcome: opts.bare !== true }, opts),
    io,
  );

  const message = `chore: create app ${name}`;
  return Promise.resolve({
    ...EMPTY_PLAN,
    changes,
    errors,
    commands: setupCommands(name, opts, message),
    report: [
      '',
      `Created app ${name}`,
      ...setupReport(opts, message),
      '',
      'Next',
      `  cd ${name}`,
      `  ${opts.pm} dev${' '.repeat(Math.max(1, 15 - opts.pm.length))}http://localhost:${DEV_PORT}/`,
      `  ${opts.pm} test${' '.repeat(Math.max(1, 14 - opts.pm.length))}unit tests`,
      `  ${opts.pm} spec${' '.repeat(Math.max(1, 14 - opts.pm.length))}.fudspec criteria, in a browser`,
    ],
  });
}

/**
 * The install and the initial commit, as plan commands rather than as side effects: a
 * `--dry-run` that did not list them would describe a command that does more than it says.
 *
 * `-b main`, not a bare `git init`: without it the branch is whatever `init.defaultBranch`
 * happens to be, which is `master` when nobody configured one. The scaffold has an opinion.
 */
export function setupCommands(dir: string, opts: NewOptions, message: string): readonly PlanCommand[] {
  const commands: PlanCommand[] = [];
  if (opts.install) commands.push({ command: opts.pm, args: ['install'], dir, quiet: true });
  if (opts.git) {
    commands.push({ command: 'git', args: ['init', '-b', 'main'], dir, quiet: true });
    commands.push({ command: 'git', args: ['add', '-A'], dir, quiet: true });
    commands.push({ command: 'git', args: ['commit', '-m', message], dir, quiet: true });
  }
  return commands;
}

/** What the report says of those commands, once they ran (BUG-50 §6.2). */
export function setupReport(opts: NewOptions, message: string): readonly string[] {
  const lines = [
    ...(opts.install ? [`  Installed dependencies (${opts.pm})`] : []),
    ...(opts.git ? [`  Committed: "${message}"`] : []),
  ];
  return lines.length === 0 ? [] : ['', ...lines];
}
