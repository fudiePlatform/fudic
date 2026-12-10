/**
 * What `g middleware` and `g rule` share (CLI-12): a declaration in a `.fudapi` of `src/`, its
 * implementations in the server or browser folder of the project, and the modules it is written
 * against. A piece of an app only: a library keeps its `.fudapi` in its `fudapi/` folder and
 * publishes its implementations compiled (`FUD1241`, as `g api`).
 */

import { API_EXTENSION } from '@fudic/api';
import { SRC_DIR } from '@fudic/conventions';
import { FUD0457, FUD1241 } from '@fudic/diagnostics';
import { joinPosix } from '../paths.js';
import { targetChange } from '../project.js';
import { addedLine, dependOnModules, fudicVersionOf, installFor, projectName } from '../workspace/modules.js';
import { resolveTarget, type Target } from '../workspace/target.js';
import type { ReadIo } from '../io.js';
import { EMPTY_PLAN, type CliError, type FileChange, type Plan, type TargetedOptions } from '../types.js';

/** A name that is a file name and, once camel-cased, an identifier. */
const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

/** `alias-taken` → `aliasTaken`: the name the `.fudapi` exports it under. */
export const camel = (name: string): string => name.replace(/-([a-z0-9])/gu, (_, c: string) => c.toUpperCase());

/** One file of the piece: where it goes in the project, what it holds, and what the report says of it. */
export interface DeclaredFile {
  readonly path: string;
  readonly contents: string;
  readonly what: string;
}

/** What a generator gives for its piece, once the project is known. */
export interface DeclaredSpec {
  /** `middleware`, `rule`. */
  readonly kind: string;
  readonly files: readonly DeclaredFile[];
  readonly pkgs: readonly string[];
  /** The last lines of the report: how the piece is used. */
  readonly use: readonly string[];
}

/** The `<id>` the implementations import it by, `fudic:<id>`: its path inside `src/`, without the extension. */
export function declaredId(folder: string, name: string): string {
  return `${folder}/${name}`;
}

/** The `.fudapi` of `<folder>/<name>` inside the project's `src/`. */
export function declaredFile(folder: string, name: string): string {
  return joinPosix(SRC_DIR, folder, `${name}${API_EXTENSION}`);
}

export function planDeclared(
  kind: 'middleware' | 'rule',
  name: string,
  folder: string,
  opts: TargetedOptions,
  io: ReadIo,
  spec: (target: Target) => DeclaredSpec,
): Promise<Plan> {
  if (!NAME.test(name)) return Promise.resolve({ ...EMPTY_PLAN, errors: [FUD0457({ kind, name })] });
  const resolved = resolveTarget(opts, io);
  if (resolved.target === undefined) return Promise.resolve({ ...EMPTY_PLAN, errors: resolved.errors });
  const target = resolved.target;
  if (target.config.kind === 'lib') {
    return Promise.resolve({ ...EMPTY_PLAN, errors: [FUD1241({ file: joinPosix(target.dir, declaredFile(folder, name)) })] });
  }

  const piece = spec(target);
  const changes: FileChange[] = [];
  const errors: CliError[] = [];
  for (const file of piece.files) {
    const written = targetChange(opts.cwd, joinPosix(target.dir, file.path), file.contents, opts.force, io);
    if (written.error !== undefined) errors.push(written.error);
    if (written.change !== undefined) changes.push(written.change);
  }
  const { change: dependency, added } = dependOnModules(target, piece.pkgs, io);
  if (dependency !== undefined) changes.push(dependency);

  const width = Math.max(...piece.files.map((file) => file.path.length)) + 4;
  return Promise.resolve({
    ...EMPTY_PLAN,
    changes,
    errors,
    commands: dependency === undefined ? [] : [installFor(target, opts.cwd, io)],
    report: [
      '',
      `Created ${piece.kind} ${name} in ${projectName(target)}`,
      ...piece.files.map((file) => `  ${file.path.padEnd(width)}${file.what}`),
      '',
      ...piece.use,
      ...(added.length === 0 ? [] : ['', ...added.map((pkg) => addedLine(pkg, projectName(target), fudicVersionOf(target, io)))]),
    ],
  });
}
