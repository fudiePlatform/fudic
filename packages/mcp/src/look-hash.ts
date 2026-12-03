/**
 * The hash of a component's look (SDD-78 §3.4): of the files that can change how it is drawn,
 * never of its pixels — a screenshot changes with the browser, the fonts and the scale of each
 * machine, and `fudic_status` would have to open a browser to know. Its inputs without its tests
 * and its criteria, the global sheets of its project and of each library the project adopts, and
 * the files of the style guide it is drawn with: its tokens and the pieces it adopts.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashFiles, InputGraph, nodeIo, TEST_EXTENSION } from '@fudic/history';
import { chainGuide, dependencyChain, nodeGuideFs } from '@fudic/resolve';
import { SPEC_EXTENSION } from '@fudic/spec';
import { packageDir } from './fudic.js';

/** A `fudic.json`, as far as the look reads it; undefined when there is none or it does not parse. */
function configOf(dir: string): { readonly kind?: unknown; readonly globalStyles?: unknown } | undefined {
  try {
    return JSON.parse(readFileSync(join(dir, 'fudic.json'), 'utf8')) as { kind?: unknown; globalStyles?: unknown };
  } catch {
    return undefined;
  }
}

/** The files of the `globalStyles` of the fudic project at `dir`, in the order it names them. */
function globalSheets(dir: string): readonly string[] {
  const styles = configOf(dir)?.globalStyles;
  if (typeof styles !== 'object' || styles === null) return [];
  // The check reports a `globalStyles` that is not names and paths: here it is read as one.
  return Object.values(styles as Readonly<Record<string, string>>).map((path) => join(dir, path));
}

/** The libraries `project` depends on that are fudic libraries, in the order its `package.json` lists them. */
function libraries(project: string): readonly string[] {
  let manifest: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  try {
    manifest = JSON.parse(readFileSync(join(project, 'package.json'), 'utf8')) as typeof manifest;
  } catch {
    return [];
  }
  const names = [...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.devDependencies ?? {})];
  return names.flatMap((name) => {
    const dir = packageDir(name, project);
    return dir !== undefined && configOf(dir)?.kind === 'lib' ? [dir] : [];
  });
}

/** The names of the guide's pieces a component adopts: `shadowrootadoptedstylesheets="button input"`. */
function adopted(piece: string): readonly string[] {
  const written = /shadowrootadoptedstylesheets="([^"]*)"/u.exec(readFileSync(piece, 'utf8'))?.[1] ?? '';
  return written.split(/\s+/u).filter((name) => name !== '');
}

/**
 * The files of the style guide that draw a component (finding 48): its tokens, which every
 * component reads, and each piece it adopts by name, as the chain of its project receives them —
 * an extracted piece over the base guide's. A project with no guide has none.
 */
function guideSheets(piece: string, project: string): readonly string[] {
  const io = nodeGuideFs();
  const guide = chainGuide(dependencyChain(project, io), io, join(project, 'fudic.json'));
  if (guide === undefined) return [];
  return ['tokens', ...adopted(piece)].flatMap((name) => {
    const file = guide.fileFor(`${name}.css`);
    return file === undefined ? [] : [file.path];
  });
}

/** What a component's look is made of: absolute paths of files that are there. */
export function lookFiles(piece: string, project: string, root: string): readonly string[] {
  const inputs = [...new InputGraph(nodeIo(root)).filesOf(piece)].filter((file) => !file.endsWith(TEST_EXTENSION) && !file.endsWith(SPEC_EXTENSION));
  const sheets = [project, ...libraries(project)].flatMap(globalSheets);
  // Only files that are there: a package an import names is no file of the project (finding 48),
  // and a sheet that is not there draws nothing.
  return [...new Set([...inputs, ...sheets, ...guideSheets(piece, project)])].filter((file) => existsSync(file));
}

/** The hash of a component's look, as its `look` line writes it. */
export function lookHashOf(piece: string, project: string, root: string): string {
  return hashFiles(nodeIo(root), lookFiles(piece, project, root));
}
