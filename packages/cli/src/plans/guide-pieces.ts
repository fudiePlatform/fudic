/**
 * `fudic guide list` and `fudic guide eject` (SDD-89 §3.7, §4.5): the guide a project receives,
 * file by file, and copying the files it wants to change into its folder of pieces.
 *
 * Which file wins is `@fudic/resolve`'s answer, the one the build and the editor give: what this
 * lists is what the page gets, and what `eject` copies is the file the page gets TODAY — the one
 * of `@fudic/guide`, or the one a library of the chain already extracted.
 */

import { paintsOf } from '@fudic/compiler';
import { CONFIG_FILE } from '@fudic/config';
import { FUD1444, FUD1593, FUD1594 } from '@fudic/diagnostics';
import { chainGuide, dependencyChain, type ChainGuide, type GuideFs } from '@fudic/resolve';
import { joinPosix } from '../paths.js';
import { configChange, readConfigObject } from '../workspace/config-edit.js';
import { findProjects, workspaceOf } from '../workspace/discover.js';
import { resolveTarget, type Target } from '../workspace/target.js';
import { scaffoldChanges, type ScaffoldFile } from './scaffold.js';
import type { ReadIo } from '../io.js';
import { EMPTY_PLAN, type CliError, type GuideEjectOptions, type Plan, type TargetedOptions } from '../types.js';

/** Where a project keeps the pieces it extracts when its `fudic.json` names no folder yet. */
export const PIECES_DIR = 'src/guide';

/** One file of the guide a project receives, as `fudic guide list` shows it. */
export interface GuideEntry {
  /** What `eject` takes: the file's name without `.css`. */
  readonly name: string;
  /** What it paints: the element types of its rules, or their selectors. */
  readonly paints: readonly string[];
  /** The package it comes from, or the extracted file, relative to the project. */
  readonly from: string;
  /** Absolute path of the file that wins, POSIX. */
  readonly path: string;
  /** Whether the project itself extracted it. */
  readonly own: boolean;
}

/** The CLI's `ReadIo` as the port the guide is read through. */
export function guideFs(io: ReadIo): GuideFs {
  return {
    readFile: (path) => (io.exists(path) && !io.isDirectory(path) ? io.read(path) : undefined),
    realPath: (path) => io.realPath(path),
    cssFiles: (dir) =>
      io.isDirectory(dir)
        ? io.list(dir).filter((name) => name.endsWith('.css') && !io.isDirectory(joinPosix(dir, name))).sort()
        : undefined,
  };
}

/**
 * The guide `target` receives, or `undefined` when its chain holds none. With `withoutOwn`, the
 * guide it would receive without its own pieces: what `eject` copies, so `--force` restores the
 * file of the guide (or of a library) instead of copying a project's file onto itself.
 */
function guideOf(target: Target, io: ReadIo, withoutOwn = false): ChainGuide | undefined {
  const fs = guideFs(io);
  const root = io.realPath(target.path);
  const chain = dependencyChain(target.path, fs).map((pkg) => {
    if (!withoutOwn || pkg.root !== root || pkg.config.guide?.pieces === undefined) return pkg;
    const { guide: _own, ...config } = pkg.config;
    return { ...pkg, config };
  });
  return chainGuide(chain, fs, CONFIG_FILE);
}

/** The relative `@import`s of a sheet, in order: the files of the guide, by name. */
function importsOf(css: string): readonly string[] {
  const found = css.matchAll(/@import\s+(?:url\(\s*)?["']\.\/([\w-]+\.css)["']/gu);
  return [...new Set([...found].map((m) => m[1]!))];
}

/** Every file of the guide `target` receives, in the order of its `guide.css`, then `guide.css`. */
export function guideEntries(target: Target, guide: ChainGuide, io: ReadIo): readonly GuideEntry[] {
  const root = io.realPath(target.path);
  const sheetName = guide.sheet.slice(guide.sheet.lastIndexOf('/') + 1);
  const files = [...importsOf(io.read(guide.sheet)), sheetName];
  return files.flatMap((file): GuideEntry[] => {
    const found = guide.fileFor(file);
    if (found === undefined) return [];
    const own = found.extracted && found.from.root === root;
    const css = io.read(found.path);
    return [
      {
        name: file.slice(0, -'.css'.length),
        paints: file === sheetName ? [`${importsOf(css).length} pieces`] : paintsOf(css),
        from: own ? found.path.slice(root.length + 1) : found.from.name === '' ? found.from.root : found.from.name,
        path: found.path,
        own,
      },
    ];
  });
}

/**
 * `fudic guide list`: the entries of the project `opts` names, or why there are none. With
 * `forEject`, of the project `eject` would write into: in a workspace, the brand library.
 */
export function listGuide(
  opts: TargetedOptions,
  io: ReadIo,
  forEject = false,
): { readonly entries: readonly GuideEntry[]; readonly errors: readonly CliError[] } {
  const resolved = forEject ? ejectTarget({ ...opts, all: false }, io) : resolveTarget(opts, io);
  if (resolved.target === undefined) return { entries: [], errors: resolved.errors };
  const guide = guideOf(resolved.target, io);
  return { entries: guide === undefined ? [] : guideEntries(resolved.target, guide, io), errors: [] };
}

/** `fudic guide list` as text: a header and one aligned line per file. */
export function formatGuideList(entries: readonly GuideEntry[]): string {
  const rows = [['piece', 'paints', 'from'], ...entries.map((e) => [e.name, e.paints.join(', '), e.from])];
  const width = (i: number): number => Math.max(...rows.map((r) => r[i]!.length)) + 2;
  return `${rows.map((r) => `${r[0]!.padEnd(width(0))}${r[1]!.padEnd(width(1))}${r[2]}`.trimEnd()).join('\n')}\n`;
}

/**
 * The project `eject` writes into: `--project`; in a workspace, the library that declares
 * `guide.pieces` (`FUD1594` when there is none); in an app, the one around `cwd`.
 */
function ejectTarget(opts: GuideEjectOptions, io: ReadIo): { readonly target?: Target; readonly errors: readonly CliError[] } {
  if (opts.project !== undefined) return resolveTarget(opts, io);
  // An app whose `pnpm-workspace.yaml` only keeps its settings extracts into itself (CLI-44).
  const root = workspaceOf(opts.cwd, io);
  if (root === null) return resolveTarget(opts, io);
  const brand = findProjects(root, io).find((p) => p.config.kind === 'lib' && p.config.guide?.pieces !== undefined);
  if (brand === undefined) return { errors: [FUD1594()] };
  return resolveTarget({ ...opts, project: brand.name }, io);
}

/** The relative files a sheet names in its `url()`s: what has to travel with it (`icons/arrow.svg`). */
function urlsOf(css: string): readonly string[] {
  const found = [...css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gu)].map((m) => m[2]!.trim());
  return [
    ...new Set(
      found
        .filter((url) => !/^[a-z][a-z0-9+.-]*:/iu.test(url) && !url.startsWith('/') && !url.startsWith('#'))
        .map((url) => url.replace(/[?#].*$/u, '').replace(/^\.\//u, '')),
    ),
  ];
}

/**
 * `fudic guide eject <name…>` / `--all`: the files that win today for the target project, and
 * what their `url()`s name, copied into its folder of pieces; its `fudic.json` gains
 * `"guide": { "pieces": "src/guide" }` when it has no `guide`. Nothing is copied when one name is
 * not the guide's (`FUD1593`).
 */
export function planGuideEject(names: readonly string[], opts: GuideEjectOptions, io: ReadIo): Plan {
  const resolved = ejectTarget(opts, io);
  if (resolved.target === undefined) return { ...EMPTY_PLAN, errors: resolved.errors };
  const target = resolved.target;
  const declared = target.config.guide;
  if (declared?.sheet !== undefined) return { ...EMPTY_PLAN, errors: [FUD1444({ sheet: declared.sheet })] };
  const guide = guideOf(target, io, true);
  const entries = guide === undefined ? [] : guideEntries(target, guide, io);
  const known = entries.map((e) => e.name);
  const wanted = opts.all ? known : names;
  const unknown = wanted.find((name) => !known.includes(name));
  if (unknown !== undefined) return { ...EMPTY_PLAN, errors: [FUD1593({ name: unknown, names: known })] };

  const folder = declared?.pieces ?? PIECES_DIR;
  const dest = joinPosix(target.dir, folder);
  const files: ScaffoldFile[] = [];
  for (const name of wanted) {
    const entry = entries.find((e) => e.name === name)!;
    // Through the port, like every read of a plan: the guide's files are text — sheets and SVG icons.
    const css = io.read(entry.path);
    files.push([joinPosix(dest, `${name}.css`), css]);
    const from = entry.path.slice(0, entry.path.lastIndexOf('/'));
    for (const url of urlsOf(css)) {
      if (io.exists(joinPosix(from, url))) files.push([joinPosix(dest, url), io.read(joinPosix(from, url))]);
    }
  }
  const built = scaffoldChanges(opts, files, io);
  const config = declared === undefined
    ? [configChange(target, { ...readConfigObject(target, io), guide: { pieces: PIECES_DIR } }, io)]
    : [];
  return {
    ...EMPTY_PLAN,
    changes: [...built.changes, ...config],
    errors: built.errors,
    report: [
      '',
      `Extracted ${wanted.join(', ')} into ${dest}`,
      '',
      '  each file replaces the guide\'s of the same name, in the page and in every component',
      '  the pieces you did not extract keep coming from the guide',
      ...(config.length === 0 ? [] : [`  ${joinPosix(target.dir, CONFIG_FILE)}: "guide": { "pieces": "${PIECES_DIR}" }`]),
    ],
  };
}
