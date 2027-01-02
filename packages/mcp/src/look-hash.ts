/**
 * The hash of a component's look (SDD-78 §3.4): of the files that can change how it is drawn,
 * never of its pixels — a screenshot changes with the browser, the fonts and the scale of each
 * machine, and `fudic_status` would have to open a browser to know. Its inputs without its tests
 * and its criteria, the global sheets of its project and of each library the project adopts, the
 * ones it or a component inside it adopts by name, and the files of the style guide it is drawn
 * with: its tokens and the pieces adopted the same way.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashFiles, InputGraph, nodeIo, TEST_EXTENSION } from '@fudic/history';
import { chainGuide, dependencyChain, nodeGuideFs } from '@fudic/resolve';
import { SPEC_EXTENSION } from '@fudic/spec';
import { packageDir } from './fudic.js';

/** A `fudic.json`, as far as the look reads it; undefined when there is none or it does not parse. */
function configOf(dir: string): { readonly kind?: unknown; readonly globalStyles?: unknown; readonly styles?: unknown } | undefined {
  try {
    return JSON.parse(readFileSync(join(dir, 'fudic.json'), 'utf8')) as { kind?: unknown; globalStyles?: unknown; styles?: unknown };
  } catch {
    return undefined;
  }
}

/**
 * The sheets the fudic project at `dir` draws with, in the order it names them: every one of its
 * `globalStyles`, and those of its `styles` that are in `names`.
 */
function projectSheets(dir: string, names: ReadonlySet<string>): readonly string[] {
  const config = configOf(dir);
  // The check reports a field that is not names and paths: here it is read as none.
  const read = (styles: unknown): readonly [string, string][] =>
    typeof styles === 'object' && styles !== null ? Object.entries(styles as Readonly<Record<string, string>>) : [];
  return [...read(config?.globalStyles), ...read(config?.styles).filter(([name]) => names.has(name))].map(([, path]) => join(dir, path));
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

/** The names of the sheets the components in `files` adopt: `shadowrootadoptedstylesheets="button press"`. */
function adopted(files: readonly string[]): ReadonlySet<string> {
  return new Set(
    files
      .filter((file) => file.endsWith('.fud') && existsSync(file))
      .flatMap((file) => (/shadowrootadoptedstylesheets="([^"]*)"/u.exec(readFileSync(file, 'utf8'))?.[1] ?? '').split(/\s+/u))
      .filter((name) => name !== ''),
  );
}

/**
 * The files of the style guide that draw a component (finding 48): its tokens, which every
 * component reads, and each piece adopted by name, as the chain of its project receives them —
 * an extracted piece over the base guide's. A project with no guide has none.
 */
function guideSheets(names: ReadonlySet<string>, project: string): readonly string[] {
  const io = nodeGuideFs();
  const guide = chainGuide(dependencyChain(project, io), io, join(project, 'fudic.json'));
  if (guide === undefined) return [];
  return ['tokens', ...names].flatMap((name) => {
    const file = guide.fileFor(`${name}.css`);
    return file === undefined ? [] : [file.path];
  });
}

/** What a component's look is made of: absolute paths of files that are there. */
export function lookFiles(piece: string, project: string, root: string): readonly string[] {
  const inputs = [...new InputGraph(nodeIo(root)).filesOf(piece)].filter((file) => !file.endsWith(TEST_EXTENSION) && !file.endsWith(SPEC_EXTENSION));
  const names = adopted(inputs);
  const sheets = [project, ...libraries(project)].flatMap((dir) => projectSheets(dir, names));
  // Only files that are there: a package an import names is no file of the project (finding 48),
  // and a sheet that is not there draws nothing.
  return [...new Set([...inputs, ...sheets, ...guideSheets(names, project)])].filter((file) => existsSync(file));
}

/** The hash of a component's look, as its `look` line writes it. */
export function lookHashOf(piece: string, project: string, root: string): string {
  return hashFiles(nodeIo(root), lookFiles(piece, project, root));
}
