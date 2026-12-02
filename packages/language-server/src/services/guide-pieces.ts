/**
 * The style guide a package receives, as the editor reads it (SDD-89 §4.1, §4.4).
 *
 * The question of which file wins is `@fudic/resolve`'s, the same one the build and the CLI
 * ask. What is here is the editor's side of it: reading the guide through the winning files, so
 * completion and «go to definition» land on an extracted piece, and saying on `fudic.json` what
 * the build says about the pieces (`FUD1590`, `FUD1592`).
 */

import { posix } from 'node:path';
import { readGuide, type Guide } from '@fudic/compiler';
import { CONFIG_FILE, type ProjectConfig } from '@fudic/config';
import { FUD1590, type FileDiagnostic } from '@fudic/diagnostics';
import { chainGuide, type ChainGuide, type FudicPackage, type GuideFs, type PackageFs } from '@fudic/resolve';
import type { FileSystemScanner } from '../types.js';

/**
 * The editor's filesystem as the pieces need it. A folder is listed through `readDirectory`;
 * a scanner without one (an index driven from a map) sees no folder of pieces at all.
 */
export function guideFsOf(fs: PackageFs & Pick<FileSystemScanner, 'readDirectory'>): GuideFs {
  return {
    readFile: (path) => fs.readFile(path),
    realPath: (path) => fs.realPath(path),
    cssFiles: (dir) => (fs.readDirectory?.(dir) ?? []).filter((name) => name.endsWith('.css')).sort(),
  };
}

/** The guide of a chain when some package of it extracts files; `undefined` when untouched. */
export function replacedGuideOf(chain: readonly FudicPackage[], fs: GuideFs): ChainGuide | undefined {
  const guide = chainGuide(chain, fs, CONFIG_FILE);
  return guide === undefined || guide.extracted.size === 0 ? undefined : guide;
}

/**
 * The guide `config` declares at `root`, read: with `replaced`, through the files that win, so
 * each piece's `path` is the file the build adopts. Every path absolute.
 */
export function readPackageGuideAt(
  root: string,
  config: ProjectConfig,
  fs: GuideFs,
  replaced?: ChainGuide,
): Guide {
  const redirect = replaced?.redirect ?? ((path: string): string => path);
  const local = (path: string): string => {
    const rel = posix.relative(root, path);
    return rel.startsWith('..') ? rel : `./${rel}`;
  };
  const read = readGuide(
    local(redirect(`${root}/${config.guide!.sheet!}`)),
    (spec) => fs.readFile(posix.join(root, spec)),
    new Set(config.globalStyles.map((style) => local(redirect(`${root}/${posix.normalize(style.path)}`)))),
    (spec) => local(redirect(posix.join(root, spec))),
  ).value;
  return {
    sheet: { ...read.sheet, files: read.sheet.files.map((f) => posix.join(root, f)) },
    pieces: read.pieces.map((p) => ({ ...p, path: posix.join(root, p.path) })),
  };
}

/**
 * What the build says about the pieces of the chain `chain` ends in, on its `fudic.json`:
 * `FUD1592` for sibling packages extracting the same file, `FUD1590` for an extracted file
 * nothing reads. Paths named as the build names them, from the project's root.
 */
export function piecesDiagnostics(chain: readonly FudicPackage[], fs: GuideFs): readonly FileDiagnostic[] {
  const replaced = replacedGuideOf(chain, fs);
  if (replaced === undefined) return [];
  const root = chain.at(-1)!.root;
  const read = readPackageGuideAt(replaced.base.root, replaced.base.config, fs, replaced);
  const reads = new Set(read.sheet.files.map((f) => posix.normalize(f)));
  const stray = replaced.extras
    .filter((extra) => !reads.has(extra.path))
    .map((extra) => {
      const inside = extra.path.slice(extra.from.root.length + 1);
      return FUD1590({
        file: extra.from.root === root ? inside : `${extra.from.name === '' ? extra.from.root : extra.from.name}/${inside}`,
        folder: extra.from.config.guide!.pieces!,
      });
    });
  return [...replaced.diagnostics, ...stray];
}
