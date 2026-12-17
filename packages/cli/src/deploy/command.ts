/**
 * `fudic build` with `deploy`, and `fudic deploy` (SDD-92 §4.9).
 *
 * After every app built, the build prepares each group with `deploy` the apps belong to, through
 * its connector, and checks it: an error there fails the build as one of Vite's would. `fudic
 * deploy` is that build, and then each group published; with `--dry-run`, all but the publishing.
 */

import { format, FUD1610, type FudDiagnostic } from '@fudic/diagnostics';
import { shownPath, type DeployIo } from '@fudic/deploy';
import type { ReadIo } from '../io.js';
import type { TargetedOptions } from '../types.js';
import type { PreviewGroup } from '../serve/workspace.js';
import { connectorLabel, deployScope, groupMembers, prepareGroups, type DeployScope, type ReadyGroup } from './groups.js';

/** What the build and the deploy need of the machine. */
export interface DeployDeps {
  readonly readIo: ReadIo;
  /** The connector's machine, rooted where the command runs. */
  io(root: string): DeployIo;
  out(text: string): void;
  err(text: string): void;
}

/** How many of its last lines a preview that stopped before answering says again, on stderr. */
const PREVIEW_TAIL = 30;

/** Every diagnostic said; whether one was an error. */
function say(diagnostics: readonly FudDiagnostic[], deps: DeployDeps): boolean {
  for (const diagnostic of diagnostics) (diagnostic.severity === 'error' ? deps.err : deps.out)(`${format(diagnostic)}\n`);
  return diagnostics.some((d) => d.severity === 'error');
}

export interface PrepareOutcome {
  /** 0, or 1 when a group could not be prepared. */
  readonly code: number;
  readonly groups: readonly ReadyGroup[];
}

/** The groups the built apps of `scope` belong to, prepared and checked. Nothing without `deploy`. */
export async function prepareScope(scope: DeployScope, root: string, deps: DeployDeps): Promise<PrepareOutcome> {
  const members = groupMembers(scope);
  if (members.length === 0) return { code: 0, groups: [] };
  const { groups, diagnostics } = await prepareGroups(members, scope.all, deps.io(root));
  for (const group of groups) {
    const { unit, dir } = group.prepared;
    deps.out(`  prepared ${unit.name} with ${connectorLabel(group.connector.target, group.package)} · ${unit.apps.map((app) => app.base).join(' ')} · ${shownPath(root, dir)}\n`);
  }
  return { code: say(diagnostics, deps) ? 1 : 0, groups };
}

/** After `fudic build`: the groups of what it built. */
export function prepareAfterBuild(opts: TargetedOptions, deps: DeployDeps): Promise<PrepareOutcome> {
  return prepareScope(deployScope(opts, deps.readIo), opts.cwd, deps);
}

/**
 * Why `fudic deploy` has nothing to do (`FUD1610`), or `undefined` when it has: an app with a
 * `deploy` that is not `static` among those it was asked for.
 */
export function nothingToDeploy(scope: DeployScope): FudDiagnostic | undefined {
  if (groupMembers(scope).length > 0) return undefined;
  const fixed = scope.chosen.find((app) => app.deploy?.target === 'static');
  return fixed === undefined ? FUD1610({ reason: 'none' }) : FUD1610({ reason: 'static', app: fixed.name });
}

/** The project names `fudic deploy` builds: every app of the groups it publishes. */
export function appsToBuild(scope: DeployScope): readonly string[] {
  return groupMembers(scope).map((app) => app.name);
}

/**
 * The groups `fudic preview` serves through their platform's preview, prepared from what was
 * built; `null` when one could not be prepared (said).
 */
export async function previewGroups(opts: TargetedOptions, deps: DeployDeps): Promise<readonly PreviewGroup[] | null> {
  const scope = deployScope(opts, deps.readIo);
  const ready = await prepareScope(scope, opts.cwd, deps);
  if (ready.code !== 0) return null;
  const members = groupMembers(scope);
  return ready.groups.map(({ connector, prepared }) => ({
    paths: new Set(members.filter((app) => app.deploy!.group === prepared.unit.name).map((app) => app.path)),
    start: (port, line) => {
      const io = deps.io(opts.cwd);
      // The last lines it wrote: what it said before stopping, if it stops before it answers.
      const last: string[] = [];
      const running = connector.preview(prepared, port, {
        ...io,
        log: (text) => {
          last.push(text);
          if (last.length > PREVIEW_TAIL) last.shift();
          line(text, 'out');
        },
      });
      running.ready.catch((error: unknown) => {
        line(`${String(error)}; its last lines:`, 'err');
        for (const text of last) line(`  ${text}`, 'err');
      });
      return { stop: () => running.close() };
    },
  }));
}

/** Each group published, or with `dryRun` only said; the exit code. */
export async function publish(groups: readonly ReadyGroup[], dryRun: boolean, root: string, deps: DeployDeps): Promise<number> {
  let failed = false;
  for (const group of groups) {
    const { connector, prepared } = group;
    deps.out(`\n▸ ${prepared.unit.name}  ${dryRun ? 'would publish' : 'publishing'} to ${connectorLabel(connector.target, group.package)}\n`);
    const result = await connector.deploy(prepared, deps.io(root), { dryRun });
    failed = say(result.diagnostics, deps) || failed;
    for (const url of result.urls) deps.out(`  ${url}\n`);
  }
  return failed ? 1 : 0;
}
