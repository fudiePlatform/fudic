/**
 * The deploy groups of the project the CLI runs in (SDD-92 §4.9): which apps say `deploy`, which
 * groups they make, and each group prepared by its connector, from what the build left in
 * `.fudic/edge/deploy.json`.
 */

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { DeployConfig } from '@fudic/config';
import type { Connector, DeployIo, Prepared } from '@fudic/deploy';
import { connectorFor, deployUnits, readBuiltApp, type ConnectorPackage } from '@fudic/deploy/host';
import type { FudDiagnostic } from '@fudic/diagnostics';
import { findProjects, workspaceRoot, type Project } from '../workspace/discover.js';
import { resolveTarget } from '../workspace/target.js';
import { absolute, toPosix } from '../paths.js';
import type { ReadIo } from '../io.js';
import type { CliError, TargetedOptions } from '../types.js';

/** One app of the project, with its `deploy`. */
export interface DeployApp {
  readonly name: string;
  /** Absolute, POSIX. */
  readonly path: string;
  readonly deploy?: DeployConfig;
}

/** The apps a command is about, and every app of the workspace (whose runtime each group carries). */
export interface DeployScope {
  readonly chosen: readonly DeployApp[];
  readonly all: readonly DeployApp[];
  readonly errors: readonly CliError[];
}

const appOf = (project: Project): DeployApp => ({
  name: project.name,
  path: project.path,
  ...(project.config.deploy === undefined ? {} : { deploy: project.config.deploy }),
});

const within = (path: string, dir: string): boolean => path === dir || path.startsWith(`${dir}/`);

/** A path as two writings of it compare: Windows does not tell `C:` from `c:`. */
const samePath = (path: string): string => (process.platform === 'win32' ? path.toLowerCase() : path);

/**
 * The apps of the command: the one `--project` names; in a workspace, the one the command runs in,
 * or every app under it; otherwise the app it runs in.
 */
export function deployScope(opts: TargetedOptions, io: ReadIo): DeployScope {
  const root = workspaceRoot(opts.cwd, io);
  const all = root === null ? [] : findProjects(root, io).filter((p) => p.config.kind === 'app').map(appOf);
  if (opts.project === undefined && root !== null) {
    const here = toPosix(absolute(opts.cwd, '.'));
    const inside = all.find((app) => within(here, app.path));
    return { chosen: inside === undefined ? all.filter((app) => within(app.path, here)) : [inside], all, errors: [] };
  }
  const resolved = resolveTarget(opts, io);
  if (resolved.target === undefined) return { chosen: [], all, errors: resolved.errors };
  const { path, config } = resolved.target;
  const app = appOf({ name: path.slice(path.lastIndexOf('/') + 1), path, config });
  return { chosen: [app], all: root === null ? [app] : all, errors: [] };
}

/** The apps that go out with the chosen ones: every app of their groups. Static ones stay out. */
export function groupMembers(scope: DeployScope): readonly DeployApp[] {
  const groups = new Set(scope.chosen.flatMap((app) => (app.deploy === undefined || app.deploy.target === 'static' ? [] : [app.deploy.group])));
  return scope.all.filter((app) => app.deploy !== undefined && groups.has(app.deploy.group) && app.deploy.target !== 'static');
}

/** A group ready for its platform. */
export interface ReadyGroup {
  readonly connector: Connector;
  /** The package it was loaded from. */
  readonly package: ConnectorPackage;
  readonly prepared: Prepared;
}

/** How the CLI names a group's connector: `cloudflare (@fudic/cloudflare 0.1.0)`, `@acme/x 1.2.0`. */
export function connectorLabel(target: string, found: ConnectorPackage): string {
  const pkg = found.version === '' ? found.name : `${found.name} ${found.version}`;
  return target === found.name ? pkg : `${target} (${pkg})`;
}

export interface PreparedGroups {
  readonly groups: readonly ReadyGroup[];
  readonly diagnostics: readonly FudDiagnostic[];
}

/** The folder all of `paths` (POSIX, absolute, never none) are in; `''` when they share none. */
export function commonDir(paths: readonly string[]): string {
  return paths.reduce((common, path) => {
    let dir = common;
    while (dir !== '' && !within(samePath(path), samePath(dir))) dir = dir.slice(0, dir.lastIndexOf('/'));
    return dir;
  });
}

/**
 * The groups of `members`, each prepared by its connector from what the build left. Each carries the
 * runtime of every built app where those groups meet (SDD-92 §4.2): groups that share an origin go
 * out together from their common folder, and an app outside it — another project of the same
 * pnpm workspace — is not theirs.
 */
export async function prepareGroups(members: readonly DeployApp[], all: readonly DeployApp[], io: DeployIo): Promise<PreparedGroups> {
  const scope = samePath(commonDir(members.map((app) => app.path)));
  const built = all.filter((app) => within(samePath(app.path), scope)).flatMap((app) => {
    const found = readBuiltApp(app.path);
    return found === undefined ? [] : [found];
  });
  const paths = new Set(members.map((app) => samePath(app.path)));
  const { units, diagnostics } = deployUnits(built);
  const out: FudDiagnostic[] = [...diagnostics];
  const groups: ReadyGroup[] = [];
  for (const unit of units.filter((u) => u.apps.some((app) => paths.has(samePath(app.root))))) {
    const first = unit.apps[0]!;
    const found = await connectorFor(first.deploy!.target, first.root);
    if ('diagnostic' in found) {
      out.push(found.diagnostic);
      continue;
    }
    const prepared = await found.connector.prepare(unit, io);
    out.push(...prepared.diagnostics);
    groups.push({ connector: found.connector, package: found.package, prepared });
  }
  return { groups, diagnostics: out };
}

/** The machine a connector runs on: commands with this Node's environment, their lines to `out`. */
export function nodeDeployIo(root: string, out: (text: string) => void): DeployIo {
  return {
    root,
    log: (line) => out(`${line}\n`),
    run: (command, args, options = {}) =>
      new Promise((resolve) => {
        const child = spawn(command, [...args], {
          cwd: options.cwd ?? root,
          env: { ...process.env, ...options.env },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '';
        let stderr = '';
        createInterface({ input: child.stdout }).on('line', (line) => {
          stdout += `${line}\n`;
          if (options.stream === true) out(`  ${line}\n`);
        });
        createInterface({ input: child.stderr }).on('line', (line) => {
          stderr += `${line}\n`;
          if (options.stream === true) out(`  ${line}\n`);
        });
        child.once('error', (error) => resolve({ code: 1, stdout, stderr: `${stderr}${error.message}\n` }));
        child.once('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
      }),
    start: (command, args, options) => {
      const child = spawn(command, [...args], {
        cwd: options.cwd ?? root,
        env: { ...process.env, ...options.env },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      createInterface({ input: child.stdout }).on('line', options.line);
      createInterface({ input: child.stderr }).on('line', options.line);
      const exited = new Promise<number>((resolve) => {
        child.once('error', () => resolve(1));
        child.once('close', (code) => resolve(code ?? 0));
      });
      return {
        exited,
        stop: () => {
          child.kill();
          return exited;
        },
      };
    },
  };
}
