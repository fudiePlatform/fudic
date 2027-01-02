/**
 * The icons of the guide in the editor: the names of the type `Icon`, and the list of them where a
 * prop of that type takes its value.
 *
 * One TypeScript program holds every `.fud` of the open folders, and a global type is one for the
 * program: so here `Icon` is the icons of every project in it. With one project open it is that
 * project's, as in its check; with several, the check of each says which name is another's.
 */

import type { Region } from '@fudic/compiler';
import { owningPackage, type PackageFs } from '@fudic/resolve';
import { iconPropsOf, type IconRegistry, type LinkIndex } from '@fudic/typecheck';
import { CompletionItemKind, type CompletionItem } from 'vscode-languageserver-protocol';
import type { TextDocument } from 'vscode-languageserver-textdocument';
import type { CachedDocument } from '../document-cache.js';
import type { WorkspaceIndex } from '../workspace-index.js';

/** The names, asked on every version of the program and gathered again only when one can change. */
export function workspaceIcons(
  index: Pick<WorkspaceIndex, 'all' | 'revision'>,
  icons: IconRegistry,
  fs: PackageFs,
  root: string,
): () => readonly string[] {
  let gathered = '';
  let names: readonly string[] = [];
  return () => {
    const version = `${index.revision}:${icons.revision}`;
    if (version === gathered) return names;
    gathered = version;
    const folders = new Set(index.all().map((entry) => entry.path.slice(0, entry.path.lastIndexOf('/'))));
    const packages = new Set([...folders].map((folder) => owningPackage(`${folder}/x`, fs) ?? root));
    names = [...new Set([root, ...packages].flatMap((at) => [...icons.at(at).icons.keys()]))].sort();
    return names;
  };
}

/** What is written of a literal value up to the caret: `.name="arr|`. Nothing once a `@` opens. */
const TYPED = /=[ \t]*(["']?)([\w-]*)$/u;

/** What the list of icons takes from the server: who has which, and where the components are. */
export interface IconSource {
  readonly index: LinkIndex;
  names(path: string): readonly string[] | undefined;
}

/**
 * The icons, when the caret is in the literal value of a prop of type `Icon`: each replaces what is
 * written of the name, and brings its quotes when there are none. `begun` says whether something
 * is written: the names of the template are no answer then. `offset` is the caret in the `.fud`, and
 * `position` the same caret in `document`. `undefined` anywhere else.
 */
export function iconItems(
  cached: CachedDocument,
  offset: number,
  region: Region,
  document: TextDocument,
  position: { line: number; character: number },
  { index, names }: IconSource,
): { readonly items: readonly CompletionItem[]; readonly begun: boolean } | undefined {
  const { element, attribute } = region;
  if (element === undefined || typeof attribute?.name !== 'string' || !attribute.name.startsWith('.')) return undefined;
  const typed = TYPED.exec(cached.source.slice(attribute.span.start, offset));
  const known = names(cached.path);
  if (typed === null || known === undefined) return undefined;
  if (!iconPropsOf(cached, index)(element.name).includes(attribute.name.slice(1))) return undefined;
  const [, quote, written] = typed as unknown as readonly [string, string, string];
  const range = { start: document.positionAt(document.offsetAt(position) - written.length), end: position };
  const items = known.map((name) => ({
    label: name,
    kind: CompletionItemKind.EnumMember,
    detail: 'an icon of the guide',
    sortText: `0_${name}`,
    labelDetails: { description: 'fudic' },
    textEdit: { range, newText: quote === '' ? `"${name}"` : name },
  }));
  return { items, begun: written !== '' };
}
