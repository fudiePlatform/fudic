/**
 * The `.fud` → module transform (SDD-19 §4.6, the core of the Vite `transform` hook).
 * Resolves the component graph and emits the module with `.fud` import specifiers so
 * Vite owns the module-graph resolution (a page's / component's sibling imports
 * become real edges Vite bundles, hashes and tree-shakes). The compiler emits text;
 * this only picks the right emitter for a page vs a component entry.
 *
 * Source maps (§4.6): the emit anchors each verbatim source slice (interpolation,
 * control-flow headers) to its `.fud` offset; `SourceMapBuilder` (SDD-13) turns those
 * output↔source pairs into a Source Map v3, so a runtime error in the served JS
 * navigates back to the `.fud`. Vite chains this map through the rest of its pipeline.
 *
 * Asset linking (§4.5): `linkAssets` makes the emit rewrite static relative asset URLs
 * (`src`/`poster`/`<link href>`, CSS `url(…)`) into ES imports, which Vite then
 * resolves, hashes and emits — the plugin is the linker, Vite owns the asset pipeline.
 */

import { existsSync, readFileSync } from 'node:fs';
import type { CspNeed } from '@fudic/config';
import { dirname, relative, resolve } from 'node:path';
import { assetFile, assetSheetFrom, assetUrlFrom, type LinkedAssets } from './linked-assets.js';
import {
  resolveDocument,
  allComponents,
  apiDiagnostics,
  contractDiagnostics,
  injectionDiagnostics,
  entryComponent,
  emitComponentModuleMapped,
  emitComponentClientModuleMapped,
  emitComponentIocModule,
  emitLayoutModuleMapped,
  emitRouteModuleMapped,
  emitRouteClientModuleMapped,
  SourceMapBuilder,
  LineMap,
  remapDiagnostics,
  inlineRuntimeMarker,
  adoptedStylesOf,
  guideAdoptionDiagnostics,
  ownStyleCss,
  headingDiagnostics,
  graphIconProps,
  iconDiagnostics,
  shadowSurface,
  type Diagnostic,
  type GuidePiece,
  type GuideSheet,
  type EarlyHint,
  type ElementNode,
  type DocumentGraph,
  type OffsetMap,
  type ResolveIo,
  type ResolvedComponent,
  type ResolvedLayout,
  type EmitOutput,
  type ProjectStyle,
  type SourceMapV3,
  type LocaleCompile,
} from '@fudic/compiler';
import { FUD0170, FUD0744 } from '@fudic/diagnostics';
import type { GuideIcon } from '@fudic/resolve';
import { echoes } from '@fudic/typecheck/problems';
import { sheetModule, snippetModule } from './snippet-modules.js';

/** `emitted` minus the JS syntax errors (`FUD0170`) that meet an error the parse already gave. */
function withoutSyntaxEchoes(emitted: readonly Diagnostic[], parsed: readonly Diagnostic[]): Diagnostic[] {
  const spoken = parsed.filter((d) => d.severity === 'error').map((d) => d.span);
  return emitted.filter((d) => d.code !== SYNTAX_ERROR || !echoes(d.span, spoken));
}

/** Oxc's syntax error, the one voice the emit repeats about what the parse rejected. */
const SYNTAX_ERROR = FUD0170({ span: { start: 0, end: 0 }, detail: '' }).code;

/** The extension the emitted imports point at, so Vite resolves the `.fud` graph. */
const IMPORT_EXT = '.fud';

export interface TransformResult {
  readonly code: string;
  readonly map: SourceMapV3;
  /** Linkable asset specifiers that did not resolve to a file (reported as FUD0363). */
  readonly missingAssets: readonly string[];
  /**
   * The document asks to carry the runtime inside the page (`fudic:runtime?inline`), and
   * where it says so — in this file or in a layout of its chain (SDD-45 §3.6).
   *
   * A FACT and not a diagnostic, for the same reason `missingAssets` is one: whether it is
   * allowed depends on the security policy the application ships, which the compiler has
   * never seen and this module has no business deciding either. The plugin holds the policy
   * and raises `FUD0803`.
   */
  readonly inlineRuntime?: { readonly file: string; readonly offset: number };
  /**
   * Graph-level diagnostics from following the layout chain (SDD-21: FUD0422 cycle,
   * FUD0423/FUD0435 the target is not a layout, FUD0429 orphan section). They concern the
   * relation between two files, so only the resolver can see them. Plus the emit's own
   * (BUG-13): the syntax errors of a `@code` that Oxc could not parse.
   */
  readonly diagnostics: readonly Diagnostic[];
  /**
   * Files this module's content depends on that Vite cannot see from its imports.
   *
   * A `<link rel="snippet">` names a `.fud` whose markup ends up INSIDE this module (SDD-29
   * §4.10), and the emitted code imports nothing from it — so without telling the watcher,
   * editing a snippet would rebuild nothing.
   */
  readonly watchFiles?: readonly string[];
  /**
   * What the page needs before its body, from its own document (SDD-70 §3.10): the copies of the
   * sheets its head links. Present for a page or a route; the plugin adds the runtime.
   */
  readonly hints?: readonly EarlyHint[];
  /** What the page puts in a document that its CSP has to let in (SDD-84 §3.4), from the emit. */
  readonly needs: readonly CspNeed[];
}

/** A POSIX, explicitly-relative specifier from `fromDir` to `target` (`./x.fud`, `../y/x.fud`). */
export function relativeSpecifier(fromDir: string, target: string): string {
  const rel = relative(fromDir, target).replace(/\\/gu, '/');
  return rel.startsWith('.') ? rel : `./${rel}`;
}

/**
 * Build a Source Map v3 for one emitted module from the emit's output↔source anchors.
 *
 * The map embeds the `.fud` whole in `sourcesContent`: it holds no server code since the
 * server lives in its `.fudapi` and `src/server` (SDD-60 §1), so there is nothing to blank.
 *
 * And the map is against the `.fud` AS IT IS ON DISK.
 *
 * `out.mappings` speak in offsets of the source the emit was given, which since SDD-29 is the
 * expanded text and not the file: a `@render` puts markup from another file in the middle of
 * it. `entryOffset` sends each one back to a position of this file — its own when the text is
 * the author's, and the `@render` that pulled it in when it is not — so the one `sources`
 * entry a module's map has (SDD-13 §4.3) stays truthful.
 */
function buildMap(id: string, source: string, out: EmitOutput, map: OffsetMap): SourceMapV3 {
  const file = id.replace(/\\/gu, '/');
  const builder = new SourceMapBuilder({
    file,
    source: file,
    sourceContent: source,
    sourceLineMap: new LineMap(source),
    generatedLineMap: new LineMap(out.code),
  });
  for (const m of out.mappings) {
    builder.addMapping(m.generatedOffset, map.entryOffset(m.sourceOffset), m.name);
  }
  return builder.build();
}

/**
 * The map of a snippet's server function (SDD-95 §4.7): against the file of the snippet, where
 * its body is written, and not against the page that compiled it. The mappings speak in offsets
 * of the page's expanded text, and `origin` sends each one to the file it was copied from; what
 * the compiler wrote itself, and what came from another file, maps to nothing.
 */
export function snippetMap(code: string, mappings: EmitOutput['mappings'], map: Pick<OffsetMap, 'origin'>, entry: string): SourceMapV3 | undefined {
  // A hole of the body starts where an argument was written, and an argument is the CALLER's
  // text; what the expansion wrote just before it — the `(` or the `@` around it, or the
  // snippet's own `@(` — is anchored at the place the snippet reads that parameter. So a
  // mapping that lands in the page that compiled is asked one character earlier.
  const origins = mappings.map((m) => {
    const own = map.origin(m.sourceOffset);
    if (own?.file !== entry) return { m, origin: own };
    const before = map.origin(m.sourceOffset - 1);
    return { m, origin: before?.file === entry ? own : before };
  });
  const counts = new Map<string, number>();
  for (const { origin } of origins) {
    if (origin !== undefined && origin.file !== entry) counts.set(origin.file, (counts.get(origin.file) ?? 0) + 1);
  }
  const file = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (file === undefined) return undefined;
  const source = readFileSync(file, 'utf8');
  const label = file.replace(/\\/gu, '/');
  const builder = new SourceMapBuilder({
    file: label,
    source: label,
    sourceContent: source,
    sourceLineMap: new LineMap(source),
    generatedLineMap: new LineMap(code),
  });
  for (const { m, origin } of origins) {
    if (origin?.file === file) builder.addMapping(m.generatedOffset, origin.offset, m.name);
  }
  return builder.build();
}

/**
 * The project's stylesheets, already read (SDD-42 §3.2), asked for BY FILE (SDD-43 §4.6).
 *
 * It travels through every emit path of the build — the host transform, the client chunk,
 * the edge pass and the link pass — because the three ways of rendering a route have to
 * produce the same document, and a sheet missing from one of them is exactly the kind of
 * difference nobody sees until a page renders unstyled in one shape only.
 *
 * By file and no longer one list, because a document can compose components from several
 * packages and each adopts the chain of the package that defines it. A build with no
 * libraries answers the same list for every file, which is SDD-42 exactly as it was.
 */
export interface ProjectStyles {
  /** The sheets a component defined in `file` adopts, cascade order, root of the chain first. */
  chainFor(file: string): readonly HostStyle[];
  /** The sheets a component defined in `file` may choose by name on its root template. */
  choosableFor(file: string): ReadonlyMap<string, HostStyle>;
  /** The style guides of the chain of `file`, root first, as the entry `file` sees them. */
  guidesFor(file: string): readonly GuideSheet[];
  /** The icon of the nearest guide of the chain of `file`, relative to `file`. */
  iconFor(file: string): string | undefined;
  /** The pieces of the guides a component defined in `file` may adopt, root of the chain first. */
  piecesFor(file: string): readonly GuidePiece[];
  /** The icons of the guide the package of `file` has, by name. */
  iconsFor(file: string): ReadonlyMap<string, GuideIcon>;
}

/**
 * A project sheet as the host holds it: the emit's sheet plus the absolute path it was read
 * from, which every entry turns into its own relative `spec` so the sheet's `url()` resolve
 * from the sheet's file. Every project sheet and every piece of a guide is one.
 */
export interface HostStyle extends ProjectStyle {
  readonly file: string;
}

/** The sheet as the entry at `entryPath` hands it to the emit: its file, relative to the entry. */
function forEntry(sheet: HostStyle, entryPath: string): ProjectStyle {
  const rel = relative(dirname(entryPath), sheet.file).replace(/\\/gu, '/');
  return { specifier: sheet.specifier, css: sheet.css, spec: rel.startsWith('..') ? rel : `./${rel}` };
}

/** A build with no style guide at all: the standalone emit, and every pre-SDD-42 project. */
export const NO_STYLES: ProjectStyles = {
  chainFor: () => [],
  choosableFor: () => new Map(),
  guidesFor: () => [],
  iconFor: () => undefined,
  piecesFor: () => [],
  iconsFor: () => new Map(),
};

/**
 * The sheets ONE component adopts from the project side, in cascade order: the chain's global
 * sheets, then the ones its root template names, in the order it names them. A name the
 * project does not declare is left out here and reported by `adoptDiagnostics`.
 */
function projectSheetsOf(component: ResolvedComponent, styles: ProjectStyles): readonly HostStyle[] {
  const global = styles.chainFor(component.path);
  const names = adoptedStylesOf(component.doc.template).names;
  if (names.length === 0) return global;
  const choosable = styles.choosableFor(component.path);
  const chosen = names.flatMap(({ name }) => {
    const sheet = choosable.get(name);
    return sheet === undefined ? [] : [sheet];
  });
  return [...global, ...chosen];
}

/**
 * `FUD0744` over the entry, when it is a component: every name its root template chooses that
 * its project's `styles` does not declare. Only the entry's, so each mistake is reported once —
 * by the transform of the file that holds it, whatever pages compose it.
 */
function adoptDiagnostics(graph: DocumentGraph, styles: ProjectStyles): readonly Diagnostic[] {
  const own = entryComponent(graph);
  if (own === undefined) return [];
  const choosable = styles.choosableFor(own.path);
  return [
    ...adoptedStylesOf(own.doc.template)
      .names.filter(({ name }) => !choosable.has(name))
      .map(({ name, span }) => FUD0744({ span, name, choosable: [...choosable.keys()] })),
    // `FUD1440`/`FUD1441`: the guide's pieces it needs and does not adopt, and the reverse.
    ...guideAdoptionDiagnostics(
      own.doc.template,
      styles.piecesFor(own.path),
      shadowSurface(graph, own.tag),
      graph.entryMap,
      // What it paints itself does not lack a piece (SDD-89 §3.9).
      ownStyleCss(own.doc.head, graph.entrySource),
    ),
    // `FUD1445`: a heading in its shadow root, whose level the page cannot choose.
    ...headingDiagnostics(own.doc.template, own.doc.snippets, { map: graph.entryMap, entry: own.path }),
  ];
}

/**
 * What the emit is told about project sheets for ONE document: the sheets to hoist, and
 * which of them each component adopts.
 *
 * The hoisted list is the UNION over the document — the entry's own chain plus every
 * component's — in first-seen order, which is a cascade order because every chain is itself
 * ordered from the root of its dependencies to the leaf, and a chain always carries its
 * ancestors. Hoisting the whole build instead would put a library's sheet in the head of
 * every page that composes nothing from it.
 *
 * Both options are OMITTED when the union is empty, rather than passed as empties: an absent
 * option is what the standalone emit and every pre-SDD-42 project look like, and the emit's
 * own default is what keeps their output byte for byte the same.
 */
function styleOptions(
  graph: DocumentGraph,
  styles: ProjectStyles,
): { projectStyles?: readonly ProjectStyle[]; styleChains?: ReadonlyMap<string, readonly string[]> } {
  const hoisted: ProjectStyle[] = [];
  const seen = new Set<string>();
  const hoist = (sheets: readonly HostStyle[]): void => {
    for (const sheet of sheets) {
      if (seen.has(sheet.specifier)) continue;
      seen.add(sheet.specifier);
      hoisted.push(forEntry(sheet, graph.entryPath));
    }
  };

  // The entry first: a page defines no component of its own, and its project's guide is
  // still the one its head hoists — which is what a project whose components all come from
  // a library looks like.
  hoist(styles.chainFor(graph.entryPath));
  const chains = new Map<string, readonly string[]>();
  // The entry too, when it is a component: its client chunk hydrates its own root, and with
  // `css: "link"` that root opens with the `<link>`s of ITS list — the sheets it chooses by
  // name included — which the chunk has to count to step over them (SDD-73 §3.5). The emit
  // reads a component entry's list for nothing else, so `inline` does not change.
  const own = entryComponent(graph);
  for (const component of own === undefined ? allComponents(graph) : [own, ...allComponents(graph)]) {
    const chain = projectSheetsOf(component, styles);
    chains.set(component.tag, chain.map((sheet) => sheet.specifier));
    hoist(chain);
  }
  return hoisted.length === 0 ? {} : { projectStyles: hoisted, styleChains: chains };
}

/** Every file the guides of an entry read, as absolute paths. */
function guideFiles(id: string, guides: readonly GuideSheet[]): readonly string[] {
  return guides.flatMap((g) => g.sheet.files.map((f) => resolve(dirname(id), f)));
}

/** `guides`, `icon` and `icons` for one entry, each omitted when its chain has none. */
function guideOptions(
  id: string,
  styles: ProjectStyles,
): { guides?: readonly GuideSheet[]; icon?: string; icons?: ReadonlyMap<string, GuideIcon> } {
  const guides = styles.guidesFor(id);
  const icon = styles.iconFor(id);
  const icons = styles.iconsFor(id);
  return {
    ...(guides.length === 0 ? {} : { guides }),
    ...(icon === undefined ? {} : { icon }),
    ...(icons.size === 0 ? {} : { icons }),
  };
}

/** The emit options for one `.fud`: asset linking and the injected specifiers. */
function emitOptionsFor(
  id: string,
  graph: DocumentGraph,
  routeName: string | undefined,
  styles: ProjectStyles,
  assets: LinkedAssets | undefined,
  i18n?: LocaleCompile,
  sourceLabel?: SourceLabel,
): Parameters<typeof emitRouteModuleMapped>[1] {
  // A linkable asset exists when it resolves to a real file next to the `.fud` (§6.13) —
  // or, for a root-absolute `/logo.svg`, when the project's public directory holds it.
  // Without a registry there is nothing to ask, and a root-absolute URL is waved through
  // rather than reported: it may well be served by something that is not this build.
  const baseDir = dirname(id);
  return {
    importExt: IMPORT_EXT,
    linkAssets: true,
    // Each server function of a snippet, a module named by its content (SDD-95 §3.3).
    snippetModule: (code: string, mappings: EmitOutput['mappings']): string => snippetModule(code, snippetMap(code, mappings, graph.entryMap, graph.entryPath)),
    // And each sheet a page writes whole, a module named by its content (SDD-95 §3.4).
    sheetModule,
    assetExists: (spec: string): boolean =>
      spec.startsWith('/')
        ? assets === undefined || assets.publicFile(spec) !== undefined
        : existsSync(assetFile(baseDir, spec)),
    // And its URL is the host's to decide, once for the whole build (BUG-40). Absent only
    // for a caller that has no registry — then the emit falls back to an import, which is
    // the pre-BUG-40 behaviour and what the standalone emit does.
    ...(assets === undefined ? {} : { assetUrl: assetUrlFrom(assets, baseDir) }),
    // And every page gets only the CSS it uses (SDD-49): the same registry names each pruned
    // copy by its content, so the host, the SW pass, the edge pass and dev write one URL.
    ...(assets === undefined
      ? {}
      : { pruneStyles: true, assetSheet: assetSheetFrom(assets, baseDir), iconSprite: (svg: string) => assets.sprite(svg) }),
    // And with `css: "link"`, every sheet of the page is a file the same registry names
    // (SDD-73 §3.5): the head's `<style>`, an `?inline` sheet, each component's.
    ...(assets?.linkCss === true
      ? { componentSheet: (name: string, css: string): string => assets.namedSheet(name, css) }
      : {}),
    // The bytes of a resource the author asked to embed (SDD-45 §3.6). Read here because
    // reading a file is the host's, and read at emit time and not before: `?inline` is rare,
    // and a project's assets are not something to load into memory on the chance one of them
    // is asked for. A file that cannot be read stays a URL, exactly as a missing one does.
    assetText: (spec: string): string | null => {
      const file = spec.startsWith('/') ? assets?.publicFile(spec) : assetFile(baseDir, spec);
      if (file === undefined) return null;
      try {
        return readFileSync(file, 'utf8');
      } catch {
        // Unreadable is the same answer as absent, and the reference the author wrote is
        // what comes out. The missing-asset path (FUD0363) already reports the typo.
        return null;
      }
    },
    // The compiler is filesystem-free and would emit the sibling default `./<tag>.fud`;
    // here the real path is known, so a component may live outside the importer's
    // directory (`components/app-card.fud` linked from `routes/blog/index.fud`).
    componentSpecifier: (component: ResolvedComponent): string =>
      relativeSpecifier(baseDir, component.path),
    // Same seam for the layout chain (SDD-21 §3.4), so `layouts/` may live anywhere.
    layoutSpecifier: (layout: ResolvedLayout): string =>
      relativeSpecifier(baseDir, layout.path),
    // And the same seam for the route's own name (SDD-39 §4.7): the compiler holds one file
    // and has never heard of a URL pattern. Absent for anything that is not a built route,
    // and then the page publishes no `fud-route` block and claims no id.
    ...(routeName === undefined ? {} : { routeName }),
    // The project sheets this document hoists, and which of them each component adopts.
    ...styleOptions(graph, styles),
    // The style guides of the entry's chain, and the icon of the nearest one.
    ...guideOptions(id, styles),
    // The locale this module is compiled for (SDD-58), when it is compiled for one.
    ...(i18n === undefined ? {} : { i18n }),
    // Where each element was written, when the host asks for it (SDD-64).
    ...(sourceLabel === undefined ? {} : { sourceLocations: sourceLocator(sourceLabel) }),
  };
}

/** The name a file is stamped with in `data-fud-src`: relative to the project root, with '/'. */
export type SourceLabel = (file: string) => string;

/**
 * `<file>:<line>:<column>` of a place, 1-based, the file named by `label`. Each file is read once
 * per module: its elements are stamped one by one, and a snippet's file is not the module's.
 */
function sourceLocator(label: SourceLabel): (file: string, offset: number) => string {
  const lines = new Map<string, LineMap>();
  return (file, offset) => {
    let map = lines.get(file);
    if (map === undefined) {
      // The compiler has just read it to compile this module: it is there.
      map = new LineMap(readFileSync(file, 'utf8'));
      lines.set(file, map);
    }
    const at = map.positionAt(offset);
    return `${label(file)}:${at.line + 1}:${at.character + 1}`;
  };
}

/**
 * What this page kept of each sheet it receives, recorded for the whole build (SDD-49 §4.9),
 * and the files behind those sheets.
 *
 * A linked sheet is named by its file and a project sheet by its `fudic.json` entry — the two
 * places an author goes to delete one.
 */
function recordSheets(id: string, out: EmitOutput, assets: LinkedAssets): readonly string[] {
  const watched: string[] = [];
  const fileOf = (spec: string): string => resolve(dirname(id), spec.split('?')[0]!);
  for (const use of out.sheets ?? []) {
    if (!('spec' in use)) {
      assets.recordSheet(`fudic.json "${use.specifier}"`, use.css !== '');
      continue;
    }
    // The sheet the `<link>` names, and every file its `@import`s flattened in: each one is
    // an input of this page, and each one can be dead CSS on its own (SDD-49 §4.11).
    const root = fileOf(use.spec);
    const contributing = new Set(use.contributing);
    for (const [i, spec] of use.files.entries()) {
      const file = fileOf(spec);
      watched.push(file);
      const diagnostics = use.diagnostics.filter((d) => d.file === spec).map((d) => d.diagnostic);
      const used = file === root ? use.css !== '' : contributing.has(spec);
      // `sites` runs parallel to `files`; `at` is a `.fud` path or a spec, and `resolve`
      // leaves the former as it is.
      const site = use.sites[i]!;
      assets.recordSheet(file, used, diagnostics, { file: fileOf(site.at), span: site.span });
    }
  }
  return watched;
}

/** Transform one `.fud` file into its ES module, or `null` when `id` is not a `.fud`. */
/**
 * Where this render asks for the inline form: the entry's own head, or its layout's.
 *
 * The LAYOUT is where it usually is, and that is why the question is asked over the resolved
 * graph rather than over one file: the marker belongs to whoever owns the `<head>`, and for
 * a route that is the layout it links. The first one found is enough — what the plugin does
 * with it is refuse the pairing, and a second line in the same project is the same refusal.
 */
function inlineRuntimeOf(
  id: string,
  graph: DocumentGraph,
): { readonly inlineRuntime: { readonly file: string; readonly offset: number } } | null {
  const heads: readonly { readonly file: string; readonly head: ElementNode }[] = [
    ...('head' in graph.entry ? [{ file: id, head: graph.entry.head }] : []),
    ...graph.layouts.map((layout) => ({ file: layout.path, head: layout.doc.head })),
  ];
  for (const { file, head } of heads) {
    const span = inlineRuntimeMarker(head);
    if (span !== null) return { inlineRuntime: { file, offset: span.start } };
  }
  return null;
}

export function transformFud(
  id: string,
  io: ResolveIo,
  routeName?: string,
  styles: ProjectStyles = NO_STYLES,
  assets?: LinkedAssets,
  i18n?: LocaleCompile,
  sourceLabel?: SourceLabel,
  anyIcon = false,
): TransformResult | null {
  if (!id.endsWith('.fud')) {
    return null;
  }
  // `resolveDocument` is `resolveComponents` plus the layout chain: for a page or a
  // component the chain is empty and the graph is the same one the emit always saw.
  const resolved = resolveDocument(id, io);
  const graph = resolved.value;
  const origin = graph.entryOrigin;
  const options = { ...emitOptionsFor(id, graph, routeName, styles, assets, i18n, sourceLabel), ...(anyIcon ? { anyIcon } : {}) };
  const out = emitFor(id, graph, options);
  const sheetFiles = assets === undefined ? [] : recordSheets(id, out, assets);
  return {
    code: out.code,
    ...(inlineRuntimeOf(id, graph) ?? {}),
    map: buildMap(id, origin.source, out, graph.entryMap),
    missingAssets: out.missingAssets,
    needs: out.needs,
    ...(out.hints === undefined ? {} : { hints: out.hints }),
    // The sheets this page was pruned against are inputs of this module too: an edit to one
    // has to prune the page again on the next navigation (SDD-49 §4.8).
    // And so are the style guides it links, every file they import: editing a piece repaints.
    watchFiles: [...graph.snippetFiles, ...sheetFiles, ...guideFiles(id, styles.guidesFor(id))],
    // The emit's own: a `@code` whose JS does not parse (BUG-13 §5.3). Without them the
    // module still gets written — degraded — and the build only trips later, in the
    // prerender, on an identifier the emit never declared.
    //
    // Plus the rules only a caller that RESOLVED the graph can ask (`contractDiagnostics`):
    // the form of every crossing, a `<script>` body, a component link nobody uses.
    // And the injection contract (SDD-38 §6.21): an `inject` of a class no module enrols and
    // no component owns. It is the build's for the same reason, plus one of its own — it
    // READS the neighbouring module, which only whoever holds the I/O can do.
    //
    // All of them pass through the expansion's table on the way out (SDD-29 §5): everything
    // after the expansion speaks in offsets of the text the compiler made, and a host reports
    // against files the author can open.
    diagnostics: remapDiagnostics(
      [
        ...resolved.diagnostics,
        // One voice: a JS syntax error over a stretch the parse already rejected (an unclosed
        // string of `@( … )` is `FUD0003`) is the parse's to say, as in the editor.
        ...withoutSyntaxEchoes(out.diagnostics, resolved.diagnostics),
        ...contractDiagnostics(graph),
        // What the linked `.fudapi` say about the file (SDD-60 §3.14): names given twice, `form:=`.
        ...apiDiagnostics(graph),
        ...injectionDiagnostics(graph, io),
        ...adoptDiagnostics(graph, styles),
        // `FUD1640`/`FUD1642`: an icon nobody can read from the code, or that there is not.
        ...iconDiagnostics(graph.entrySource, graph.entry, graphIconProps(graph), [...styles.iconsFor(id).keys()]),
      ],
      graph.entryMap,
      id,
    ),
  };
}

/**
 * Transform one `.fud` into its CLIENT chunk (SDD-15 §6.8, SDD-39 §3.5) — the `?client` id.
 *
 * A component's chunk is its `static c($props)` and its `define`; a ROUTE's is a default
 * export that adopts the composed page from the `<body>`. Both are bundler INPUT and carry
 * the `@code` verbatim, TypeScript included; stripping types is the caller's job.
 *
 * `null` for a LAYOUT, whose markup is static in this version (SDD-39 §7), and for a route
 * with no client half — which is the base case and the reason a level-1 page costs nothing.
 */
export function transformFudClient(
  id: string,
  io: ResolveIo,
  styles: ProjectStyles = NO_STYLES,
  assets?: LinkedAssets,
  sourceLabel?: SourceLabel,
): TransformResult | null {
  if (!id.endsWith('.fud')) {
    return null;
  }
  const resolved = resolveDocument(id, io);
  const graph = resolved.value;
  const entry = graph.entry;
  if (entry.type === 'route-document') {
    return routeClientResult(id, graph, styles, resolved.diagnostics, assets, sourceLabel);
  }
  if (entry.type !== 'component-document') {
    return null;
  }
  // `entryComponent` and not a literal of the same fields: `ExtractedCode` is memoized on
  // the object, so a second one would be a second Oxc invocation for one file.
  const comp = entryComponent(graph)!;
  const out = emitComponentClientModuleMapped(
    graph,
    comp,
    emitOptionsFor(id, graph, undefined, styles, assets, undefined, sourceLabel),
  );
  return {
    code: out.code,
    map: buildMap(id, graph.entryOrigin.source, out, graph.entryMap),
    missingAssets: out.missingAssets,
    needs: out.needs,
    // The emit's own: a `@code` whose JS does not parse (BUG-13 §5.3). Without them the
    // module still gets written — degraded — and the build only trips later, in the
    // prerender, on an identifier the emit never declared. Remapped like the module's, so
    // the build reports them at a place in a file the author can open (SDD-35 §4.4).
    diagnostics: remapDiagnostics([...resolved.diagnostics, ...out.diagnostics], graph.entryMap, id),
  };
}

/** The client chunk of a route, or `null` when it has no client half at all (SDD-39 §3.1). */
function routeClientResult(
  id: string,
  graph: DocumentGraph,
  styles: ProjectStyles,
  graphDiagnostics: readonly Diagnostic[],
  assets: LinkedAssets | undefined,
  sourceLabel: SourceLabel | undefined,
): TransformResult | null {
  const out = emitRouteClientModuleMapped(graph, emitOptionsFor(id, graph, undefined, styles, assets, undefined, sourceLabel));
  if (out === null) {
    return null;
  }
  return {
    code: out.code,
    map: buildMap(id, graph.entryOrigin.source, out, graph.entryMap),
    missingAssets: out.missingAssets,
    needs: out.needs,
    diagnostics: remapDiagnostics([...graphDiagnostics, ...out.diagnostics], graph.entryMap, id),
  };
}

/**
 * The IoC module of one component (SDD-38 §4.5) — the `?ioc` id — or `null` when the
 * component registers nothing the browser runs.
 *
 * It exists because a provider cannot live inside the component that declares it: writing a
 * provider promotes nothing, so its owner may be N1, with no chunk at all. The factory lives
 * here instead, in a module fetched only when a page publishes a map naming this tag.
 */
export function transformFudIoc(id: string, io: ResolveIo): IocResult | null {
  if (!id.endsWith('.fud')) {
    return null;
  }
  const resolved = resolveDocument(id, io);
  const graph = resolved.value;
  if (graph.entry.type !== 'component-document') {
    return null;
  }
  const code = emitComponentIocModule(entryComponent(graph)!);
  if (code === null) {
    return null;
  }
  // No map: every line of this module is a statement copied verbatim from the `@code` it
  // came from, and the offsets that would anchor it are the ones `?client` already publishes
  // for the same file.
  return { code, diagnostics: resolved.diagnostics };
}

/** What the IoC transform hands back: text and what the graph had to say. No map. */
export interface IocResult {
  readonly code: string;
  readonly diagnostics: readonly Diagnostic[];
}

/** Pick the emitter for the entry's role (SDD-21 §4.7). */
function emitFor(
  id: string,
  graph: DocumentGraph,
  emitOptions: Parameters<typeof emitRouteModuleMapped>[1],
): EmitOutput {
  const entry = graph.entry;
  switch (entry.type) {
    case 'snippet-document':
      // A file of snippets emits no module (SDD-29 §4.9): it has no host, no shadow root and
      // nothing at runtime. It reaches here at all because it is a `.fud` like any other —
      // a route directory it was dropped into, an editor save, an explicit import — and the
      // honest answer is an empty module rather than a component with no wrapper.
      return { code: '', mappings: [], missingAssets: [], diagnostics: [], needs: [] };
    case 'route-document':
      return emitRouteModuleMapped(graph, emitOptions);
    case 'layout-document': {
      // A layout entry is never in `graph.layouts` — only a ROUTE puts one there — so its
      // `ResolvedLayout` is built here, mirroring the component case.
      const self: ResolvedLayout = {
        path: id,
        source: graph.entrySource,
        doc: entry,
        deps: graph.entryDeps,
      };
      return emitLayoutModuleMapped(graph, self, emitOptions);
    }
    default:
      // A component entry: the resolver does not add the entry itself to the graph, so the
      // compiler builds — and memoizes — its `ResolvedComponent` from the parsed entry.
      return emitComponentModuleMapped(graph, entryComponent(graph)!, emitOptions);
  }
}
