/**
 * The `fudic.json` of each workspace folder (SDD-41 §3.3).
 *
 * One per folder, read at `initialize` and kept current through the channel that already
 * maintains the index — `didChangeWatchedFiles`, not a second one. The editor uses it for
 * exactly one thing: what the `component` snippet PROPOSES as a tag. Nothing is checked
 * against it and no `.fud` gains a diagnostic from it (§4.8).
 *
 * Three readers of the same file is how the editor and the build end up with two ideas of
 * what the prefix is, so this one calls `readProjectConfig` like the other two.
 */

import { posix } from 'node:path';
import type { GuidePiece } from '@fudic/compiler';
import { baselineContextOf, readProjectConfig, tagOf, type BaselineJudged, type ProjectConfig } from '@fudic/config';
import type { Policy } from '@fudic/diagnostics';
import { dependencyChain, owningPackage, type ChainGuide } from '@fudic/resolve';
import { guideFsOf, readPackageGuideAt, replacedGuideOf } from './services/guide-pieces.js';
import { requiresTrustedTypes, toPosix } from '@fudic/typecheck';
import type { ConfigFile } from './services/suppressions.js';
import type { FileSystemScanner } from './types.js';

/** What the snippet proposes when the project declares no prefix — the literal of today. */
export const DEFAULT_COMPONENT_TAG = 'app-button';

export class ProjectConfigs {
  readonly #scanner: FileSystemScanner;
  /** Folder (POSIX, no trailing slash) → what its `fudic.json` declares. */
  readonly #byRoot = new Map<string, ProjectConfig | null>();

  constructor(scanner: FileSystemScanner) {
    this.#scanner = scanner;
  }

  /** Read the configuration of one workspace folder. */
  scan(root: string): void {
    const key = normalize(root);
    this.#byRoot.set(key, this.#read(key));
  }

  /**
   * A `fudic.json` changed on disk: re-read the folder it belongs to.
   *
   * A path that is not one of the known folders' is ignored rather than added — a
   * `fudic.json` deep inside the workspace belongs to a project this server was not
   * opened on, and SDD-44 is what teaches the editor about those.
   */
  invalidate(path: string): void {
    // Any `fudic.json` may be the nearest one of some file, or a link of some chain: forget
    // them all, they are cheap.
    this.#nearestByDir.clear();
    this.#choiceByRoot.clear();
    const root = normalize(path.slice(0, path.lastIndexOf('/')));
    if (!this.#byRoot.has(root)) return;
    this.#byRoot.set(root, this.#read(root));
  }

  /** What governs `path`: the longest workspace folder it sits under. */
  configFor(path: string): ProjectConfig | null {
    const file = toPosix(path);
    let best = '';
    for (const root of this.#byRoot.keys()) {
      if ((file === root || file.startsWith(`${root}/`)) && root.length > best.length) best = root;
    }
    return this.#byRoot.get(best) ?? null;
  }

  /**
   * The tag the `component` skeleton offers as its tabstop for a file under `path`.
   *
   * With no configuration, and with one that declares no prefix, it is the literal this
   * server has always written. It is a tabstop either way: what the user types over it wins.
   */
  componentTagFor(path: string): string {
    const prefix = this.configFor(path)?.prefix ?? '';
    return prefix === '' ? DEFAULT_COMPONENT_TAG : tagOf(prefix, 'button');
  }

  /**
   * The `styles` names a component under `path` may choose in its root template, from the
   * NEAREST `fudic.json` above it — not the workspace folder's: a workspace opened at its root
   * holds several projects, and each component chooses from its own. `null` when no
   * `fudic.json` governs the file, and then nothing is offered and nothing is checked.
   */
  choosableStylesFor(path: string): readonly string[] | null {
    return this.#choiceFor(toPosix(path))?.names ?? null;
  }

  /**
   * How the project `path` belongs to reports each code: the `diagnostics` of the NEAREST
   * `fudic.json` above it, as the build reads it. `null` when no `fudic.json` governs the file,
   * and then every code is reported as it is.
   */
  policyFor(path: string): Policy | null {
    return this.#nearest(toPosix(path))?.config.diagnostics ?? null;
  }

  /**
   * What the project `path` belongs to asks of the browser (SDD-83 §3.4): the `baseline` of the
   * NEAREST `fudic.json` above it, as the build reads it; `widely` when none says otherwise.
   */
  baselineFor(path: string): BaselineJudged {
    return baselineContextOf(this.#nearest(toPosix(path))?.config ?? null);
  }

  /**
   * The `fudic.json` the project of `path` is declared in, with its text: where the bulbs turn a
   * code off or allow a feature (SDD-83 §3.11). Absent when no usable `fudic.json` governs the file.
   */
  configFileFor(path: string): ConfigFile | undefined {
    const at = this.#nearest(toPosix(path));
    return at === null ? undefined : { path: `${at.root}/fudic.json`, text: at.text };
  }

  /**
   * The project `path` belongs to: the folder of the NEAREST `fudic.json` above it and what it
   * declares; `null` when no usable one governs the file.
   */
  projectFor(path: string): { readonly root: string; readonly config: ProjectConfig } | null {
    const at = this.#nearest(toPosix(path));
    return at === null ? null : { root: at.root, config: at.config };
  }

  /**
   * Whether the pages of the project `path` belongs to require Trusted Types (SDD-84 §4.6): its
   * `page.headers` as it is on disk now, or its template. Never for a library, nor with no project.
   */
  requiresTrustedTypesFor(path: string): boolean {
    return requiresTrustedTypes(this.projectFor(path), (file) => this.#scanner.readFile(file));
  }

  /** The pieces of the style guides a component under `path` may adopt, root of its chain first. */
  guidePiecesFor(path: string): readonly GuidePiece[] {
    return this.#choiceFor(toPosix(path))?.pieces ?? [];
  }

  /**
   * A stylesheet changed on disk: what the guides are made of may have changed with it. The
   * pieces are read again on the next question; the configurations stay.
   */
  sheetChanged(): void {
    this.#choiceByRoot.clear();
  }

  /** Package root → what a component of it may choose. Cleared on any change of a config or a sheet. */
  readonly #choiceByRoot = new Map<string, StyleChoice>();

  /**
   * What a component under `file` may choose, as the build answers it: the `styles` and the
   * guide's pieces of every package of its dependency chain, root first, a name kept the first
   * time it appears. The chain of the package that owns the file; with no package around it, the
   * nearest `fudic.json` alone. `null` when no `fudic.json` governs the file.
   */
  #choiceFor(file: string): StyleChoice | null {
    const owner = owningPackage(file, this.#scanner);
    const nearest = this.#nearest(file);
    const key = owner ?? nearest?.root;
    if (key === undefined) return null;
    const cached = this.#choiceByRoot.get(key);
    if (cached !== undefined) return cached;
    const chain = owner === undefined ? [] : dependencyChain(owner, this.#scanner);
    const links = chain.length > 0 ? chain : nearest === null ? [] : [nearest];
    if (links.length === 0) return null;
    const names: string[] = [];
    const pieces: GuidePiece[] = [];
    // The pieces the chain extracts replace the base guide's, as in the build (SDD-89 §4.1).
    const replaced = chain.length > 0 ? replacedGuideOf(chain, guideFsOf(this.#scanner)) : undefined;
    for (const { root, config } of links) {
      for (const style of config.styles) if (!names.includes(style.name)) names.push(style.name);
      for (const piece of this.#piecesOf(root, config, replaced)) {
        if (names.includes(piece.name)) continue;
        names.push(piece.name);
        pieces.push(piece);
      }
    }
    const choice = { names, pieces };
    this.#choiceByRoot.set(key, choice);
    return choice;
  }

  /**
   * The pieces of the guide one package declares, read from its folder — through the files that
   * win when `replaced` is the guide of the chain and this package is its base.
   */
  #piecesOf(root: string, config: ProjectConfig, replaced: ChainGuide | undefined): readonly GuidePiece[] {
    if (config.guide?.sheet === undefined) return [];
    const fs = guideFsOf(this.#scanner);
    return readPackageGuideAt(root, config, fs, replaced?.base.root === root ? replaced : undefined).pieces;
  }

  /** Directory → the nearest `fudic.json` at or above it, with its folder. Cleared on change. */
  readonly #nearestByDir = new Map<string, ConfigAt | null>();

  #nearest(file: string): ConfigAt | null {
    const visited: string[] = [];
    let dir = file.slice(0, file.lastIndexOf('/'));
    let found: ConfigAt | null = null;
    for (;;) {
      const cached = this.#nearestByDir.get(dir);
      if (cached !== undefined) {
        found = cached;
        break;
      }
      visited.push(dir);
      const text = this.#scanner.readFile(`${dir}/fudic.json`);
      if (text !== undefined) {
        const config = parse(dir, text);
        found = config === null ? null : { root: dir, config, text };
        break;
      }
      const up = dir.lastIndexOf('/');
      if (up <= 0) break;
      dir = dir.slice(0, up);
    }
    for (const seen of visited) this.#nearestByDir.set(seen, found);
    return found;
  }

  #read(root: string): ProjectConfig | null {
    // One read, not two: `exists` and `read` would otherwise hit the disk twice for a file
    // this is asked about on every folder of the workspace.
    const source = this.#scanner.readFile(`${root}/fudic.json`);
    return source === undefined ? null : parse(root, source);
  }
}

/** What the `fudic.json` of `root` with this text declares; `null` when it is unusable. */
function parse(root: string, text: string): ProjectConfig | null {
  return readProjectConfig(root, { exists: () => true, read: () => text }).config;
}

/** A `fudic.json` read, with the folder it governs. */
interface ConfigAt {
  readonly root: string;
  readonly config: ProjectConfig;
  /** The file as it was read, for the bulbs that write in it. */
  readonly text: string;
}

/** What a component may name in `shadowrootadoptedstylesheets`, and which of those are pieces. */
interface StyleChoice {
  readonly names: readonly string[];
  readonly pieces: readonly GuidePiece[];
}

/** POSIX, and without the trailing slash a workspace folder URI sometimes carries. */
function normalize(root: string): string {
  return toPosix(root).replace(/\/+$/u, '');
}
