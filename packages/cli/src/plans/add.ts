/**
 * `fudic add <module>` (BUG-50 §4.6): something a project did not have when it was created.
 *
 * An optional module of fudic — `di`, `forms`, `http`, `i18n` — at the version this CLI pins,
 * or a library of the workspace as `workspace:*`; then the install. `add http` also writes the
 * chain every server function goes through, and `add i18n --locales` the app's languages.
 * Adding what is already there changes nothing, and says so.
 */

import { HTTP_FILE } from '@fudic/conventions';
import { FUD0455 } from '@fudic/diagnostics';
import { joinPosix } from '../paths.js';
import { parseFud } from '../parse.js';
import { targetChange } from '../project.js';
import { renderTemplate } from '../templates.js';
import { FUDIC_VERSION } from '../project.js';
import { configChange, readConfigObject } from '../workspace/config-edit.js';
import { findProjects, workspaceRoot, type Project } from '../workspace/discover.js';
import { librarySpecifier } from '../workspace/link.js';
import { MODULES, dependOn, dependOnModule, installFor, projectName, withoutDependency } from '../workspace/modules.js';
import { GUIDE_PACKAGE } from './guide-files.js';
import { resolveTarget, type Target } from '../workspace/target.js';
import { nodeReadIo, walkFiles, walkFud, type ReadIo } from '../io.js';
import { EMPTY_PLAN, type AddOptions, type FileChange, type Plan } from '../types.js';

export function planAdd(module: string, opts: AddOptions, io: ReadIo = nodeReadIo()): Promise<Plan> {
  const resolved = resolveTarget(opts, io);
  if (resolved.target === undefined) return Promise.resolve({ ...EMPTY_PLAN, errors: resolved.errors });
  const target = resolved.target;
  const pkg = MODULES[module];
  return Promise.resolve(pkg === undefined ? addLibrary(module, target, opts, io) : addModule(module, pkg, target, opts, io));
}

function addModule(module: string, pkg: string, target: Target, opts: AddOptions, io: ReadIo): Plan {
  const name = projectName(target);
  const changes: FileChange[] = [];
  const lines: string[] = [];

  const dependency = dependOnModule(target, pkg, io);
  if (dependency !== undefined) changes.push(dependency);

  // A `src/http.fudapi` that is already there — written by an earlier `add http`, or by hand — is
  // the user's chain: kept, not a collision. `--force` writes it again.
  if (module === 'http' && (opts.force || !io.exists(joinPosix(target.path, HTTP_FILE)))) {
    // Absent, or `--force`: `targetChange` has a change for either.
    changes.push(targetChange(opts.cwd, joinPosix(target.dir, HTTP_FILE), renderTemplate('http.fudapi.tmpl', {}), true, io).change as FileChange);
    lines.push(`  ${HTTP_FILE}: the chain every server function goes through`);
  }
  if (module === 'i18n' && opts.locales.length > 0) {
    const config = readConfigObject(target, io);
    changes.push(configChange(target, { ...config, locales: opts.locales }, io));
    lines.push(`  locales ${opts.locales.join(', ')} in fudic.json: fudic translate writes their catalogs`);
    // From one language to two: every page gains its prefix, and a test that visits it without
    // one would only be told it redirects (finding 88).
    const before = Array.isArray(config['locales']) ? config['locales'].length : 0;
    if (before < 2 && opts.locales.length >= 2) {
      const moved = prefixedVisits(target, opts.locales, opts.cwd, io);
      changes.push(...moved.changes);
      lines.push(...moved.lines);
    }
  }

  if (changes.length === 0) return { ...EMPTY_PLAN, report: ['', `${name} already has ${pkg}`] };
  return {
    ...EMPTY_PLAN,
    changes,
    commands: dependency === undefined ? [] : [installFor(target, opts.cwd, io)],
    report: [
      '',
      dependency === undefined ? `Updated ${name}` : `Added ${pkg} ${FUDIC_VERSION} to ${name}`,
      ...(dependency === undefined ? [] : ['  Installed dependencies (pnpm)']),
      ...lines,
    ],
  };
}

/** `visit('/about')` with its path written as a literal: what a generated test asks for. */
const VISIT = /\bvisit\((['"`])(\/[^'"`]*)\1/gu;

/**
 * The tests of `target` with every literal `visit` of a path without a locale prefix sent to the
 * same page in the first locale — where the dev server redirects it, with no `Accept-Language` —
 * and a line for each file that changed.
 */
function prefixedVisits(
  target: Target,
  locales: readonly string[],
  cwd: string,
  io: ReadIo,
): { readonly changes: readonly FileChange[]; readonly lines: readonly string[] } {
  const first = locales[0]!;
  // Its first segment is a locale: `/en`, `/en/`, `/en/about`, `/en?x`.
  const prefixed = (path: string): boolean => locales.includes(path.slice(1).split(/[/?#]/u)[0]!);
  const changes: FileChange[] = [];
  const lines: string[] = [];
  for (const file of walkFiles(target.path, io, '.test.ts')) {
    const text = io.read(joinPosix(target.path, file));
    const next = text.replace(VISIT, (call: string, quote: string, path: string) =>
      prefixed(path) ? call : `visit(${quote}/${first}${path}${quote}`,
    );
    if (next === text) continue;
    changes.push(targetChange(cwd, joinPosix(target.dir, file), next, true, io).change as FileChange);
    lines.push(`  ${file}: its visits go to /${first}/, the first locale`);
  }
  return { changes, lines };
}

function addLibrary(module: string, target: Target, opts: AddOptions, io: ReadIo): Plan {
  const root = workspaceRoot(target.path, io);
  const projects = root === null ? [] : findProjects(root, io);
  const libraries = projects.filter((project) => project.config.kind === 'lib' && project.path !== target.path);
  const library = libraries.find((project) => project.name === module);
  if (library === undefined) {
    return { ...EMPTY_PLAN, errors: [FUD0455({ module, libraries: libraries.map((project) => project.name) })] };
  }

  const name = projectName(target);
  const dependency = dependOn(target, packageNameOf(library, io), 'workspace:*', io);
  if (dependency === undefined) return { ...EMPTY_PLAN, report: ['', `${name} already uses ${module}`] };
  // A style guide of its own replaces `@fudic/guide`: a project has one guide, and two would claim
  // the same pieces. Taken out of the text `dependOn` already edited.
  const dropped = library.config.guide === undefined ? undefined : withoutDependency(dependency.contents, GUIDE_PACKAGE);

  const example = firstComponent(library, opts.cwd, io);
  return {
    ...EMPTY_PLAN,
    changes: [dropped === undefined ? dependency : { ...dependency, contents: dropped }],
    commands: [installFor(target, opts.cwd, io)],
    report: [
      '',
      `${name} now uses ${module}`,
      ...(dropped === undefined ? [] : [`  and no longer ${GUIDE_PACKAGE}: a project has one guide`]),
      '  Installed dependencies (pnpm)',
      ...(example === undefined ? [] : [`  <link rel="component" href="${example}">`]),
    ],
  };
}

/** The `name` of a library's `package.json`; its folder name when it has none. */
export function packageNameOf(library: Project, io: ReadIo): string {
  const file = joinPosix(library.path, 'package.json');
  const declared = io.exists(file) ? (JSON.parse(io.read(file)) as { name?: unknown }).name : undefined;
  return typeof declared === 'string' && declared !== '' ? declared : library.name;
}

/** How an app links the first component of `library`, to show it: none when it has none. */
function firstComponent(library: Project, cwd: string, io: ReadIo): string | undefined {
  const file = walkFud(library.path, io).find((path) => parseFud(io.read(joinPosix(library.path, path))).doc.type === 'component-document');
  return file === undefined ? undefined : librarySpecifier(joinPosix(library.path, file), cwd, io);
}
