/**
 * The project's style guide, from the build's point of view (SDD-42 §3.2).
 *
 * The plugin is the one that owns a filesystem, so it is the plugin that turns the
 * `styles` of `fudic.json` into sheets the emit can hoist. The compiler receives them
 * already read, through `EmitOptions.projectStyles`, and never opens a `.css` — which is
 * the same seam a component's linked assets travel over.
 *
 * Both diagnostics are errors, and the reason is that neither has a correct degraded
 * behaviour. A sheet that is not there and a sheet that cannot be told from another are
 * both a document rendered with styles the author did not write — silently, because a
 * missing stylesheet looks exactly like a stylesheet that did nothing.
 */

import {
  cssBaselineUses,
  judgeUses,
  lintProjectStyle,
  projectSheetDiagnostics,
  sheetIconDiagnostics,
  type Diagnostic,
  type GuidePiece,
  type GuideSheet,
} from '@fudic/compiler';
import { dirname, posix } from 'node:path';
import { entryGuide, readPackageGuide, specFrom, type PackageGuide } from './guide.js';
import type { HostStyle } from './transform.js';
import { FUD0741, FUD1590, type FileDiagnostic } from '@fudic/diagnostics';
import {
  baselineContextOf,
  CONFIG_FILE,
  readProjectConfig,
  readProjectStyles,
  type ConfigIo,
  type ProjectConfig,
  type ProjectStyleFile,
} from '@fudic/config';
import {
  chainGuide,
  chainIcons,
  dependencyChain,
  owningPackage,
  readPackagePieces,
  type ChainGuide,
  type FudicPackage,
  type GuideFs,
  type GuideIcon,
  type IconFs,
} from '@fudic/resolve';

export interface StylesResult {
  /** `globalStyles`, in adoption order: every component of the project adopts them. */
  readonly global: readonly HostStyle[];
  /** `styles`: the ones a component names in its root template to adopt. */
  readonly optional: readonly HostStyle[];
  /** Fatal: the document would render with styles nobody declared (§4.1). */
  readonly errors: readonly FileDiagnostic[];
  /** `FUD0743`: a rule of the sheet that matches nothing where the sheet goes (§4.5). */
  readonly warnings: readonly FileDiagnostic[];
  /** The style guide the package carries, when it declares one that is there. */
  readonly guide?: PackageGuide;
}

/** A project that declares no sheet at all. */
const NO_SHEETS: StylesResult = { global: [], optional: [], errors: [], warnings: [] };

/** Resolve and read every `globalStyles` and `styles` entry of the project. */
export function readStyles(
  root: string,
  config: ProjectConfig | null,
  io: ConfigIo,
): StylesResult {
  if (config === null || (config.globalStyles.length === 0 && config.styles.length === 0)) {
    return NO_SHEETS;
  }
  const { global, optional, diagnostics } = readProjectStyles(root, config, io);
  // The path it was read from travels too: each entry turns it into its own relative `spec`,
  // so the sheet's `url()` resolve from the sheet's file and not from the page.
  const strip = ({ specifier, css, path }: ProjectStyleFile): HostStyle => ({ specifier, css, file: path });
  return {
    global: global.map(strip),
    optional: optional.map(strip),
    // `FUD0854`: an adopted sheet takes no `@import` (SDD-49 §4.1). Once per sheet, here
    // where it is read, for the same reason as `FUD0743` below.
    errors: [...diagnostics, ...[...global, ...optional].flatMap(importErrors)],
    // `FUD1524`: what a sheet uses above the project's Baseline (SDD-83 §3.6). The CSS of fudic
    // does not go through Vite, so what the author wrote is what reaches the browser.
    warnings: [...global, ...optional].flatMap((file) => [...lintOne(file), ...baselineOne(file, config)]),
  };
}

/** What a component of one package can adopt: the chain's global sheets, and what it may choose. */
export interface PackageSheets {
  /** Every component adopts these, root of the chain first. */
  readonly global: readonly HostStyle[];
  /** Name → sheet: what its root template may name, from any package of the chain. */
  readonly optional: ReadonlyMap<string, HostStyle>;
  /** The guides of the chain, root first. */
  readonly guides: readonly PackageGuide[];
  /** Their pieces, in the same order: what the editor's advice and the build's is about. */
  readonly pieces: readonly GuidePiece[];
  /** The icons of the chain, by name. */
  readonly icons: ReadonlyMap<string, GuideIcon>;
}

/**
 * The style guides of a build, package by package (SDD-43 §4.6).
 *
 * SDD-42 had one project and therefore one list. With libraries a document composes
 * components from several packages, and each of them adopts the guides of the chain of the
 * package that DEFINES it — the consumer's own sheet does not reach a library's component,
 * which is what stops an app restyling a library it consumes by accident.
 *
 * Everything is cached by package root: a build transforms hundreds of files and the chain of
 * a package is a fact of `package.json` files that does not change while it runs.
 */
/**
 * `io` with each answer kept: the chains are read once per instance — the plugin makes a new one
 * whenever a sheet, a guide or `fudic.json` changes — and every page of an app asks the same
 * files of the same packages.
 */
function remembering(io: GuideFs & IconFs): GuideFs & IconFs {
  const files = new Map<string, string | undefined>();
  const reals = new Map<string, string>();
  const folders = new Map<string, readonly string[] | undefined>();
  const drawings = new Map<string, readonly string[]>();
  const kept = <T>(memory: Map<string, T>, key: string, ask: (key: string) => T): T => {
    if (!memory.has(key)) memory.set(key, ask(key));
    return memory.get(key) as T;
  };
  return {
    readFile: (path) => kept(files, path, (p) => io.readFile(p)),
    realPath: (path) => kept(reals, path, (p) => io.realPath(p)),
    cssFiles: (dir) => kept(folders, dir, (d) => io.cssFiles(d)),
    svgFiles: (dir) => kept(drawings, dir, (d) => io.svgFiles(d)),
  };
}

export class ProjectStyleChains {
  readonly #root: string;
  readonly #io: GuideFs & IconFs;
  readonly #config: ConfigIo;
  /** Package root → the sheets it declares itself. */
  readonly #own = new Map<string, StylesResult>();
  /** Package root → its whole chain, dependencies first. */
  readonly #chain = new Map<string, PackageSheets>();
  /** File → the chain of the package that owns it. */
  readonly #ofFile = new Map<string, PackageSheets>();
  readonly #diagnostics: FileDiagnostic[] = [];

  constructor(root: string, io: GuideFs & IconFs) {
    // Under its real name, because that is the spelling `owningPackage` answers with: a
    // build whose root is reached through a symlink would otherwise read its own sheets
    // twice, under two keys, and report what it found about them twice too.
    this.#root = toPosix(io.realPath(toPosix(root)));
    this.#io = remembering(io);
    // Through the same memory: `exists` and `read` of one file are one read.
    const remembered = this.#io;
    this.#config = {
      exists: (path) => remembered.readFile(path) !== undefined,
      // `readProjectStyles` asks `exists` first and reads in the same tick, so the two
      // cannot disagree; the assertion is for the type, and a fallback here would be a
      // branch nothing can take.
      read: (path) => remembered.readFile(path) as string,
    };
  }

  /**
   * The sheets `packageRoot` declares itself, with what reading them had to say.
   *
   * The build root's result is the plugin's to report — it is the project the author is
   * building, and its `FUD0743` is advice about their own file. Another package's problems
   * are collected here instead: they are reported once, naming the package, because the
   * author of an app does not fix a library's stylesheet by editing their own.
   */
  own(packageRoot: string): StylesResult {
    const key = toPosix(this.#io.realPath(toPosix(packageRoot)));
    const cached = this.#own.get(key);
    if (cached !== undefined) return cached;
    const config = readProjectConfig(key, this.#config).config;
    const sheets = readStyles(key, config, this.#config);
    const globals = sheets.global.map((s) => s.file);
    const read = readPackageGuide(key, config, globals, this.#io);
    // A folder of pieces that is not there: said once, by the package that declares it (SDD-89).
    const pieces = config === null ? undefined : readPackagePieces({ name: '', root: key, config }, this.#io);
    const missing = pieces !== undefined && !('dir' in pieces) ? [pieces] : [];
    // A piece is adopted like any sheet of `styles`, and is checked like one: no `@import`,
    // and no rule that only the document can match.
    const result: StylesResult = {
      ...sheets,
      errors: [...sheets.errors, ...read.errors, ...missing, ...read.files.flatMap(importErrors)],
      warnings: [...sheets.warnings, ...read.warnings, ...read.files.flatMap(lintOne)],
      ...(read.guide === undefined ? {} : { guide: read.guide }),
    };
    this.#own.set(key, result);
    if (key !== this.#root) this.#diagnostics.push(...result.errors);
    return result;
  }

  /**
   * The sheets a component defined in `file` adopts, in cascade order: the root of its
   * package's dependency chain first, its own package last.
   */
  chainFor(file: string): readonly HostStyle[] {
    return this.#sheetsFor(file).global;
  }

  /** The sheets a component defined in `file` may choose by name, from its whole chain. */
  choosableFor(file: string): ReadonlyMap<string, HostStyle> {
    return this.#sheetsFor(file).optional;
  }

  /** The pieces of the guides of the chain of `file`: what its components may adopt from them. */
  piecesFor(file: string): readonly GuidePiece[] {
    return this.#sheetsFor(file).pieces;
  }

  /** The icons a file may use: the ones of the chain of the package that owns it, by name. */
  iconsFor(file: string): ReadonlyMap<string, GuideIcon> {
    return this.#sheetsFor(file).icons;
  }

  /** Entry file → its guides, flattened from its folder. */
  readonly #entryGuides = new Map<string, readonly GuideSheet[]>();

  /**
   * The guides the page `file` links, root of its chain first, as `file` sees them. Kept by
   * folder: a guide is read relative to the folder of the page, and every page of one folder
   * sees it the same (finding 172: read again for each page, it was a third of a dev render).
   */
  guidesFor(file: string): readonly GuideSheet[] {
    const path = toPosix(file);
    const key = dirname(path);
    const cached = this.#entryGuides.get(key);
    if (cached !== undefined) return cached;
    const guides = this.#sheetsFor(path).guides.map((g) => entryGuide(g, path, this.#io));
    this.#entryGuides.set(key, guides);
    return guides;
  }

  /** The icon of the nearest guide of the chain of `file` that has one, relative to `file`. */
  iconFor(file: string): string | undefined {
    const icon = this.#sheetsFor(file).guides.findLast((g) => g.icon !== undefined)?.icon;
    return icon === undefined ? undefined : specFrom(dirname(toPosix(file)), icon);
  }

  #sheetsFor(file: string): PackageSheets {
    const key = toPosix(file);
    const cached = this.#ofFile.get(key);
    if (cached !== undefined) return cached;
    const sheets = this.#chainOf(toPosix(this.#io.realPath(this.#ownerOf(key))));
    this.#ofFile.set(key, sheets);
    return sheets;
  }

  /**
   * The chain of one PACKAGE by its root: its dependencies' sheets, then its own.
   *
   * Reading the build root's chain reads every fudic package the project declares — which is
   * what makes every sheet of the build, and everything reading them had to say, known before
   * the first module is emitted rather than halfway through the first transform.
   */
  chainOfPackage(packageRoot: string): readonly HostStyle[] {
    return this.#chainOf(toPosix(this.#io.realPath(toPosix(packageRoot)))).global;
  }

  /**
   * The global sheets of the chain of a package that one of its guides imports: they reach
   * every page through the guide, so a project with no component yet, or a page that renders
   * none, does not make them unused. By specifier.
   */
  guidedSheets(packageRoot: string): ReadonlySet<string> {
    const chain = this.#chainOf(toPosix(this.#io.realPath(toPosix(packageRoot))));
    const read = new Set(chain.guides.flatMap((g) => g.reads));
    return new Set(chain.global.filter((s) => read.has(s.file)).map((s) => s.specifier));
  }

  /** What reading the OTHER packages' sheets had to say. The root's are `own(root)`'s. */
  get diagnostics(): readonly FileDiagnostic[] {
    return this.#diagnostics;
  }

  /**
   * The package a file belongs to — and the build root for anything above it.
   *
   * A file under the root whose nearest `package.json` sits higher (a project that is not an
   * npm package of its own, which is every test root and many real apps) belongs to the
   * project being built: what defines a fudic project is its `fudic.json`, and the root has
   * one. Nothing above the root can describe this project's chain.
   */
  #ownerOf(file: string): string {
    const owner = owningPackage(file, this.#io);
    if (owner === undefined || this.#root.startsWith(`${owner}/`)) return this.#root;
    return owner;
  }

  /** Diagnostics already said about a chain's guide: a chain is read once per package that has one. */
  readonly #said = new Set<string>();

  #say(found: readonly FileDiagnostic[]): void {
    for (const d of found) {
      const id = `${d.code}|${d.file}|${d.message}`;
      if (this.#said.has(id)) continue;
      this.#said.add(id);
      this.#diagnostics.push(d);
    }
  }

  /**
   * The guide of a chain when some package of it extracts files (SDD-89 §4.1), or `undefined`
   * when it receives the base guide untouched — which is every chain before this SDD.
   */
  #replacedGuide(packageRoot: string, chain: readonly FudicPackage[]): ChainGuide | undefined {
    const file = packageRoot === this.#root ? CONFIG_FILE : (chain.at(-1)?.name ?? packageRoot);
    const guide = chainGuide(chain, this.#io, file);
    if (guide === undefined || guide.extracted.size === 0) return undefined;
    this.#say(guide.diagnostics);
    return guide;
  }

  /** The base guide as `replaced` makes it, with what reading the extracted files had to say. */
  #guideOf(pkg: FudicPackage, own: StylesResult, replaced: ChainGuide): PackageGuide {
    const read = readPackageGuide(pkg.root, pkg.config, own.global.map((s) => s.file), this.#io, replaced);
    // `own` read the guide already: what it is told twice is said once.
    this.#say([...read.errors, ...read.warnings]);
    const guide = read.guide!;
    // An extracted file no sheet of this guide reads replaces nothing and adds nothing.
    const reads = new Set(guide.reads.map((r) => posix.normalize(r)));
    this.#say(
      replaced.extras
        .filter((extra) => !reads.has(extra.path))
        .map((extra) =>
          FUD1590({
            file: pieceFile(extra.from, this.#root, extra.path),
            folder: extra.from.config.guide!.pieces!,
          }),
        ),
    );
    return guide;
  }

  /**
   * `FUD1642` over the sheets of one package of a chain — the ones its `fudic.json` lists and the
   * files of its guide — that read an icon the chain has not.
   */
  #unknownIcons(pkg: FudicPackage, own: StylesResult, guide: PackageGuide | undefined, icons: readonly string[]): readonly FileDiagnostic[] {
    const files = new Set([...[...own.global, ...own.optional].map((s) => s.file), ...(guide?.reads ?? [])]);
    return [...files].flatMap((path) => {
      // A sheet that cannot be read is not listed: each of these was read, and is remembered.
      const said = sheetIconDiagnostics(this.#io.readFile(path)!, icons);
      // A file of the guide the project extracted is the project's, whoever's sheet reads it.
      const extracted = path.startsWith(`${this.#root}/`) ? path.slice(this.#root.length + 1) : path;
      const file = path.startsWith(`${pkg.root}/`) ? pieceFile(pkg, this.#root, path) : extracted;
      return said.map((d) => ({ ...d, file }));
    });
  }

  /** A global sheet of the guide's package, read from the file that replaced it (`base.css`). */
  #replacedSheet(sheet: HostStyle, replaced: ChainGuide): HostStyle {
    const file = replaced.redirect(sheet.file);
    if (file === sheet.file) return sheet;
    return { ...sheet, file, css: this.#io.readFile(file) ?? sheet.css };
  }

  #chainOf(packageRoot: string): PackageSheets {
    const cached = this.#chain.get(packageRoot);
    if (cached !== undefined) return cached;
    const global: HostStyle[] = [];
    const optional = new Map<string, HostStyle>();
    const guides: PackageGuide[] = [];
    const pieces: GuidePiece[] = [];
    // Name → the package that already contributed it. Two sheets under one name cannot be
    // told apart in the module map, and one of them would silently replace the other — the
    // same `FUD0741` `@fudic/config` reports inside one project, across two. Global and
    // optional share it: the module map does not know which list a name came from.
    const claimed = new Map<string, string>();
    const claim = (sheet: HostStyle, by: string): boolean => {
      const owner = claimed.get(sheet.specifier);
      if (owner !== undefined) {
        this.#diagnostics.push(clash(sheet.specifier, owner, by));
        return false;
      }
      claimed.set(sheet.specifier, by);
      return true;
    };
    const chain = dependencyChain(packageRoot, this.#io);
    const replaced = this.#replacedGuide(packageRoot, chain);
    const drawn = chainIcons(chain, this.#io, packageRoot === this.#root ? CONFIG_FILE : packageRoot);
    this.#say(drawn.diagnostics);
    const names = [...drawn.icons.keys()];
    for (const pkg of chain) {
      // By name where it has one, by directory where it does not: a diagnostic has to name
      // something the author can go and look at, and a private package often has no name.
      const by = pkg.name === '' ? pkg.root : pkg.name;
      const own = this.own(pkg.root);
      for (const sheet of own.global) {
        if (claim(sheet, by)) global.push(replaced === undefined ? sheet : this.#replacedSheet(sheet, replaced));
      }
      for (const sheet of own.optional) {
        if (claim(sheet, by)) optional.set(sheet.specifier, sheet);
      }
      const guide = own.guide === undefined || replaced?.base.root !== pkg.root ? own.guide : this.#guideOf(pkg, own, replaced);
      this.#say(this.#unknownIcons(pkg, own, guide, names));
      if (guide === undefined) continue;
      guides.push(guide);
      // The pieces are chosen by name like `styles`, and share their names: one module map.
      for (const piece of guide.pieces) {
        const sheet: HostStyle = { specifier: piece.name, css: piece.css, file: piece.path };
        if (!claim(sheet, by)) continue;
        optional.set(piece.name, sheet);
        pieces.push(piece);
      }
    }
    const sheets = { global, optional, guides, pieces, icons: drawn.icons };
    this.#chain.set(packageRoot, sheets);
    return sheets;
  }
}

/** A file of the guide as a diagnostic names it: from the build root, or under its package. */
function pieceFile(from: FudicPackage, root: string, path: string): string {
  const inside = path.slice(from.root.length + 1);
  return from.root === root ? inside : `${from.name === '' ? from.root : from.name}/${inside}`;
}

/** Two packages of one chain whose sheets adopt under the same specifier. */
function clash(specifier: string, first: string, second: string): FileDiagnostic {
  // The file is the OTHER package's `fudic.json`, and naming it as a path relative to this
  // project would be a path into `node_modules` that means nothing to read. The package is
  // what the message names, and it is what the author has to go and talk to.
  return FUD0741({ file: second, where: 'chain', name: specifier, first });
}

/** `\` → `/`: a package root is compared as a string, so one spelling only. */
function toPosix(path: string): string {
  return path.replace(/\\/gu, '/');
}

/**
 * `FUD0743` over one sheet, here and not in the emit.
 *
 * The sheet is handed to every module the build emits, so the same reading repeated there
 * would be one warning per route for one mistake — the reason `FUD0742` sits in the plugin
 * too. Read once, where the file is read.
 *
 * The position is resolved here as well: the compiler speaks in offsets on purpose
 * (SDD-13), and a build log is the one place where that has to become a line and a column
 * the author can click.
 */
function lintOne(file: ProjectStyleFile): readonly FileDiagnostic[] {
  return located(file, lintProjectStyle(file.css));
}

/** `FUD1524` over one sheet, against the Baseline of the project that declares it. */
function baselineOne(file: ProjectStyleFile, config: ProjectConfig): readonly FileDiagnostic[] {
  return located(file, judgeUses(cssBaselineUses(file.css), baselineContextOf(config)));
}

/** `FUD0854` over one sheet: each `@import` it holds. */
function importErrors(file: ProjectStyleFile): readonly FileDiagnostic[] {
  return located(file, projectSheetDiagnostics(file.css));
}

/**
 * The compiler's diagnostics over a sheet, placed in the file the author named. A passthrough
 * of the compiler's own diagnostic (`FUD0743`, `FUD0854`), not a code made here: the line and
 * column are `format`'s, from the span and the file's text.
 */
function located(file: ProjectStyleFile, found: readonly Diagnostic[]): readonly FileDiagnostic[] {
  return found.map((d) => ({ ...d, file: file.entry }));
}
