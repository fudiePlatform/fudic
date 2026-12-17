/**
 * `fudic add <target>` (SDD-92 §3.6): where the app is deployed. `deploy` in its `fudic.json`,
 * with `--group` or the app's `id`; and, for a target with a connector, what its `scaffold` says —
 * its files, its packages at exact versions, and the types of its `tsconfig.json`.
 *
 * The connector is the project's when it has one, else the one this CLI carries: before `add`, the
 * project does not have it yet.
 */

import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseJsonc, type Connector } from '@fudic/deploy';
import { connectorFor, KNOWN_TARGETS, type ConnectorPackage } from '@fudic/deploy/host';
import { joinPosix, relativeTo, toPosix } from '../paths.js';
import { configChange, readConfigObject } from '../workspace/config-edit.js';
import { WORKSPACE_FILE, workspaceOf, workspaceRoot } from '../workspace/discover.js';
import { fudicVersionOf, installFor, projectName } from '../workspace/modules.js';
import { resolveTarget, type Target } from '../workspace/target.js';
import type { ReadIo } from '../io.js';
import { EMPTY_PLAN, type AddOptions, type FileChange, type Plan } from '../types.js';

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

interface FoundConnector {
  readonly connector?: Connector;
  readonly package?: ConnectorPackage;
  readonly plan?: Plan;
}

/**
 * The connector of `name`: the project's, or this CLI's own when the project has none. One the
 * project has for another contract is an error, never replaced by the CLI's.
 */
async function connectorOf(name: string, project: string): Promise<FoundConnector> {
  const own = await connectorFor(name, project);
  if ('connector' in own) return own;
  const failed = { plan: { ...EMPTY_PLAN, errors: [own.diagnostic] } };
  if (own.diagnostic.code === 'FUD1630') return failed;
  const carried = await connectorFor(name, dirname(fileURLToPath(import.meta.url)));
  return 'connector' in carried ? carried : failed;
}

/** `package.json` of `target` with `packages` in its `devDependencies`; nothing when they are all there. */
function devDependenciesChange(target: Target, packages: Readonly<Record<string, string>>, io: ReadIo): FileChange | undefined {
  const file = joinPosix(target.path, 'package.json');
  const before = io.read(file);
  const json = JSON.parse(before) as Record<string, unknown>;
  const dev = isObject(json['devDependencies']) ? json['devDependencies'] : {};
  const missing = Object.entries(packages).filter(([name, version]) => dev[name] !== version);
  if (missing.length === 0) return undefined;
  const next = { ...json, devDependencies: { ...dev, ...Object.fromEntries(missing) } };
  return { kind: 'modify', path: joinPosix(target.dir, 'package.json'), contents: `${JSON.stringify(next, null, 2)}\n`, before };
}

/**
 * `tsconfig.json` of `target` with `files` in its `include`, written into the text so the rest stays
 * as the author wrote it; nothing when they are there, or it has no `include` to add them to.
 */
function includeChange(target: Target, files: readonly string[], io: ReadIo): FileChange | undefined {
  const file = joinPosix(target.path, 'tsconfig.json');
  if (files.length === 0 || !io.exists(file)) return undefined;
  const before = io.read(file);
  // TypeScript reads it as JSON with comments: so does this.
  const json = parseJsonc(before) as { readonly include?: unknown };
  const had = Array.isArray(json.include) ? (json.include as unknown[]) : undefined;
  const missing = files.filter((one) => !(had ?? []).includes(one));
  const open = /"include"\s*:\s*\[/u.exec(before);
  if (had === undefined || missing.length === 0 || open === null) return undefined;
  const at = open.index + open[0].length;
  const added = missing.map((one) => JSON.stringify(one)).join(', ');
  const contents = `${before.slice(0, at)}${added}${had.length > 0 ? ', ' : ''}${before.slice(at)}`;
  return { kind: 'modify', path: joinPosix(target.dir, 'tsconfig.json'), contents, before };
}

/**
 * `pnpm-workspace.yaml` at `dir` with each of `packages` set to `true` in its `allowBuilds`: the
 * file made when there is none, the block added when it has none, a line already there (`false`,
 * or pnpm's own "set this to true or false") rewritten. Nothing when they are all allowed. Written
 * by hand, as the rest of the CLI reads the file.
 */
export function allowBuildsChange(dir: string, packages: readonly string[], cwd: string, io: ReadIo): FileChange | undefined {
  if (packages.length === 0) return undefined;
  const file = joinPosix(dir, WORKSPACE_FILE);
  const path = relativeTo(cwd, file);
  const allow = (pkg: string): string => `  ${pkg}: true`;
  if (!io.exists(file)) return { kind: 'create', path, contents: `allowBuilds:\n${packages.map(allow).join('\n')}\n` };
  const before = io.read(file);
  const lines = before.split(/\r?\n/u);
  const at = lines.findIndex((line) => /^allowBuilds\s*:/u.test(line));
  if (at < 0) {
    const sep = before.length === 0 || before.endsWith('\n') ? '' : '\n';
    return { kind: 'modify', path, contents: `${before}${sep}allowBuilds:\n${packages.map(allow).join('\n')}\n`, before };
  }
  let end = at + 1;
  while (end < lines.length && /^\s+\S/u.test(lines[end]!)) end += 1;
  const block = lines.slice(at + 1, end);
  const keyOf = (line: string): string => line.trim().split(':')[0]!.replace(/^['"]|['"]$/gu, '');
  const next = block.map((line) => (packages.includes(keyOf(line)) ? allow(keyOf(line)) : line));
  const added = packages.filter((pkg) => !block.some((line) => keyOf(line) === pkg)).map(allow);
  const result = [...lines.slice(0, at + 1), ...next, ...added, ...lines.slice(end)].join('\n');
  return result === lines.join('\n') ? undefined : { kind: 'modify', path, contents: result, before };
}

/** The `.gitignore` of `dir` with `entries` it lacks; `undefined` when it has them all. */
export function gitignoreChange(dir: string, entries: readonly string[], cwd: string, io: ReadIo): FileChange | undefined {
  const file = joinPosix(dir, '.gitignore');
  const path = relativeTo(cwd, file);
  if (!io.exists(file)) return entries.length === 0 ? undefined : { kind: 'create', path, contents: `${entries.join('\n')}\n` };
  const before = io.read(file);
  const has = new Set(before.split(/\r?\n/u).map((line) => line.trim()));
  const missing = entries.filter((entry) => !has.has(entry));
  if (missing.length === 0) return undefined;
  const sep = before.length === 0 || before.endsWith('\n') ? '' : '\n';
  return { kind: 'modify', path, contents: `${before}${sep}${missing.join('\n')}\n`, before };
}

export async function planAddTarget(name: string, opts: AddOptions, io: ReadIo): Promise<Plan> {
  const resolved = resolveTarget(opts, io);
  if (resolved.target === undefined) return { ...EMPTY_PLAN, errors: resolved.errors };
  const target = resolved.target;
  const config = readConfigObject(target, io);
  const previous = isObject(config['deploy']) ? config['deploy'] : {};
  const group = opts.group ?? target.config.deploy?.group ?? target.config.id;
  // What the app wrote for this same target stays; another target's goes with it.
  const deploy = {
    target: name,
    ...(opts.group === undefined ? {} : { group: opts.group }),
    ...(previous['target'] === name && isObject(previous[name]) ? { [name]: previous[name] } : {}),
  };
  const changes: FileChange[] = [configChange(target, { ...config, deploy }, io)];
  const lines = [`  deploy in fudic.json: ${name}, group ${group}`];
  if (name === 'static') return { ...EMPTY_PLAN, changes, report: ['', `${projectName(target)} deploys to static: its dist/ goes to any file server`, ...lines] };

  const found = await connectorOf(name, target.path);
  if (found.connector === undefined) return found.plan!;
  if (!KNOWN_TARGETS.includes(name)) {
    const pkg = found.package!.version === '' ? found.package!.name : `${found.package!.name} ${found.package!.version}`;
    lines.push(`  ${pkg} is not part of fudic: it runs on this machine with your session of its platform.`);
  }
  // A workspace is a `pnpm-workspace.yaml` that lists packages; an app alone may have one that only
  // keeps pnpm's settings, and that is where `allowBuilds` goes then.
  const workspace = workspaceOf(target.path, io);
  const root = workspaceRoot(target.path, io);
  const scaffold = found.connector.scaffold({ root: target.path, id: target.config.id, group, ...(workspace === null ? {} : { workspace }) });
  for (const file of scaffold.files) {
    if (io.exists(file.path)) continue;
    changes.push({ kind: 'create', path: relativeTo(opts.cwd, file.path), contents: file.content });
    lines.push(`  ${relativeTo(opts.cwd, file.path)}: ${file.about ?? 'yours'}`);
  }
  // A package of fudic at the version the project already uses for fudic (`workspace:*` inside a
  // workspace of the repository), as every other `fudic add`.
  const fudic = fudicVersionOf(target, io);
  const wanted = Object.fromEntries(
    Object.entries(scaffold.devDependencies).map(([pkg, version]) => [pkg, pkg.startsWith('@fudic/') ? fudic : version]),
  );
  const packages = devDependenciesChange(target, wanted, io);
  if (packages !== undefined) {
    changes.push(packages);
    lines.push(`  ${Object.entries(wanted).map(([pkg, version]) => `${pkg} ${version}`).join(', ')} in devDependencies`);
  }
  const types = includeChange(target, scaffold.types, io);
  if (types !== undefined) changes.push(types);
  const builds = allowBuildsChange(root ?? target.path, scaffold.allowBuilds, opts.cwd, io);
  if (builds !== undefined) {
    changes.push(builds);
    lines.push(`  ${scaffold.allowBuilds.join(', ')} allowed to build in ${builds.path}`);
  }
  const ignored = gitignoreChange(toPosix(scaffold.ignored.dir), scaffold.ignored.entries, opts.cwd, io);
  if (ignored !== undefined) {
    changes.push(ignored);
    lines.push(`  ${scaffold.ignored.entries.join(', ')} ignored by git in ${ignored.path}`);
  }
  return {
    ...EMPTY_PLAN,
    changes,
    commands: packages === undefined ? [] : [installFor(target, opts.cwd, io)],
    report: ['', `${projectName(target)} deploys to ${name}: fudic build prepares it, fudic deploy publishes it`, ...lines],
  };
}
