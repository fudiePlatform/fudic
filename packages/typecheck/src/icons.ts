/**
 * The icons of the guide, as the check and the editor see them: the names a file may use, what is
 * wrong with what it wrote, and the type `Icon`, whose members are those names.
 */

import { declaredIconProps, iconDiagnostics, type Diagnostic, type IconPropsOf } from '@fudic/compiler';
import { CONFIG_FILE } from '@fudic/config';
import { chainIcons, dependencyChain, owningPackage, type ChainIcons, type IconFs, type PackageFs } from '@fudic/resolve';
import type { LinkIndex } from './link-index.js';
import { parseFud } from './parse.js';
import type { ProjectedFud } from './project.js';

/** A filesystem that lists folders, as one the icons are read through. */
export function iconFsOf(fs: PackageFs & { readDirectory?(path: string): readonly string[] }): IconFs {
  return {
    readFile: (path) => fs.readFile(path),
    realPath: (path) => fs.realPath(path),
    svgFiles: (dir) => (fs.readDirectory?.(dir) ?? []).filter((name) => name.endsWith('.svg')).sort(),
  };
}

/** The icons the package at `root` receives, and what its files say. */
export function iconsAt(root: string, fs: IconFs): ChainIcons {
  return chainIcons(dependencyChain(root, fs), fs, CONFIG_FILE);
}

/**
 * The icons of each package, read once until something says one may have changed. Asked on every
 * keystroke of the editor and for every file of a check.
 */
export class IconRegistry {
  readonly #fs: IconFs;
  readonly #byRoot = new Map<string, ChainIcons>();
  #revision = 0;

  constructor(fs: IconFs) {
    this.#fs = fs;
  }

  /** Whether a change to `path` can change which icons a project has. */
  static affects(path: string): boolean {
    return /(?:\.svg|\/fudic\.json|\/package\.json)$/u.test(path);
  }

  /** Changes whenever a list may have. */
  get revision(): number {
    return this.#revision;
  }

  /** The icons of the package at `root`. */
  at(root: string): ChainIcons {
    let found = this.#byRoot.get(root);
    if (found === undefined) {
      found = iconsAt(root, this.#fs);
      this.#byRoot.set(root, found);
    }
    return found;
  }

  /** The names a `.fud` may use: those of the package it belongs to, or of `nearest` with none. */
  namesFor(file: string, nearest?: string): readonly string[] | undefined {
    const root = owningPackage(file, this.#fs) ?? nearest;
    return root === undefined ? undefined : [...this.at(root).icons.keys()];
  }

  /** `path` changed: every list is read again when it may be another. */
  invalidate(path: string): void {
    if (!IconRegistry.affects(path)) return;
    this.#byRoot.clear();
    this.#revision++;
  }
}

/** The props of type `Icon` of each component `document` links, by its tag. Each is read once. */
export function iconPropsOf(document: ProjectedFud, index: LinkIndex): IconPropsOf {
  const declared = new Map<string, readonly string[]>();
  return (tag) => {
    let props = declared.get(tag);
    if (props === undefined) {
      const href = document.registry.component(tag);
      const path = href === undefined ? undefined : index.serverPath?.(document.path, href);
      const text = path === undefined ? undefined : index.read?.(path);
      props = text === undefined ? [] : declaredIconProps(text, parseFud(text).document);
      declared.set(tag, props);
    }
    return props;
  };
}

/**
 * `FUD1640` and `FUD1642` of one document, as the build says them: the props of type `Icon` it
 * gives, against what each child declares, and the icons its CSS reads, against `names`.
 */
export function iconProblems(document: ProjectedFud, index: LinkIndex, names: readonly string[] | undefined): readonly Diagnostic[] {
  return iconDiagnostics(document.source, document.document, iconPropsOf(document, index), names);
}

/**
 * The declaration of `Icon`, as the ambient file of a project ends with it: the names there are.
 * With none it is `never`, so a prop of that type takes nothing.
 */
export function iconTypeOf(names: readonly string[]): string {
  const members = names.length === 0 ? 'never' : names.map((name) => JSON.stringify(name)).join(' | ');
  return `\n/** The name of an icon of the project: a file of icons/, in its style guide. */\ntype Icon = ${members};\n`;
}
