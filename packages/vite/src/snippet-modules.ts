/**
 * The server functions of snippets as modules named by their content (SDD-95 §3.3).
 *
 * The compiler writes each function once per page that calls it, with what that page knows of
 * it, and asks for a specifier: two pages that compiled the same code get the same one, and the
 * bundler leaves it in one chunk that both import. The name IS the content, so the table can be
 * shared by every pass of a build and every build of a process: one name never holds two texts.
 */

import { createHash } from 'node:crypto';
import { transformWithOxc, type Plugin } from 'vite';
import type { SourceMapV3 } from '@fudic/compiler';

type Stripped = Awaited<ReturnType<typeof transformWithOxc>>;

/** The specifier the compiler's imports name. */
export const SNIPPET_PREFIX = 'fudic:snippet/';

/** The id a resolved one goes by: outside the file system, so nothing reads it from disk. */
const RESOLVED_PREFIX = `\0${SNIPPET_PREFIX}`;

/** Each module by its name: its code, and the map of its code to the snippet's file. */
const CODE = new Map<string, { readonly code: string; readonly map: SourceMapV3 | undefined }>();

/**
 * The specifier of a module holding `code`, mapped by `map`: what the emit option `snippetModule`
 * answers. The first map of a name stays: the same code was written from the same body.
 */
export function snippetModule(code: string, map?: SourceMapV3): string {
  const name = createHash('sha256').update(code).digest('hex').slice(0, 16);
  if (!CODE.has(name)) CODE.set(name, { code, map });
  return SNIPPET_PREFIX + name;
}

/** Whether `id` is one of these modules, resolved; for a plugin that skips the ones it does not own. */
export const isSnippetId = (id: string): boolean => id.startsWith(RESOLVED_PREFIX);

/** The resolved id of `id`, or `null` when it names no module of the table. */
export function resolveSnippet(id: string): string | null {
  return id.startsWith(SNIPPET_PREFIX) && CODE.has(id.slice(SNIPPET_PREFIX.length)) ? `\0${id}` : null;
}

/**
 * The module of a resolved id, or `null` when it is not one. Its code may carry the types of the
 * expressions it was written from, so it is stripped like the module that imports it.
 */
export async function loadSnippet(id: string): Promise<{ readonly code: string; readonly map: NonNullable<Stripped['map']> } | null> {
  if (!isSnippetId(id)) return null;
  // Resolved by `resolveSnippet`, which only answers for a name the table holds.
  const { code, map } = CODE.get(id.slice(RESOLVED_PREFIX.length))!;
  const stripped = await transformWithOxc(code, `${id.slice(1)}.ts`, { lang: 'ts', sourcemap: true }, map as never);
  // Asked for with `sourcemap: true`, Oxc always returns one, as in `compileFud`.
  return { code: stripped.code, map: stripped.map! };
}

/** The resolution of these modules, for each nested build that compiles a `.fud`. */
export function snippetPlugin(): Plugin {
  return {
    name: 'fudic:snippet',
    enforce: 'pre',
    resolveId: (id) => resolveSnippet(id),
    load: (id) => loadSnippet(id),
  };
}
