/**
 * Modules named by their content (SDD-95 §3.3, §3.4): the server function of a snippet and the
 * text of a sheet.
 *
 * The compiler writes each one per page that uses it, with what that page knows of it, and asks
 * for a specifier: two pages that wrote the same code get the same one, and the bundler leaves it
 * in one chunk that both import. The name IS the content, so the table can be shared by every pass
 * of a build and every build of a process: one name never holds two texts.
 */

import { createHash } from 'node:crypto';
import { transformWithOxc, type Plugin } from 'vite';
import type { SourceMapV3 } from '@fudic/compiler';

type Stripped = Awaited<ReturnType<typeof transformWithOxc>>;

/** The specifier the compiler's imports name for a snippet's function. */
export const SNIPPET_PREFIX = 'fudic:snippet/';

/** The specifier the compiler's imports name for a sheet. */
export const SHEET_PREFIX = 'fudic:sheet/';

/** Each module by its specifier: its code, and the map of its code to the file it came from. */
const CODE = new Map<string, { readonly code: string; readonly map: SourceMapV3 | undefined }>();

/** The specifier of `code` under `prefix`; the first map of a name stays, as its code does. */
function named(prefix: string, code: string, map?: SourceMapV3): string {
  const spec = prefix + createHash('sha256').update(code).digest('hex').slice(0, 16);
  if (!CODE.has(spec)) CODE.set(spec, { code, map });
  return spec;
}

/** The specifier of a module holding a snippet's function: the emit option `snippetModule`. */
export const snippetModule = (code: string, map?: SourceMapV3): string => named(SNIPPET_PREFIX, code, map);

/** The specifier of a module exporting a sheet's text: the emit option `sheetModule`. */
export const sheetModule = (code: string): string => named(SHEET_PREFIX, code);

/** Whether `id` is one of these modules, resolved: outside the file system, so nothing reads it from disk. */
export const isSnippetId = (id: string): boolean => id.startsWith('\0') && CODE.has(id.slice(1));

/** The resolved id of `id`, or `null` when it names no module of the table. */
export function resolveSnippet(id: string): string | null {
  return CODE.has(id) ? `\0${id}` : null;
}

/**
 * The module of a resolved id, or `null` when it is not one. Its code may carry the types of the
 * expressions it was written from, so it is stripped like the module that imports it.
 */
export async function loadSnippet(id: string): Promise<{ readonly code: string; readonly map: NonNullable<Stripped['map']> } | null> {
  if (!isSnippetId(id)) return null;
  const { code, map } = CODE.get(id.slice(1))!;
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
