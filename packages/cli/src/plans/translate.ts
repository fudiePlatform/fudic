/**
 * `fudic translate` (SDD-58 §3.5, §4.10): the one command that writes the catalogs.
 *
 * It reads every `.fud`, `.fudapi` and `.ts`/`.js` of the app's `src`, and the `.fud` and `.fudapi` of
 * the fudic libraries it depends on — the same files the plugin compiles. It extracts their messages,
 * merges them into `src/locales/<locale>/`, one file per source file, and returns as
 * `FileChange`s the catalogs whose text changes, and as deletions those left with no message. Two runs over the same code give the same bytes, and the second has no change.
 *
 * What it reports is about the messages, on the message — in the `.fud` or the `.ts`, never in
 * the JSON — except `FUD1023`, which is about a catalog that cannot be read. A catalog that
 * cannot be read is never rewritten: merging it from nothing would throw its translations away.
 * Nor is the catalog of a source with a `t()` it cannot extract (`FUD1020`, finding 90): its
 * message is not gone, it is unreadable, and dropping its translation would lose it for good.
 *
 * The pipeline (dev, build, preview) never runs this, and says nothing of what it finds.
 */

import { API_EXTENSION, extractApiMessages } from '@fudic/api';
import { extractMessages, extractScriptMessages, type Message } from '@fudic/compiler';
import { LOCALES_DIR, SRC_DIR } from '@fudic/conventions';
import { FUD1020, FUD1022, FUD1024, FUD1025, FUD1026, type FileDiagnostic } from '@fudic/diagnostics';
import {
  catalogPathOf,
  compileMessage,
  joinCatalogs,
  mergeCatalog,
  parseCatalog,
  printCatalog,
  shapeOf,
  splitCatalog,
  type Catalog,
  type ExtractedMessage,
  type MessageShape,
} from '@fudic/i18n';
import { findLibraries } from '@fudic/resolve';
import { joinPosix, relativeTo } from '../paths.js';
import { libraryFs } from '../project.js';
import { nodeReadIo, walkFiles, type ReadIo } from '../io.js';
import { resolveTarget, type Target } from '../workspace/target.js';
import type { FileChange, LocaleSummary, PlanDiagnostic, TranslateOptions, TranslatePlan } from '../types.js';

/** The one code of the extraction this command says, read off the catalogue. */
const CONFLICT = FUD1025({ span: { start: 0, end: 0 } }).code;

/** A `t()` it cannot extract: an error it says, and the catalog of that file it leaves alone. */
const UNEXTRACTABLE = FUD1020({ span: { start: 0, end: 0 }, problem: 'not-literal' }).code;

/** The scripts of the app whose `t()` are messages (§4.3). */
const SCRIPT_EXTENSIONS = ['.ts', '.js'] as const;

/** One message found in a source file, with what the merge and the reports need of it. */
interface Found {
  /** The file, relative to `cwd`: where a diagnostic about the message is said. */
  readonly file: string;
  readonly message: Message;
  readonly extracted: ExtractedMessage;
}

export async function planTranslate(opts: TranslateOptions, io: ReadIo = nodeReadIo()): Promise<TranslatePlan> {
  const resolved = resolveTarget(opts, io);
  const target = resolved.target;
  if (target === undefined) return failed(resolved.errors);
  const locales = target.config.locales;
  // One language has no catalog (SDD-58 §4.5): every app has one now, so the case is fewer than two.
  if (locales.length < 2) return failed([FUD1026()]);

  const diagnostics: PlanDiagnostic[] = [];
  const broken = new Set<string>();
  const found = extract(opts.cwd, target, io, diagnostics, broken);
  // The catalogs left as they are: those of a source with a `t()` that cannot be extracted.
  const kept = new Set([...broken].map(catalogPathOf));
  const changes: FileChange[] = [];
  const deletions: string[] = [];
  const errors: FileDiagnostic[] = [];
  const summary: LocaleSummary[] = [];

  locales.forEach((locale) => {
    // A folder per locale, one file per source file: what a team edits apart stays apart.
    const folder = joinPosix(LOCALES_DIR, locale);
    const absolute = joinPosix(target.path, folder);
    const fileOf = (rel: string): string => joinPosix(target.dir, folder, rel);
    const before = new Map<string, string>();
    const parts: Catalog[] = [];
    let unreadable = false;
    for (const rel of walkFiles(absolute, io, '.json')) {
      const text = io.read(joinPosix(absolute, rel));
      const parsed = parseCatalog(text, fileOf(rel));
      before.set(rel, text);
      parts.push(parsed.value);
      if (parsed.diagnostics.length > 0) {
        errors.push(...parsed.diagnostics);
        unreadable = true;
      }
    }
    if (unreadable) return;
    const previous = joinCatalogs(parts);
    // The language the code is written in: its new messages enter translated.
    const merged = mergeCatalog(previous, found.map((f) => f.extracted), locale === (target.config.sourceLocale ?? locales[0]));
    const after = splitCatalog(merged);
    for (const [rel, part] of after) {
      if (kept.has(rel)) continue;
      const text = printCatalog(part);
      const was = before.get(rel);
      if (was === undefined) changes.push({ kind: 'create', path: fileOf(rel), contents: text });
      else if (text !== was) changes.push({ kind: 'modify', path: fileOf(rel), contents: text, before: was });
    }
    // The catalog of a source that no longer has a message: its translations stay in git.
    for (const rel of before.keys()) if (!after.has(rel) && !kept.has(rel)) deletions.push(fileOf(rel));
    summary.push(summarize(locale, previous, merged));
    diagnostics.push(...report(locale, merged, found));
  });

  return { changes, ...(deletions.length === 0 ? {} : { deletions }), commands: [], diagnostics, errors, summary };
}

function failed(errors: TranslatePlan['errors']): TranslatePlan {
  return { changes: [], commands: [], diagnostics: [], errors, summary: [] };
}

/**
 * Every message of the app and of its libraries, in a stable order: the app's `src` first,
 * sorted, then each library's files. `FUD1025` and `FUD1020` are the diagnostics of the extraction
 * this command says; the rest are the compiler's, and the editor and the build say them. Each
 * source with a `FUD1020` goes into `broken`, by the name its catalog entries carry in `where`.
 */
function extract(cwd: string, target: Target, io: ReadIo, diagnostics: PlanDiagnostic[], broken: Set<string>): readonly Found[] {
  const src = joinPosix(target.path, SRC_DIR);
  const files = [
    ...walkFiles(src, io, '.fud').map((f) => joinPosix(src, f)),
    ...SCRIPT_EXTENSIONS.flatMap((ext) => walkFiles(src, io, ext))
      .filter((f) => !f.endsWith('.d.ts'))
      .sort()
      .map((f) => joinPosix(src, f)),
    // The texts of the `.fudapi` are messages too (SDD-74 §4.5), and their catalog sits next to the `.fud`'s.
    ...walkFiles(src, io, API_EXTENSION).map((f) => joinPosix(src, f)),
    ...findLibraries(target.path, libraryFs(io)).flatMap((library) => [
      ...library.files,
      ...walkFiles(library.root, io, API_EXTENSION).map((f) => joinPosix(library.root, f)),
    ]),
  ];

  // The `<meta>` the app translates beyond HTML's own: its libraries' `.fud` too, as the app compiles them.
  const meta = target.config.i18nMeta === undefined ? {} : { meta: target.config.i18nMeta };
  const found: Found[] = [];
  for (const absolute of files) {
    const source = io.read(absolute);
    // Named as the plugin names it, relative to the app's root: the context of a layout or a
    // snippet is its path, and both sides must spell it the same.
    const name = relativeTo(target.path, absolute);
    const file = relativeTo(cwd, absolute);
    const result = absolute.endsWith('.fud')
      ? extractMessages(source, name, meta)
      : absolute.endsWith(API_EXTENSION)
        ? extractApiMessages(source, name)
        : extractScriptMessages(source, name);
    for (const diagnostic of result.diagnostics) {
      if (diagnostic.code === CONFLICT) diagnostics.push({ file, diagnostic });
      if (diagnostic.code === UNEXTRACTABLE) {
        diagnostics.push({ file, diagnostic });
        broken.add(name);
      }
    }
    for (const message of result.value) {
      found.push({
        file,
        message,
        extracted: {
          context: message.context,
          key: message.key,
          source: message.source,
          holes: Object.fromEntries(message.holes.map((h) => [h.name, source.slice(h.expr.start, h.expr.end)])),
          // The file and not the line: a line moves with every edit above it, and a catalog
          // rewritten for that is a merge conflict nobody asked for.
          where: name,
          at: message.at,
        },
      });
    }
  }
  return found;
}

/** What the binary prints for one locale. */
function summarize(locale: string, previous: Catalog, merged: Catalog): LocaleSummary {
  let total = 0;
  let added = 0;
  let review = 0;
  let missing = 0;
  for (const [context, entries] of Object.entries(merged)) {
    for (const [key, entry] of Object.entries(entries)) {
      total += 1;
      if (previous[context]?.[key] === undefined) added += 1;
      if (entry.review !== undefined) review += 1;
      if (isMissing(entry.translation)) missing += 1;
    }
  }
  return { locale, total, added, review, missing };
}

/**
 * `FUD1022` for each message with no translation in `locale`, and `FUD1024` for each whose
 * translation is not one: invalid ICU, or holes and tags other than the original's. Once per
 * message, on its first occurrence — the one the catalog's `where` names.
 */
function report(locale: string, catalog: Catalog, found: readonly Found[]): PlanDiagnostic[] {
  const out: PlanDiagnostic[] = [];
  const said = new Set<string>();
  for (const { file, message } of found) {
    const id = `${message.context}\0${message.key}`;
    if (said.has(id)) continue;
    said.add(id);
    // Every extracted message is in the merged catalog: the merge is what put it there.
    const translation = catalog[message.context]![message.key]!.translation;
    if (isMissing(translation)) {
      out.push({ file, diagnostic: FUD1022({ span: message.span, locale }) });
      continue;
    }
    const reason = problemOf(message.source, translation, locale);
    if (reason !== undefined) out.push({ file, diagnostic: FUD1024({ span: message.span, locale, reason }) });
  }
  return out;
}

/** An empty translation is one nobody wrote yet, here as in the pipeline (§4.10). */
function isMissing(translation: string | undefined): translation is undefined {
  return translation === undefined || translation === '';
}

/** Why `translation` cannot stand for `source` in `locale`, or `undefined` when it can. */
function problemOf(source: string, translation: string, locale: string): string | undefined {
  const compiled = compileMessage(translation, locale);
  const broken = compiled.diagnostics[0];
  if (broken !== undefined) return broken.message;
  const want = shapeOf(compileMessage(source, locale).value);
  const got = shapeOf(compiled.value);
  if (JSON.stringify(got) === JSON.stringify(want)) return undefined;
  return `it has ${describe(got)} where the original has ${describe(want)}`;
}

function describe(shape: MessageShape): string {
  const parts = [...shape.holes.map((h) => `{${h}}`), ...shape.tags.map((t) => `<${t}>`)];
  return parts.length === 0 ? 'no holes or tags' : parts.join(', ');
}
