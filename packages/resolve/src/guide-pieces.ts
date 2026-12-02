/**
 * Which file of the style guide a package receives (SDD-89 §4.1).
 *
 * A chain has at most one BASE guide: the package that declares `guide.sheet` (today,
 * `@fudic/guide`). Any package of the chain may declare `guide.pieces`, a folder of files that
 * replace those of the base guide by name — `input.css`, `tokens.css`, even `guide.css` itself.
 * Walking the chain in its order (dependencies first) and letting a later package win is
 * «the one that depends on the other wins»: the app over the library, the library over the
 * guide. Two packages neither of which depends on the other have no winner, and that is
 * `FUD1592` — the later one is used anyway, so the page still builds the same every time.
 *
 * One implementation, asked by the build, the CLI and the language server (SDD-89 §4.6): the
 * day one of them answered differently, `fudic guide list` would describe a page the build
 * does not make. Reading CSS is not done here — this package has no CSS parser — so the hosts
 * read the files through `redirect` and judge what they read.
 */

import { CONFIG_FILE } from '@fudic/config';
import { FUD0740, FUD1592, type FileDiagnostic } from '@fudic/diagnostics';
import { dependencyChain, type FudicPackage, type PackageFs } from './libraries.js';

/** What reading pieces needs of the world, on top of walking the chain. */
export interface GuideFs extends PackageFs {
  /**
   * The names of the `.css` files directly inside `dir` (`input.css`), sorted; `undefined` when
   * `dir` is not a folder. Files in subfolders are not pieces: they are what pieces name.
   */
  cssFiles(dir: string): readonly string[] | undefined;
}

/** The folder of pieces one package declares, read. */
export interface PackagePieces {
  readonly package: FudicPackage;
  /** Absolute path of the folder, POSIX. */
  readonly dir: string;
  /** The `.css` files in it, by name. */
  readonly files: readonly string[];
}

/** A file of the guide as a package receives it. */
export interface GuideFile {
  /** Absolute path of the file that wins, POSIX. */
  readonly path: string;
  /** The package it comes from: the base guide's, or the one that extracted it. */
  readonly from: FudicPackage;
  /** Whether it is an extracted file rather than the base guide's own. */
  readonly extracted: boolean;
}

/** The guide of a chain: its base and what replaces it. */
export interface ChainGuide {
  /** The package with `guide.sheet`, root of the chain first when there are several. */
  readonly base: FudicPackage;
  /** Absolute path of the folder of the base guide's sheet, POSIX. */
  readonly baseDir: string;
  /** The extracted files that win, by name (`input.css`). */
  readonly extracted: ReadonlyMap<string, GuideFile>;
  /**
   * Extracted files whose name is no file of the base guide (`tag.css`): new pieces when an
   * extracted `guide.css` imports them, `FUD1590` when nothing does. The host, which reads the
   * CSS, decides which.
   */
  readonly extras: readonly GuideFile[];
  /** The guide's sheet as this chain receives it: the base one, or an extracted `guide.css`. */
  readonly sheet: string;
  /**
   * Where a file of the guide is really read from: a `.css` directly in the base guide's folder
   * or in a folder of pieces of the chain goes to the file that wins under its name, and to the
   * base guide's own when nobody extracted it. Any other path is itself.
   */
  redirect(path: string): string;
  /** The file that wins under `name`, or `undefined` when the base guide has no such file. */
  fileFor(name: string): GuideFile | undefined;
  /** `FUD1592` for two sibling packages extracting the same file. */
  readonly diagnostics: readonly FileDiagnostic[];
}

/**
 * The folder of pieces `pkg` declares, or `FUD0740` when it is not there; `undefined` when it
 * declares none. Asked once per package, so a missing folder is said once.
 */
export function readPackagePieces(
  pkg: FudicPackage,
  io: GuideFs,
): PackagePieces | FileDiagnostic | undefined {
  const declared = pkg.config.guide?.pieces;
  if (declared === undefined) return undefined;
  const dir = `${pkg.root}/${declared}`;
  const files = io.cssFiles(dir);
  if (files === undefined) {
    return FUD0740({ file: CONFIG_FILE, name: 'guide.pieces', entry: declared, problem: 'missing' });
  }
  return { package: pkg, dir, files };
}

/** Whether `a` depends on `b`, directly or through other fudic packages. */
export function dependsOn(a: FudicPackage, b: FudicPackage, io: PackageFs): boolean {
  return a.root !== b.root && dependencyChain(a.root, io).some((p) => p.root === b.root);
}

/**
 * The guide a chain receives, or `undefined` when no package of it declares `guide.sheet`.
 * `chain` is `dependencyChain`'s answer; `file` names the `fudic.json` a `FUD1592` goes on.
 */
export function chainGuide(chain: readonly FudicPackage[], io: GuideFs, file: string): ChainGuide | undefined {
  const base = chain.find((p) => p.config.guide?.sheet !== undefined);
  if (base === undefined) return undefined;
  const sheetPath = `${base.root}/${base.config.guide!.sheet!}`;
  const baseDir = dirOf(sheetPath);
  const baseFiles = new Set(io.cssFiles(baseDir) ?? []);
  const folders = chain.flatMap((p) => {
    const read = readPackagePieces(p, io);
    return read === undefined || !('dir' in read) ? [] : [read];
  });

  const extracted = new Map<string, GuideFile>();
  const diagnostics: FileDiagnostic[] = [];
  for (const folder of folders) {
    for (const name of folder.files) {
      const previous = extracted.get(name);
      if (previous !== undefined && !dependsOn(folder.package, previous.from, io)) {
        diagnostics.push(FUD1592({ file, name, first: nameOf(previous.from), second: nameOf(folder.package) }));
      }
      extracted.set(name, { path: `${folder.dir}/${name}`, from: folder.package, extracted: true });
    }
  }

  const sheetName = baseName(sheetPath);
  const dirs = new Set([baseDir, ...folders.map((f) => f.dir)]);
  const fileFor = (name: string): GuideFile | undefined =>
    extracted.get(name) ??
    (baseFiles.has(name) ? { path: `${baseDir}/${name}`, from: base, extracted: false } : undefined);
  return {
    base,
    baseDir,
    extracted,
    extras: [...extracted].filter(([name]) => !baseFiles.has(name)).map(([, f]) => f),
    sheet: extracted.get(sheetName)?.path ?? sheetPath,
    redirect: (path) => {
      const posix = path.replace(/\\/gu, '/');
      if (!posix.endsWith('.css') || !dirs.has(dirOf(posix))) return posix;
      const name = baseName(posix);
      return extracted.get(name)?.path ?? `${baseDir}/${name}`;
    },
    fileFor,
    diagnostics,
  };
}

/** How a diagnostic names a package: by name, by folder when it has none. */
function nameOf(pkg: FudicPackage): string {
  return pkg.name === '' ? pkg.root : pkg.name;
}

function dirOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/'));
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}
