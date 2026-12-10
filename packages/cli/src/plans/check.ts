/**
 * `fudic test`, `fudic spec` (BUG-50 §3.1) and `fudic build` (CLI-11): the unit tests, the
 * `.fudspec` criteria or the build of the project the command runs in — or of every project,
 * from the root of a workspace.
 *
 * Plans of commands and nothing else: each project already knows how to run its own (its
 * `test` and `spec` scripts). From the root, one command per project that has the script, in
 * the order the workspace lists them — one at a time, because the criteria open a browser each.
 * `run.ts` runs them all, says which is which and sums them up (BUG-51); it does not stop at the
 * first that fails.
 *
 * `--silent`: pnpm's own lines — the scope, the `$ vitest run` echo — say nothing the heading
 * does not say better. And so pnpm does not install before the script (`verify-deps-before-run`,
 * on by default in pnpm 11): `--silent` would hide that install too, and when it failed the run
 * said only FAILED (CLI-47). Without it, a missing package is the script's own error, in full.
 */

import { findProjects, workspaceRoot } from '../workspace/discover.js';
import { resolveTarget } from '../workspace/target.js';
import { nodeReadIo, type ReadIo } from '../io.js';
import { absolute, joinPosix, relativeTo, toPosix } from '../paths.js';
import { EMPTY_PLAN, type Plan, type PlanCommand, type TargetedOptions } from '../types.js';

export type CheckKind = 'test' | 'spec' | 'build';

/** One project's run: the command, and the name its heading and the summary say. */
export interface CheckCommand extends PlanCommand {
  readonly label: string;
  /** The project's own `test` / `spec` script, as written: what tells a scaffolded one apart. */
  readonly script: string;
}

/** The `test` script `fudic new` writes: projects that keep it can share one vitest. */
export const SCAFFOLD_TEST_SCRIPT = 'vitest run';

/** The `build` script `fudic new` writes: a project that keeps it is built through Vite's API. */
export const SCAFFOLD_BUILD_SCRIPT = 'vite build';

/** A plan of `fudic test` / `fudic spec`: its commands, each named. */
export interface CheckPlan extends Plan {
  readonly commands: readonly CheckCommand[];
  /**
   * Every project is on the scaffold's `vitest run`, so one vitest can run them all. A project
   * that wrote its own script runs it, and then each goes on its own.
   */
  readonly shared: boolean;
  /** `--project` named a library with no script of its own: its apps compile it (CLI-11). */
  readonly library?: string;
}

function checkPlan(kind: CheckKind, commands: readonly CheckCommand[]): CheckPlan {
  const shared = kind === 'test' && commands.length > 0 && commands.every((c) => c.script === SCAFFOLD_TEST_SCRIPT);
  return { ...EMPTY_PLAN, commands, report: [], shared };
}

/** The script the project at `path` declares, if it declares one. No `package.json`, none. */
function scriptOf(path: string, kind: CheckKind, io: ReadIo): string | undefined {
  const file = joinPosix(path, 'package.json');
  if (!io.exists(file)) return undefined;
  try {
    const script = (JSON.parse(io.read(file)) as { readonly scripts?: Readonly<Record<string, unknown>> }).scripts?.[kind];
    return typeof script === 'string' ? script : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A script that is this very command: running it would run `fudic test` inside `fudic test`.
 * The root of a workspace keeps one, to run every project; an app on its own whose
 * `pnpm-workspace.yaml` only holds pnpm's settings keeps `vitest run`, and that one runs.
 */
function runsItself(kind: CheckKind, script: string): boolean {
  const words = script.split(/[\s;&|]+/u);
  return words.some((word, i) => word === 'fudic' && words[i + 1] === kind);
}

function commandFor(kind: CheckKind, cwd: string, path: string, label: string, script: string): CheckCommand {
  return { command: 'pnpm', args: ['--silent', '--config.verify-deps-before-run=false', 'run', kind], dir: relativeTo(cwd, path) || '.', label, script };
}

/** Whether `path` is `dir` or under it; both absolute, POSIX. */
function within(path: string, dir: string): boolean {
  return path === dir || path.startsWith(`${dir}/`);
}

export function planCheck(kind: CheckKind, opts: TargetedOptions, io: ReadIo = nodeReadIo()): Promise<CheckPlan> {
  const root = workspaceRoot(opts.cwd, io);
  const here = toPosix(absolute(opts.cwd, '.'));
  const projects = opts.project === undefined && root !== null ? findProjects(root, io) : [];
  // Outside every project — the root, or a workspace nested in another one (CLI-2): every project
  // under it with the script. A root whose own script is this command is not one of them; a
  // project that lives at the root with a script of its own is.
  if (root !== null && opts.project === undefined && (here === root || !projects.some((project) => within(here, project.path)))) {
    const commands = projects.filter((project) => within(project.path, here)).flatMap((project) => {
      const script = scriptOf(project.path, kind, io);
      return script === undefined || runsItself(kind, script) ? [] : [commandFor(kind, opts.cwd, project.path, project.name, script)];
    });
    return Promise.resolve(checkPlan(kind, commands));
  }
  const resolved = resolveTarget(opts, io);
  if (resolved.target === undefined) return Promise.resolve({ ...EMPTY_PLAN, commands: [], errors: resolved.errors, shared: false });
  const { path } = resolved.target;
  const script = scriptOf(path, kind, io);
  const label = path.slice(path.lastIndexOf('/') + 1);
  // A library publishes its `.fud` as they are, and the apps that use it compile them.
  if (script === undefined && kind === 'build' && resolved.target.config.kind === 'lib') return Promise.resolve({ ...checkPlan(kind, []), library: label });
  return Promise.resolve(checkPlan(kind, script === undefined ? [] : [commandFor(kind, opts.cwd, path, label, script)]));
}
