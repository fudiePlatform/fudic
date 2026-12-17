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

import { fileURLToPath } from 'node:url';
import { appFiles, scaffoldChanges, scaffoldRefusal } from './scaffold.js';
import { DEV_PORT } from '../workspace/bases.js';
import { nearestWith, WORKSPACE_FILE } from '../workspace/discover.js';
import { relativeTo } from '../paths.js';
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
  const around = surroundingsOf(opts.cwd, io);
  return Promise.resolve({
    ...EMPTY_PLAN,
    changes,
    errors,
    commands: setupCommands(name, opts, message, around),
    report: [
      '',
      `Created app ${name}`,
      ...setupReport(opts, message, around),
      '',
      'Next',
      `  cd ${name}`,
      `  fudic dev          http://localhost:${DEV_PORT}/`,
      '  fudic test         unit tests',
      '  fudic spec         .fudspec criteria, in a browser',
    ],
  });
}

/**
 * Where a new project lands: the git repository and the pnpm workspace it is already inside, if
 * any (CLI-1, CLI-2). A project created inside a repository is part of it, not a repository of
 * its own; one created inside a workspace is installed by that workspace.
 */
export interface Surroundings {
  /** The directory that holds the enclosing `.git`, relative to `cwd`; `null` outside any. */
  readonly repo: string | null;
  /** The root of the enclosing pnpm workspace, relative to `cwd`; `null` outside any. */
  readonly workspace: string | null;
}

/** What surrounds `cwd`: `.git` and `pnpm-workspace.yaml` at or above it. */
export function surroundingsOf(cwd: string, io: ReadIo): Surroundings {
  const at = (file: string): string | null => {
    const dir = nearestWith(cwd, file, io);
    return dir === null ? null : relativeTo(cwd, dir) || '.';
  };
  return { repo: at('.git'), workspace: at(WORKSPACE_FILE) };
}

/**
 * The install and the initial commit, as plan commands rather than as side effects: a
 * `--dry-run` that did not list them would describe a command that does more than it says.
 *
 * `-b main`, not a bare `git init`: without it the branch is whatever `init.defaultBranch`
 * happens to be, which is `master` when nobody configured one. The scaffold has an opinion.
 *
 * Inside a repository there is no `git init` and no commit (CLI-1): a second repository inside
 * the first is one `git add` would take for an embedded one, and what to commit is the author's.
 * `installDir` is where the install runs: the project, or the workspace that took it in (CLI-2).
 */
export function setupCommands(dir: string, opts: NewOptions, message: string, around: Surroundings, installDir = dir): readonly PlanCommand[] {
  const commands: PlanCommand[] = [];
  if (opts.install) commands.push({ command: opts.pm, args: ['install'], dir: installDir, quiet: true });
  // `--target <t>` is `new` + `add <t>` (SDD-92 §3.6): the add that writes `deploy` and installs
  // the connector, run by this same CLI in the new app. `static`, the default, needs nothing.
  if (opts.target !== 'static') {
    commands.push({
      command: process.execPath,
      args: [fileURLToPath(new URL('../bin.js', import.meta.url)), 'add', opts.target],
      dir,
      quiet: true,
      shown: `fudic add ${opts.target}`,
    });
  }
  if (opts.git && around.repo === null) {
    commands.push({ command: 'git', args: ['init', '-b', 'main'], dir, quiet: true });
    commands.push({ command: 'git', args: ['add', '-A'], dir, quiet: true });
    commands.push({ command: 'git', args: ['commit', '-m', message], dir, quiet: true });
  }
  return commands;
}

/** What the report says of those commands, once they ran (BUG-50 §6.2). */
export function setupReport(opts: NewOptions, message: string, around: Surroundings): readonly string[] {
  const lines = [
    ...(opts.install ? [`  Installed dependencies (${opts.pm})`] : []),
    ...(opts.target !== 'static' ? [`  Ready to deploy to ${opts.target}: fudic add ${opts.target}`] : []),
    ...(opts.git && around.repo === null ? [`  Committed: "${message}"`] : []),
    ...(opts.git && around.repo !== null ? [`  Inside the git repository at ${around.repo}: no git init, nothing committed`] : []),
  ];
  return lines.length === 0 ? [] : ['', ...lines];
}
