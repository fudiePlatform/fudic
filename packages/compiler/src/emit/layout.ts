/**
 * Layout and route module emit (SDD-21 §4.5).
 *
 * The composition is by ES MODULE, never by text: a route module imports its layout's
 * module and hands it three slots (`head`, `body`, `section`); a nested layout does the
 * same with its parent. That is what keeps every emitted module anchored to exactly ONE
 * `.fud` — `SourceMapBuilder` has a single `sources` entry (SDD-13 §4.3), so a text-level
 * merge would need multi-source maps that do not exist.
 *
 * Two shapes come out of here:
 *
 *   layout (root)   `export function* layout(data, io, route)` — owns the shell: yields the
 *                   doctype + `<html>` + `<head>` first, then builds ONE body tree with the
 *                   route's nodes spliced in at `@RenderBody()`, then serializes it.
 *   layout (nested) the same signature, but instead of the shell it delegates to its parent,
 *                   composing its own head/body/sections around the route's.
 *
 * A route emits `export function* page(data, io)` — the SAME public shape a standalone page
 * has, so SDD-19's `RenderChunk` wrapper, the manifest and `@fudic/transport` never learn
 * that layouts exist.
 */

import type { ElementNode, HtmlContent } from '../html/index.js';
import { cssFormOf, type RouteDocument } from '../document/index.js';
import type { SectionNode } from '../layout/index.js';
import { CodeWriter } from './writer.js';
import { inParts, MarkupEmitter, renderName } from './markup.js';
import { stampOption } from './source-locations.js';
import { AssetLinker } from './assets.js';
import { bridgeIds, entryHalf, formAssociatedTags, hydratableTags, inducedTags, shadowOptions } from './level.js';
import { pageHydratableTags, stillTags } from './page-level.js';
import { childTargets, entryCellSlots } from './state.js';
import { hasDependencyInjection } from './di.js';
import { needsRuntime, routeBlocksOf, writeBodyOpen, writeMapConstants, writeHydrationBlocks } from './maps.js';
import { PieceWriter, StaticTable } from './pieces.js';
import { SnippetTable } from './snippets.js';
import { snippetRegions } from '../expand/index.js';
import type { DocumentGraph, ResolvedLayout } from './resolve.js';
import { pageHintsOf, styledTags, withSheets, type EmitOptions, type EmitOutput } from './module.js';
import { projectAdoptOf, renderProjectStyles } from './project-styles.js';
import { codeOfDocument, templateRootsOf, type Prop } from './oxc-code.js';
import { planControls } from './controls.js';
import { propDefaults, restGroups } from './rest.js';
import { layoutCodeOf, requiredLayoutProps, unresolvedLayoutProps } from './layout-code.js';
import { inlineSink, NO_SIGNALS, TAG_CALL, writeElementAttrs } from './attrs.js';
import { holeSlot } from './compose.js';
import { apiFields, apiImports } from './api-links.js';
import { componentsFill, routeForms, writeFilledForms } from './page-forms.js';
import { guideOf, planPageSheets, type PageSheets } from './page-sheets.js';
import { FUD1644 } from '@fudic/diagnostics';
import type { Diagnostic } from '../types/index.js';
import {
  deliveredSheet,
  headEmbedsAsset,
  joinedSheetsExpr,
  quoteSpecifier,
  sheetKey,
  specifierResolver,
  bodyScriptNeeds,
  writeEntryCode,
  writeEntryImports,
  writeHeadElements,
  writeNonceBinding,
  writeOpenTag,
  writeSharedHead,
  runtimeFormOf,
  runtimeNeeds,
  uniqueNeeds,
} from './parts.js';
import type { CspNeed } from '@fudic/config';

/** The slots object a layout receives, and the `$dom`/parent names its callbacks use. */
const SLOTS = 'route';
const DOM = '$dom';
const PARENT = '$parent';
/** The `PageParts` of a route that goes out in parts (SDD-70). */
const PARTS = '$parts';
/** The layout props of this render, as the module's parameter and as the open tag's sink. */
const PROPS = '$props';
const OPEN = '$open';

/** Default layout specifier: the sibling file, mirroring the component default. */
function layoutSpecifierOf(layout: ResolvedLayout, options: EmitOptions): string {
  const injected = options.layoutSpecifier;
  if (injected !== undefined) return quoteSpecifier(injected(layout));
  const stem = layout.path.replace(/^.*[\\/]/su, '').replace(/\.[^.]+$/u, '');
  return quoteSpecifier(`./${stem}${options.importExt ?? '.mjs'}`);
}

/** The `{ tag, css }` pairs of every component in the graph, deduplicated and ordered. */
function componentPairs(graph: DocumentGraph, styled: ReadonlySet<string>): readonly string[] {
  return [...graph.components.values()]
    .filter((c) => styled.has(c.tag))
    .map((c) => `{ tag: ${renderName(c.tag)}Tag, css: ${renderName(c.tag)}Css }`);
}

/**
 * The layout's own props, destructured at the very top of the module — above its first
 * `yield`, and above every slot that closes over them (§6.5).
 *
 * The same pattern a component writes (`module.ts`), because it is the same declaration: one
 * vocabulary, three roles. A layout with no props writes no line at all.
 */
function writeLayoutProps(w: CodeWriter, props: readonly Prop[]): void {
  if (props.length === 0) return;
  const pattern = [
    ...props.flatMap((p) => (p.rest !== undefined ? [] : [p.name])),
    ...[...restGroups(props).keys()].map((rest) => `...${rest}`),
  ].join(', ');
  // `let` when a default is assigned after the pattern: absent is `null` too (SDD-61 §4.4).
  const defaults = propDefaults(props);
  w.line(`${defaults === '' ? 'const' : 'let'} { ${pattern} } = ${PROPS} ?? {};${defaults === '' ? '' : ` ${defaults}`}`);
}

/** `import` lines for the component renders a markup emitter used, plus the asset imports. */
function writeImports(
  w: CodeWriter,
  used: ReadonlySet<string>,
  specifier: (tag: string) => string,
  linker: AssetLinker,
): void {
  for (const tag of used) w.line(`import { render as ${renderName(tag)} } from ${specifier(tag)};`);
  for (const line of linker.imports()) w.line(line);
}

// ---------------------------------------------------------------------------
// Layout module
// ---------------------------------------------------------------------------

function buildLayoutModule(
  graph: DocumentGraph,
  layout: ResolvedLayout,
  options: EmitOptions,
): { writer: CodeWriter; linker: AssetLinker; diagnostics: readonly Diagnostic[]; needs: readonly CspNeed[] } {
  const ext = options.importExt ?? '.mjs';
  const linker = new AssetLinker(
    options.linkAssets ?? false,
    options.assetExists,
    options.assetUrl,
    options.assetText,
  );
  const doc = layout.doc;
  const source = layout.source;
  // What its `@code` declares, and what is wrong with the rest of it (SDD-40 §3.1, §4.1).
  const code = layoutCodeOf(source, doc);

  // Body codegen: the layout's own markup, with `route.body(…)` spliced in where the
  // author wrote `@RenderBody()` (the MarkupEmitter resolves the directive nodes).
  const statics = new StaticTable();
  const bodyW = new PieceWriter(statics);
  const snippets = new SnippetTable(options.snippetModule);
  const em = new MarkupEmitter({
    source,
    ...stampOption(options, layout.path, layout.path === graph.entryPath ? graph.entryMap : undefined),
    w: bodyW,
    isComponent: (t) => graph.components.has(t),
    linker,
    slots: SLOTS,
    anchors: true,
    snippets: { regions: snippetRegions(doc), table: snippets },
    hydratable: hydratableTags(graph),
    asks: inducedTags(graph),
    formAssociated: formAssociatedTags(graph),
    bridges: bridgeIds(graph),
    shadowOptions: shadowOptions(graph),
    styled: styledTags(graph),
    projectAdopt: projectAdoptOf(options.projectStyles, options.styleChains),
    ...withSheets(graph, options, linker),
  });
  em.emitChildren(doc.body.children);
  // The route closes the body, and the shell ends behind it.
  bodyW.line(`await ${SLOTS}.close($w);`);
  bodyW.html('</body></html>');
  bodyW.flush();

  // Head codegen: the layout's own elements, with the route's contributions injected at
  // `@RenderHead()` — or appended at the end when there is none (FUD0425).
  const headW = new CodeWriter();
  const skip = new Set<HtmlContent>(doc.links);
  if (doc.layoutLink !== undefined) skip.add(doc.layoutLink);
  // Each prunable sheet of this head is the ROUTE's to write (SDD-49 §4.6): the layout is
  // shared and cannot know which page it paints. It asks by key — its depth, always 0 since a
  // layout names no layout (FUD0439), and the sheet's place among the prunable ones.
  let ordinal = 0;
  // With `fudic:css` (SDD-89 §3.6) the page's sheets join one, the route's to write at the
  // marker: pruned, they come back from `route.sheet(key)` as nothing; not pruned, they leave
  // their place here and go to the marker as they are.
  const cssForm = cssFormOf([doc.head]);
  const prunes = options.pruneStyles === true;
  const devJoined = cssForm !== null && !prunes ? joinedSheetsExpr(source, doc.head, linker) : undefined;
  const sheet = prunes
    ? (el: ElementNode): string | null =>
        deliveredSheet(el, linker, options.componentSheet !== undefined || cssForm !== null)
          ? `${SLOTS}.sheet(${JSON.stringify(sheetKey(0, ordinal++))})`
          : null
    : devJoined === undefined
      ? undefined
      : (el: ElementNode): string | null => (devJoined.joined.has(el) ? "''" : null);
  const headNeeds = writeHeadElements(
    source,
    doc.head,
    {
      skip,
      linker,
      ...(doc.renderHead !== undefined ? { injectAt: doc.renderHead as HtmlContent } : {}),
      onInject: () => headW.line(`head += ${SLOTS}.head();`),
      // The marker resolves to a fact of the ROUTE — whether THIS page hydrates — and a
      // layout is shared by many routes, so it asks, exactly as it does for the head
      // contributions (BUG-31 §T1).
      // The FORM goes with the call, and that is the split this marker has always had: the
      // layout says where the runtime goes and how it travels — the two halves of the line
      // the author wrote — and the route says whether there is one (SDD-45 §3.6, BUG-31 §T1).
      // A layout is compiled once and shared, so the answer cannot be baked into the route.
      onRuntime: (form) => headW.line(`head += ${SLOTS}.runtime(${form === 'inline'});`),
      ...(sheet === undefined ? {} : { sheet }),
      onIcons: () => headW.line(`head += ${SLOTS}.icons?.() ?? '';`),
      // The page's one stylesheet is the route's, and the guide goes in it.
      ...(cssForm === null
        ? {}
        : { onCss: () => headW.line(`head += ${SLOTS}.css?.(${devJoined?.expr ?? "''"}) ?? '';`) }),
      // The guide is the route's too: it is pruned for the page, and only the route knows it.
      ...(cssForm === null && ((options.guides?.length ?? 0) > 0 || options.icon !== undefined || (options.icons?.size ?? 0) > 0)
        ? { onGuide: () => headW.line(`head += ${SLOTS}.guide?.() ?? '';`) }
        : {}),
    },
    headW,
  );
  const needs = [...headNeeds, ...(devJoined?.needs ?? []), ...bodyScriptNeeds(doc.body.children)];

  const w = new CodeWriter();
  // Its pieces — a layout has at least its `</body></html>` — its start tags and its escaping.
  w.line("import { statics, startTag, escapeText, escapeAttr } from '@fudic/ssr';");
  writeImports(w, em.used, specifierResolver(graph, options.componentSpecifier, ext), linker);
  for (const line of snippets.imports()) w.line(line);
  // The pieces of `@fudic/i18n` the compiler imports for a language's version: a dynamic link
  // or a plural of the layout's own markup calls them.
  for (const statement of code.i18n) w.line(statement);
  w.line('');
  w.line(statics.declaration());
  snippets.declare(w);

  // The first parameter is the request's writer, which the route's slots write into too. The
  // fourth is the route's container, handed over untouched: a layout owns no container of its
  // own, it only passes the one the route opened to the component hosts its own markup renders
  // (SDD-38 §4.7). The sixth is the layout's own props (SDD-40 §3.4).
  // `async`, always (SDD-70 §4.2): a layout does not know whether the route it wraps sends its
  // body in parts, and a route without `@await` writes the same bytes through it.
  w.line(`export async function layout($w, data, io, route, $ioc, ${PROPS}) {`);
  w.indent();
  writeLayoutProps(w, code.props);
  // Only when this layout embeds something (SDD-45 §3.6): a nonce this head never writes is
  // a binding nobody reads, and the layout's other inline elements are the route's — written
  // into the route's module, where the binding already is.
  if (headEmbedsAsset(doc.head, linker)) writeNonceBinding(w);
  w.line("let head = '';");
  w.appendWriter(headW);
  // The shell's opening tag, interpolated like any other element (§4.4). It used to be
  // `slice(source, doc.html.openSpan)` inside a `JSON.stringify`, so `lang="@culture"` reached
  // the browser as those characters — never a streaming restriction: `data` and the props are
  // resolved here and not a byte has been emitted. No whitespace in the skeleton, as in
  // `module.ts` (BUG-07 §4.2).
  writeOpenTag(w, source, doc.html, linker);
  // The head leaves on its own (SDD-70 §3.9): the browser starts on the stylesheets and the
  // runtime while the body is painted.
  w.line(`$w.raw('<!DOCTYPE html>' + ${OPEN} + '<head>' + head + '</head>');`);
  w.line('$w.flush();');
  w.line(`const $body = startTag('body');`);
  // The `<body>`'s own attributes: `<body data-theme="@theme">`.
  writeElementAttrs(source, doc.body, '$body', w, linker, NO_SIGNALS, inlineSink(w), undefined, TAG_CALL);
  // The route opens the body (SDD-70 §4.2, SDD-95 §4.5): a reactive route claims it, its tag is
  // written, and a route that goes out in parts starts them.
  w.line(`await ${SLOTS}.open($w, $body);`);
  // The layout's markup, the route's body where it says, and the route's close: its JSON blocks
  // hung at the end (SDD-15 §3.3–§3.5), or its last part. The layout is the one file that can say
  // «the body is finished»; the route is the one that knows how it goes out.
  w.appendWriter(bodyW);
  w.dedent();
  w.line('}');
  return { writer: w, linker, diagnostics: code.diagnostics, needs };
}

/** Emit the module of the graph's layout. */
export function emitLayoutModule(
  graph: DocumentGraph,
  layout: ResolvedLayout,
  options: EmitOptions = {},
): string {
  return buildLayoutModule(graph, layout, options).writer.toString();
}

/** As `emitLayoutModule`, plus the output↔source mappings and missing assets. */
export function emitLayoutModuleMapped(
  graph: DocumentGraph,
  layout: ResolvedLayout,
  options: EmitOptions = {},
): EmitOutput {
  const { writer, linker, diagnostics, needs } = buildLayoutModule(graph, layout, options);
  // Its `@code` DOES reach a reader now (SDD-40): it declares the layout's props, and what
  // else it holds is `FUD0700`. Its markup is still static (SDD-39 §7), so there is no
  // client half to split and nothing else comes out of the extraction.
  return {
    code: writer.toString(),
    mappings: writer.mappings(),
    missingAssets: linker.missing(),
    needs: uniqueNeeds(needs),
    diagnostics,
  };
}

// ---------------------------------------------------------------------------
// Route module
// ---------------------------------------------------------------------------

function buildRouteModule(
  graph: DocumentGraph,
  options: EmitOptions,
): {
  writer: CodeWriter;
  linker: AssetLinker;
  diagnostics: readonly Diagnostic[];
  sheets: PageSheets | null;
  needs: readonly CspNeed[];
} {
  const ext = options.importExt ?? '.mjs';
  const linker = new AssetLinker(
    options.linkAssets ?? false,
    options.assetExists,
    options.assetUrl,
    options.assetText,
    options.assetSheet,
    options.sheetModule,
  );
  const route = graph.entry as RouteDocument;
  const source = graph.entrySource;
  const comps = [...graph.components.values()];
  // The route's own `@code`, which until SDD-39 reached nowhere: what the markup reads of it
  // runs on BOTH sides, and the names it declares have to EXIST here, or a `@count()` in the
  // markup is a `ReferenceError` that takes the whole prerender with it (§1.1).
  const code = codeOfDocument(source, route);
  const pageForms = routeForms(graph, code);
  // Every sheet of the page, pruned (SDD-49 §4.6): the route's graph is the one that reaches
  // the whole page, so the route decides — for its own head, for its layout's and for the
  // project's guide. Before the linker's imports are flushed, like the guide below.
  const sheets = planPageSheets(graph, options, linker);
  // The layout's `fudic:css` (SDD-89 §3.6): the page's one stylesheet goes where it says.
  const cssForm = cssFormOf(graph.layouts.map((l) => l.doc.head));
  // Not pruned, the route's own sheets leave their place too and go to the marker as they are.
  const devJoined = cssForm !== null && sheets === null && route.head !== undefined ? joinedSheetsExpr(source, route.head, linker) : undefined;
  // The style guides and the icon, built now for the same reason as the project's sheets.
  const guide = guideOf(graph, options, linker, sheets);
  const { icons } = guide;
  const guideExpr = guide.expr;
  // What this route puts in its page that the CSP has to let in (SDD-84 §3.4), as each writer
  // says: the sheets and the guide, its head contributions, the shared head and its runtime.
  const needs: CspNeed[] = [...guide.needs, ...(sheets?.needs ?? [])];
  // The project's guide (SDD-42), built before anything flushes the linker's imports —
  // compacting a sheet can register one, and a binding imported after the flush is a
  // module that does not parse.
  // With `css: "link"` (SDD-73 §3.5) no sheet travels in the page: no guide, no style modules,
  // no polyfill. Each host names its files instead.
  const linkCss = options.componentSheet !== undefined;
  const projectStylesLine = linkCss
    ? null
    : renderProjectStyles(sheets === null ? options.projectStyles : sheets.projectStyles, linker);
  const projectAdopt = projectAdoptOf(options.projectStyles, options.styleChains);

  const hydratable = pageHydratableTags(graph);
  const formAssociated = formAssociatedTags(graph);
  const bridges = bridgeIds(graph);
  const shadow = shadowOptions(graph);
  // The styled half of the graph (BUG-31 §T4): what wears an adopt marker, what reaches
  // `COMPONENTS`, and — when it is empty — whether the polyfill is emitted at all.
  const styled = styledTags(graph);
  // What the page carries as style modules: the styled half, or nothing when they are files.
  const moduled = linkCss ? new Set<string>() : styled;
  const fileSheets = withSheets(graph, options, linker);
  const isComponent = (t: string): boolean => graph.components.has(t);
  // Whether ANY component the route reaches injects or provides. A route without a single
  // DI call opens no container tree, imports nothing and publishes no map (SDD-38 §5).
  const hasDi = hasDependencyInjection(graph);
  const ioc = hasDi ? '$root' : '$ioc';
  // A route with `@await` goes out in parts (SDD-70 §4.2): its body and its sections cut there.
  const parted = inParts(route);
  const parts = parted ? { parts: PARTS } : {};
  const statics = new StaticTable();
  const bodyW = new PieceWriter(statics);
  const snippetTable = new SnippetTable(options.snippetModule);
  const snippets = { snippets: { regions: snippetRegions(route), table: snippetTable } };
  const stamp = stampOption(options, graph.entryPath, graph.entryMap);
  // The attributes the compiler adds to a bound element — `novalidate`, `aria-describedby`, the id a
  // summary links to, `accept` — painted by the server as on a component: the client chunk of the
  // route ADOPTS this markup and never fabricates it, so what the server leaves out is never there.
  const controls = planControls(source, templateRootsOf(route), {
    isComponent,
    isFormAssociated: (t) => formAssociated.has(t),
    field: apiFields(graph),
  });
  // What each child declares (finding 61): a spread passes the keys the child asks for, so
  // without it `<app-prod ...keyboard>` in a page handed the child nothing.
  const declared = childTargets(graph);
  const em = new MarkupEmitter({
    source,
    ...stamp,
    w: bodyW,
    isComponent,
    linker,
    slots: SLOTS,
    hydratable,
    declared,
    ioc,
    formAssociated,
    bridges,
    shadowOptions: shadow,
    styled,
    projectAdopt,
    controls,
    ...fileSheets,
    ...parts,
    ...snippets,
  });
  // The slots the layout puts each hole in (SDD-48). Known here and not only in the layout:
  // the route builds the nodes, so the route is the one that stamps them — and a route has
  // exactly one layout, which its graph already holds.
  const bodySlot = holeSlot(graph, { kind: 'body' });
  // What follows a hole is the layout's, and may be text (`marker.ts`): the route's chunk says the same.
  if (bodySlot === undefined) em.emitChildren(route.markup, true);
  else em.emitSlotted(route.markup, bodySlot, true);
  em.flush();

  // One `if` arm per declared section; an unknown name renders nothing (decision 85). Its
  // own emitter, because a section builds into the layout's `@RenderSection` point — NOT
  // into the body: sharing the body's emitter would append the section inside the markup.
  const sectionW = new PieceWriter(statics);
  const sectionEm = new MarkupEmitter({
    source,
    ...stamp,
    w: sectionW,
    isComponent,
    linker,
    slots: SLOTS,
    hydratable,
    declared,
    ioc,
    formAssociated,
    bridges,
    shadowOptions: shadow,
    styled,
    projectAdopt,
    controls,
    ...fileSheets,
    ...parts,
    ...snippets,
  });
  for (const section of route.sections as readonly SectionNode[]) {
    if (section.name === '') continue;
    sectionW.line(`if (name === ${JSON.stringify(section.name)}) {`);
    sectionW.indent();
    const slot = holeSlot(graph, { kind: 'section', name: section.name });
    if (slot === undefined) sectionEm.emitChildren(section.children, true);
    else sectionEm.emitSlotted(section.children, slot, true);
    sectionW.dedent();
    sectionW.line('}');
  }
  sectionEm.flush();

  const headW = new CodeWriter();
  if (route.head !== undefined) {
    needs.push(
      ...writeHeadElements(
        source,
        route.head,
        {
          skip: new Set<HtmlContent>(),
          linker,
          ...(sheets !== null
            ? { sheet: sheets.own }
            : devJoined === undefined
              ? {}
              : { sheet: (el: ElementNode) => (devJoined.joined.has(el) ? "''" : null) }),
          // The page's own marker wins over its layout's; this one is written where it stands.
          onIcons: () => {
            if (icons.sprite !== undefined) headW.line(`head += ${JSON.stringify(icons.sprite.preload)};`);
          },
        },
        headW,
      ),
    );
  }
  needs.push(...(devJoined?.needs ?? []));
  needs.push(...bodyScriptNeeds(route.markup));
  for (const section of route.sections as readonly SectionNode[]) needs.push(...bodyScriptNeeds(section.children));
  needs.push(...writeSharedHead(headW, moduled.size > 0, projectStylesLine !== null));


  const w = new CodeWriter();
  const innermost = graph.layouts[0];
  if (innermost !== undefined) {
    w.line(`import { layout } from ${layoutSpecifierOf(innermost, options)};`);
  }
  const blocks = routeBlocksOf(graph, options.routeName);
  // What the page writes with (SDD-95): its pieces, its start tags, the escaping its head
  // composes text with, its JSON blocks, its parts and its container.
  const ssr = [
    ...(statics.empty ? [] : ['statics']),
    // Always: the head's tags with a computed attribute are filled as one too.
    'startTag',
    'escapeText',
    'escapeAttr',
    'jsonScript',
    // The style polyfill, inline in the head of a page that adopts sheets: its one copy is the
    // renderer's (SDD-95 §4.8).
    ...(moduled.size > 0 || projectStylesLine !== null ? ['STYLE_POLYFILL'] : []),
    ...(blocks?.packs === true ? ['packData'] : []),
    ...(parted ? ['PageParts'] : []),
    ...(hasDi ? ['iocRoot', 'publishedSeed'] : []),
  ];
  w.line(`import { ${ssr.join(', ')} } from '@fudic/ssr';`);
  const specifier = specifierResolver(graph, options.componentSpecifier, ext);
  // `tag`/`css` only for the styled ones (BUG-31 §T4); `render` for every component, since
  // the graph renders them all whether or not they have a sheet.
  for (const c of comps) {
    const style = moduled.has(c.tag)
      ? `, tag as ${renderName(c.tag)}Tag, css as ${renderName(c.tag)}Css`
      : '';
    w.line(`import { render as ${renderName(c.tag)}${style} } from ${specifier(c.tag)};`);
  }
  for (const line of linker.imports()) w.line(line);
  // The neutral zone's own imports, hoisted — an `import` is only legal at module scope
  // (decision 33.c). A route imports its form, its store or its data helper exactly as a
  // component does, and both ends of the file need the binding.
  writeEntryImports(w, code);
  for (const line of apiImports(graph)) w.line(line); // what its `.fudapi` give the view (SDD-60 §3.14)
  // A form painted by the page itself, in its body or in a section — the same import a
  // component module adds (BUG-42 §4.6).
  const forms = new Set([...em.forms, ...sectionEm.forms]);
  // The route's answer to the layout's `fudic:runtime` marker (BUG-31 §T1): whether this page
  // hydrates and whether it goes out in parts. The tags themselves are the renderer's, written
  // once (SDD-95 §4.8); which form runs is the layout's argument (SDD-45 §3.6).
  const hydrates = needsRuntime(hydratable, hasDi, blocks !== undefined);
  // A page in parts sends its state as it goes, and has no end to wait for.
  const formsLast = hydrates && !parted && componentsFill(graph);
  const formCalls = [...new Set([...forms, ...pageForms.calls, ...(formsLast ? ['filledForms'] : [])])];
  if (formCalls.length > 0) w.line(`import { ${formCalls.join(', ')} } from '@fudic/forms';`);
  for (const line of pageForms.imports) w.line(line);
  for (const line of snippetTable.imports()) w.line(line);
  w.line('');
  w.line(`const COMPONENTS = [${componentPairs(graph, moduled).join(', ')}];`);
  if (projectStylesLine !== null) w.line(projectStylesLine);
  if (!statics.empty) w.line(statics.declaration());
  snippetTable.declare(w);
  // The maps belong to the ROUTE and not to the layout, and that is not a placement choice:
  // `resolveDocument(route)` reaches the components of the whole chain — the layout's own
  // included — while a layout module is emitted from its own graph and cannot see the
  // route's. One map computed here would be missing half the page.
  // What the page says about its own client half (SDD-39 §4.2, §4.7). `FUD0621` comes out of
  // the same read: a `data` the client reads and no `load` ever filled is knowable here.
  const routeDiagnostics: Diagnostic[] = icons.unfit.map((name) => FUD1644({ span: route.layoutLink.openSpan, name }));
  // The layout contract (SDD-40 §4.7): a prop the chain REQUIRES and this route does not
  // resolve, over the `<link rel="layout">` that declares the relation. The emit is where it
  // belongs and not the semantic pass, for the same reason the emit owns the chain at all —
  // only a caller that resolved the graph sees both files at once. The BUILD reports it; the
  // editor hears the same fact from TypeScript over the projection, and one fact has one voice.
  //
  // A route with no `layout` resolves nothing, which is the very case the diagnostic is for. A
  // `layout` of a linked `.fudapi` is implemented in `src/server`, which this pass never reads:
  // TypeScript checks its return against the layout's props (SDD-60 §4.6). A link the host
  // could not read may be that one, and says nothing either.
  if (!graph.serverApis.some((a) => a.api === undefined || a.api.layout)) {
    routeDiagnostics.push(
      ...unresolvedLayoutProps(requiredLayoutProps(graph.layouts), route.layoutLink.openSpan),
    );
  }
  // The maps carry the route too — its entry in `fud-tree`, and its name in `fud-eager` when
  // it comes up without a gesture — under the name it publishes, never under a tag.
  const maps = writeMapConstants(w, graph, hydratable, blocks?.name);
  // Which of the two the page really carries is its layout's marker: the one this route records.
  needs.push(...runtimeNeeds(hydrates, runtimeFormOf(graph.layouts.map((l) => l.doc.head))));
  w.line('');
  // Same public shape as a standalone page: the composition is invisible downstream.
  // The fourth parameter is what `export function layout(ctx, data)` resolved: the union of
  // what the whole chain declares (§4.8). The route only carries it — it never reads it, and
  // it never goes inside `data`, because what a route paints and what its layout needs are
  // two shapes and mixing them makes the second an accident of the first (§3.3).
  // `async` because its layout is (SDD-70 §4.2); the first parameter is the request's writer.
  w.line(`export async function page($w, data, io, $ioc, ${PROPS}) {`);
  w.indent();
  if (hasDi) w.line('const $root = $ioc ?? iocRoot();');
  // The nonce belongs to the RESPONSE, so it is read here, where `io` is, and closed over
  // by the head slot the layout calls (SDD-20 §4.9).
  writeNonceBinding(w);
  // And the author's own `@code`, BEFORE the slots that read it: every one of them — the
  // head, the body, each section — is a closure over this scope, and the layout calls them
  // from inside `layout(...)`, so a name declared here is in scope for all of them.
  // Its forms first: filled, they are this page's own.
  pageForms.declare(w);
  writeEntryCode(w, code);
  // A callback the page hands a child by reference lives where the server never evaluates it,
  // exactly as a component's does (BUG-24 §4.6), and the server needs only its identity: the
  // body hands it over and the route's state registers it. Stubbed as a component stubs it
  // (finding 8: `chosen is not defined` in the prerender).
  // A route has one: `entryHalf` answers none for a component alone.
  for (const cell of entryCellSlots(graph, entryHalf(graph)!)) {
    if (cell.kind === 'fn') w.line(`const ${cell.name} = () => {}; // inert callback (SSR)`);
  }
  if (parted) w.line(`let ${PARTS};`);
  // Before anything is painted: every component of the page writes its icons with it.
  if (icons.sprite !== undefined) w.line(`$w.sprite(${JSON.stringify(icons.sprite.url)});`);
  w.line('await layout($w, data, io, {');
  w.indent();
  w.line('head() {');
  w.indent();
  w.line("let head = '';");
  w.appendWriter(headW);
  if (hydrates && pageForms.fills && !formsLast) writeFilledForms(w, graph, (block) => `head += ${block}`);
  w.line('return head;');
  w.dedent();
  w.line('},');
  // The style guides and the icon of THIS page, which the layout writes before its sheets.
  if (guideExpr !== null) {
    w.line('guide() {');
    w.indent();
    w.line(`return ${guideExpr};`);
    w.dedent();
    w.line('},');
  }
  // What the layout's `fudic:icons` marker becomes for THIS page: the preload of its sprite.
  if (icons.sprite?.own === false) {
    w.line('icons() {');
    w.indent();
    w.line(`return ${JSON.stringify(icons.sprite.preload)};`);
    w.dedent();
    w.line('},');
  }
  // What the layout's `fudic:css` marker becomes for THIS page (SDD-89 §3.6): its one sheet,
  // pruned and joined; not pruned, the guide, the layout's sheets and its own, each as it is.
  if (cssForm !== null) {
    const css =
      sheets !== null
        ? sheets.css!
        : `${guideExpr ?? "''"} + $layout + ${devJoined?.expr ?? "''"}`;
    w.line(`css($layout) {`);
    w.indent();
    w.line(`return ${css};`);
    w.dedent();
    w.line('},');
  }
  // What the layout's `fudic:runtime` marker becomes for THIS route (BUG-31 §T1). The
  // layout says where the runtime goes; only the route knows whether there is anything to
  // hydrate, because its graph is the one that reaches the whole chain.
  w.line(`runtime($inline) {`);
  w.indent();
  w.line(`return io.head($inline, ${hydrates}, ${parted});`);
  w.dedent();
  w.line('},');
  // Each prunable sheet of the layout's head, as THIS page needs it (SDD-49 §4.6): a `<link>`
  // to the pruned copy, a `<style>`, or nothing. Only with pruning on, which is also the only
  // way the layout writes a call to it.
  if (sheets !== null) {
    w.line('sheet(key) {');
    w.indent();
    w.line('switch (key) {');
    w.indent();
    for (const [key, element] of sheets.layout) w.line(`case ${JSON.stringify(key)}: return ${element};`);
    w.line("default: return '';");
    w.dedent();
    w.line('}');
    w.dedent();
    w.line('},');
  }
  // The four slots the layout awaits (SDD-70 §4.2): `async` only for a route with `@await`, which
  // sends its parts from inside them.
  const fn = parted ? 'async ' : '';
  // The body opens (SDD-95 §4.5): a reactive route claims it, its tag goes out, and a route in
  // parts starts them, before the layout writes a byte of its own.
  w.line(`open($w, $body) {`);
  w.indent();
  // Before anything of the page paints: the components that could come up and here never will.
  const still = stillTags(graph);
  if (still.length > 0) w.line(`$w.keep(${JSON.stringify(still)});`);
  writeBodyOpen(w, maps, '$body', parted ? PARTS : undefined, hasDi ? '$root' : undefined, blocks);
  w.dedent();
  w.line('},');
  w.line(`${fn}body($w) {`);
  w.indent();
  w.appendWriter(bodyW);
  w.dedent();
  w.line('},');
  w.line(`${fn}section(name, $w) {`);
  w.indent();
  w.appendWriter(sectionW);
  w.dedent();
  w.line('},');
  // The close is the route's because its graph is the one that reaches the whole chain — the
  // layout's own components included — and it is a slot because only the outermost layout
  // knows where the body ends. Its blocks; or, in parts, the last one.
  w.line(`close($w) {`);
  w.indent();
  if (parted) w.line(`${PARTS}.end();`);
  if (formsLast) writeFilledForms(w, graph, (block) => `$w.raw(${block})`);
  if (!parted) writeHydrationBlocks(w, maps, hasDi ? '$root' : undefined, blocks);
  w.dedent();
  w.line('},');
  w.dedent();
  w.line(`}, ${ioc}, ${PROPS});`);
  w.dedent();
  w.line('}');
  return { writer: w, linker, diagnostics: [...code.diagnostics, ...routeDiagnostics], sheets, needs };
}

/** Emit the module of a route: `page(data, io)` composed with its layout chain. */
export function emitRouteModule(graph: DocumentGraph, options: EmitOptions = {}): string {
  return buildRouteModule(graph, options).writer.toString();
}

/** As `emitRouteModule`, plus the output↔source mappings and missing assets. */
export function emitRouteModuleMapped(graph: DocumentGraph, options: EmitOptions = {}): EmitOutput {
  const { writer, linker, diagnostics, sheets, needs } = buildRouteModule(graph, options);
  return {
    code: writer.toString(),
    mappings: writer.mappings(),
    missingAssets: linker.missing(),
    needs: uniqueNeeds(needs),
    diagnostics,
    ...(sheets === null ? {} : { sheets: sheets.uses, hints: pageHintsOf(sheets, graph, options, linker) }),
  };
}
