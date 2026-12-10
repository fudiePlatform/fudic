/**
 * What a component may name in `shadowrootadoptedstylesheets`, as the build answers it (SDD-43
 * §4.6, SDD-89 §4.1): the `styles` and the guide's pieces of every package of its dependency
 * chain. One engine for its two clients: the editor, which completes and underlines the names,
 * and the typecheck of `dev` and the build, which reports `FUD0744` on save (finding 72).
 */

import { posix } from 'node:path';
import { adoptedStylesOf, readGuide, type Diagnostic, type Guide, type GuidePiece, type StructuredDocument } from '@fudic/compiler';
import { CONFIG_FILE, type ProjectConfig } from '@fudic/config';
import { FUD0744 } from '@fudic/diagnostics';
import { chainGuide, dependencyChain, owningPackage, type ChainGuide, type FudicPackage, type GuideFs } from '@fudic/resolve';

/** What a component may name in `shadowrootadoptedstylesheets`, and which of those are pieces. */
export interface StyleChoice {
  readonly names: readonly string[];
  readonly pieces: readonly GuidePiece[];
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
export function readPackageGuideAt(root: string, config: ProjectConfig, fs: GuideFs, replaced?: ChainGuide): Guide {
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
 * What a component under `file` may choose: the chain of the package that owns it, root first, a
 * name kept the first time it appears; with no package around it, `nearest` alone. `null` when no
 * `fudic.json` governs the file. The key it is cached under in `cache`, when given, is the owner.
 */
export function styleChoiceOf(
  file: string,
  fs: GuideFs,
  nearest: { readonly root: string; readonly config: ProjectConfig } | null,
  cache?: Map<string, StyleChoice>,
): StyleChoice | null {
  const owner = owningPackage(file, fs);
  const key = owner ?? nearest?.root;
  if (key === undefined) return null;
  const cached = cache?.get(key);
  if (cached !== undefined) return cached;
  const chain = owner === undefined ? [] : dependencyChain(owner, fs);
  const links = chain.length > 0 ? chain : nearest === null ? [] : [nearest];
  if (links.length === 0) return null;
  const names: string[] = [];
  const pieces: GuidePiece[] = [];
  // The pieces the chain extracts replace the base guide's, as in the build (SDD-89 §4.1).
  const replaced = chain.length > 0 ? replacedGuideOf(chain, fs) : undefined;
  for (const { root, config } of links) {
    for (const style of config.styles) if (!names.includes(style.name)) names.push(style.name);
    if (config.guide?.sheet === undefined) continue;
    const guide = readPackageGuideAt(root, config, fs, replaced?.base.root === root ? replaced : undefined);
    for (const piece of guide.pieces) {
      if (names.includes(piece.name)) continue;
      names.push(piece.name);
      pieces.push(piece);
    }
  }
  const choice = { names, pieces };
  cache?.set(key, choice);
  return choice;
}

/**
 * `FUD0744`: every name the root template of a component chooses that `choosable` does not hold.
 * The build's emit says the same; the editor underlines it as it is typed.
 */
export function adoptedStyleDiagnostics(document: StructuredDocument, choosable: readonly string[]): readonly Diagnostic[] {
  if (document.type !== 'component-document') return [];
  const known = new Set(choosable);
  return adoptedStylesOf(document.template)
    .names.filter(({ name }) => !known.has(name))
    .map(({ name, span }) => FUD0744({ span, name, choosable }));
}
