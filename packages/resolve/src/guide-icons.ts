/**
 * The icons a package receives: one `.svg` each, in the `icons/` folder of the guide.
 *
 * They are found as the pieces of the guide are — the folder beside the sheet of a package that
 * carries a whole guide, or inside the `guide.pieces` of one that extracts files — and win by the
 * same rule: walking the chain with dependencies first, the later package's file replaces the
 * earlier one's under its name. Unlike a piece, a file with a new name is simply a new icon.
 *
 * One implementation for the build, the CLI, the editor and `/_guide`, so what one lists is what
 * another draws.
 */

import { FUD1592, FUD1641, type FileDiagnostic } from '@fudic/diagnostics';
import { dependsOn } from './guide-pieces.js';
import type { FudicPackage, PackageFs } from './libraries.js';
import { readIcon } from './svg-icon.js';

/** The folder of the icons, inside the folder of a guide or of its extracted pieces. */
export const ICONS_DIR = 'icons';

/** The custom property of an icon is this and its name. */
export const ICON_PROPERTY = '--guide-icon-';

/** What reading icons needs of the world, on top of walking the chain. */
export interface IconFs extends PackageFs {
  /** The names of the `.svg` files directly inside `dir`, sorted; none when it is no folder. */
  svgFiles(dir: string): readonly string[];
}

/** One icon as a package receives it. */
export interface GuideIcon {
  /** The file's name without `.svg`: what a component is given. */
  readonly name: string;
  /** Absolute path of the file that wins, POSIX. */
  readonly path: string;
  /** The package it comes from. */
  readonly from: FudicPackage;
  /** The value of its custom property: `url("data:image/svg+xml,…")`. */
  readonly value: string;
}

/** The icons of a chain, and what is wrong with the files that are none. */
export interface ChainIcons {
  /** By name, in alphabetical order. */
  readonly icons: ReadonlyMap<string, GuideIcon>;
  /** `FUD1641` for each file that is no icon, `FUD1592` for two siblings with the same one. */
  readonly diagnostics: readonly FileDiagnostic[];
}

/** The folder where `pkg` keeps icons, whether it is there or not; `undefined` with no guide. */
export function iconsDirOf(pkg: FudicPackage): string | undefined {
  const guide = pkg.config.guide;
  if (guide?.pieces !== undefined) return `${pkg.root}/${guide.pieces}/${ICONS_DIR}`;
  if (guide?.sheet === undefined) return undefined;
  const sheet = `${pkg.root}/${guide.sheet}`;
  return `${sheet.slice(0, sheet.lastIndexOf('/'))}/${ICONS_DIR}`;
}

/**
 * The icons `chain` — `dependencyChain`'s answer — ends up with; `file` names the `fudic.json` a
 * `FUD1592` goes on. A file that is no icon is said and replaces nothing.
 */
export function chainIcons(chain: readonly FudicPackage[], io: IconFs, file: string): ChainIcons {
  const found = new Map<string, GuideIcon>();
  const diagnostics: FileDiagnostic[] = [];
  const root = chain.at(-1)?.root;
  // The guide itself first, wherever the walk met it: every other package extracts from it.
  const ordered = [...chain.filter(hasSheet), ...chain.filter((pkg) => !hasSheet(pkg))];
  for (const from of ordered) {
    const dir = iconsDirOf(from);
    if (dir === undefined) continue;
    for (const fileName of io.svgFiles(dir)) {
      const path = `${dir}/${fileName}`;
      const name = fileName.slice(0, -'.svg'.length);
      const read = readIcon(name, io.readFile(path) ?? '');
      if ('problem' in read) {
        diagnostics.push(FUD1641({ file: shownPath(from, path, root), problem: read.problem }));
        continue;
      }
      const previous = found.get(name);
      if (previous !== undefined && !hasSheet(previous.from) && !dependsOn(from, previous.from, io)) {
        diagnostics.push(
          FUD1592({ file, name: `${ICONS_DIR}/${fileName}`, first: shownName(previous.from), second: shownName(from) }),
        );
      }
      found.set(name, { name, path, from, value: read.value });
    }
  }
  const icons = new Map([...found.keys()].sort().map((name) => [name, found.get(name)!]));
  return { icons, diagnostics };
}

const hasSheet = (pkg: FudicPackage): boolean => pkg.config.guide?.sheet !== undefined;

const shownName = (pkg: FudicPackage): string => (pkg.name === '' ? pkg.root : pkg.name);

/** A file as a person finds it: from the project's root, or under the package it is in. */
function shownPath(from: FudicPackage, path: string, root: string | undefined): string {
  const inside = path.slice(from.root.length + 1);
  return from.root === root ? inside : `${shownName(from)}/${inside}`;
}
