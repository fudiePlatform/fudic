/**
 * The server's markup codegen, shared by the component template and the page body (SDD-95).
 * `MarkupEmitter` walks the AST once and writes the HTML the server paints as STATIC PIECES —
 * bytes encoded once, when the module loads — and the HOLES between them, which are the only
 * thing a render computes: a value's text, an attribute's value, a branch, a turn of a loop.
 *
 * A start tag is written in place, piece by piece, unless what it holds is only decided while
 * painting — a spread, a `class:`, a computed `class`, a live property, a component's host —
 * and then it is filled as a `StartTag` and written whole. A component host's tag is written by
 * the CHILD, in its own `render`, because the child is the one that knows what it reflects.
 *
 * The five control-flow nodes (`@if`, `@switch`, `@foreach`, `@for`, `@while`) live in
 * `HtmlContent` as the base `RazorConstruct` (only `type` survives the union), but the parser
 * produced the concrete node. They are recovered by discriminant in `asIf` / `asLoop` /
 * `asSwitch` — the single, documented place the cast happens, instead of one at every use
 * site.
 */

import { escapeAttr, escapeText } from '@fudic/dom';
import { dataScriptType, VOID_ELEMENTS } from '../html/index.js';
import type { HtmlContent, ElementNode, InlineCodeNode } from '../html/index.js';
import type { AwaitNode, IfNode, SwitchNode } from '../control/index.js';
import type { RenderSectionNode } from '../layout/index.js';
import type { StructuredDocument } from '../document/index.js';
import type { Span } from '../types/index.js';
import { classifyAttribute, type ShadowOptions } from '../binding/index.js';
import { type AssetLinker } from './assets.js';
import {
  attrWrites,
  componentPropsExpr,
  crossingExpr,
  hasHostAttrs,
  inlineSink,
  isLiveProp,
  tagCall,
  TAG_CALL,
  writeElementAttrs,
  type AttrCall,
  type AttrWrite,
  type HostContext,
  type PropTarget,
} from './attrs.js';
import { type SpaceMode } from './space.js';
import {
  bodyContext,
  childrenContext,
  rootContext,
  NO_BOXES,
  type Boxes,
  type Display,
  type RunContext,
} from './display.js';
import { emitItems, itemEnd as endOf, itemStart as startOf, type EmitItem, type TextRun } from './runs.js';
import { closesBody, isConstructNode, markerSites, textMayFollow } from './marker.js';
import { adoptListOf, type ProjectAdopt } from './project-styles.js';
import { awaitedField, blocksOf, loopHead, rawChild, type LoopNode } from './constructs.js';
import { askOf, EMPTY_CONTROLS, SHOWN, type ControlPlan, type MarkerSite } from './controls.js';
import { SOURCE_ATTRIBUTE, type SourceStamp } from './source-locations.js';
import { headScriptNeeds } from './parts.js';
import { PieceWriter, StaticTable } from './pieces.js';
import type { LinePart } from './writer.js';
import type { SnippetRegion } from '../expand/index.js';
import { paramMarker, receivedNames, type SnippetTable } from './snippets.js';

/** `render` + PascalCase of a `prefix-name` tag: `app-button` → `renderAppButton`. */
export const renderName = (tag: string): string =>
  'render' + tag.split('-').map((s) => (s ? s[0]!.toUpperCase() + s.slice(1) : '')).join('');

export { isAssetAttr } from './attrs.js';

// A control construct is stored as its base RazorConstruct; recover the concrete node.
/**
 * The comment a layout leaves behind each outermost construct of its body (SDD-48): what a
 * route's chunk jumps to where it cannot count the elements the construct wrote.
 */
export const LAYOUT_ANCHOR = 'fud:l';

const asIf = (node: HtmlContent): IfNode => node as unknown as IfNode;
const asLoop = (node: HtmlContent): LoopNode => node as unknown as LoopNode;
const asSwitch = (node: HtmlContent): SwitchNode => node as unknown as SwitchNode;
const asRenderSection = (node: HtmlContent): RenderSectionNode => node as unknown as RenderSectionNode;

/** Which painter takes a kind of content — `'none'` when the server writes nothing for it. */
type ServerRole =
  | 'element'
  | 'if'
  | 'loop'
  | 'switch'
  | 'render-body'
  | 'render-section'
  | 'inline-code'
  | 'await'
  | 'none';

/**
 * What the server paints for every kind of content — and the reason this is a TABLE.
 *
 * Its type names each member of `HtmlContent`, so a node type cannot be added to the AST
 * without this file deciding what the server does with it. The `default` this replaces
 * declared its silence as *«constructs with no server markup»* while three constructs that DO
 * have server markup fell through it (BUG-19 §2.1) — the same shape BUG-14 §5 found in the
 * emit, and the same answer it left in `runs.ts`: a total table cannot leave the next one out.
 *
 * Everything mapped to `'none'` paints nothing HERE, each for its own reason, written beside
 * it. None of them is a hole waiting to be filled by omission.
 */
const SERVER_ROLE: Record<HtmlContent['type'], ServerRole> = {
  element: 'element',
  if: 'if',
  foreach: 'loop',
  for: 'loop',
  while: 'loop',
  switch: 'switch',
  'render-body': 'render-body',
  'render-section': 'render-section',
  // Coalesced into a text run by `emitItems` before the dispatch ever sees them: their markup
  // is `#run`'s, and reaching this table would mean the grouping changed underneath.
  text: 'none',
  'at-escape': 'none',
  'razor-expression': 'none',
  // Author comments do not travel to the output. The one comment the DOM ever gets is the
  // marker of `marker.ts`, planted by `emitChildren` and by nobody else (SDD-30 §3.4).
  comment: 'none',
  'razor-comment': 'none',
  // `@raw(…)` is never painted as a node of a level: it owns its element whole (decision 18),
  // and `#content` writes it as that element's HTML. One found here is `FUD0990`.
  'raw-expression': 'none',
  // `@{ … }` is author JS that runs IN PLACE (decisions 13, 16, 17): it paints no node, but
  // it is a statement of the render body, at the point the template writes it. A block that
  // never runs is the reason a `@while` cannot advance its cursor from its body.
  'inline-code': 'inline-code',
  code: 'none',
  // A `@section` is collected by SDD-21 through another door — the layout reads it by name
  // and calls it back where `@RenderSection` sits; painting it in place would render it twice.
  section: 'none',
  // The two nodes of SDD-29 never reach a correct build: the expansion replaces every
  // `@render` with the markup it names and drops every `@snippet` before the semantic pass
  // runs (§4.8). What DOES reach here is a call the expansion refused — an unresolved name,
  // a wrong arity, a cycle — which is left inert on purpose, with its diagnostic already
  // reported.
  snippet: 'none',
  render: 'none',
  // The component's `<style>` body is the component's stylesheet (`module.ts`), and a `<script>`
  // body is opaque author text: neither is a node this walk fabricates.
  'style-content': 'none',
  'raw-text': 'none',
  // Document-level lexical nodes. The page's doctype is written by the layout, and CDATA only
  // exists inside foreign content.
  doctype: 'none',
  cdata: 'none',
  // `@RenderHead()` is resolved by the page assembler (SDD-21), not by the markup walk.
  'render-head': 'none',
  // Degraded nodes: an orphan `@else` (FUD0073), an orphan `@empty` (FUD1149) and a construct
  // with no handler (FUD0055). All were already reported; inventing markup for them would
  // paint over the diagnostic. A well-placed `@empty` is no content node: it hangs off its loop.
  else: 'none',
  empty: 'none',
  'unhandled-construct': 'none',
  // `@await` (SDD-70) cuts the page there, awaits the field and paints its body or its
  // `@catch` at the insertion point. A `@catch` is never a content node — the `@await` holds
  // its own, and an orphan one is degraded like `@empty`.
  await: 'await',
  catch: 'none',
};

/**
 * What a markup walk needs to know beyond the tree it walks. An options object and not
 * seven positional arguments, mirroring `ClientMarkupEmitter`: the last three are optional
 * and independent, and a call site that only wants the last one should not have to spell
 * the other two.
 */
export interface MarkupOptions {
  readonly source: string;
  /** Stamps every element with where it was written (`data-fud-src`). Absent, nothing is. */
  readonly stamp?: SourceStamp;
  /** Where the walk writes: statements, and the static HTML between them. */
  readonly w: PieceWriter;
  /** Whether a tag is a component of the graph — what decides host vs plain element. */
  readonly isComponent: (tag: string) => boolean;
  readonly linker: AssetLinker;
  /**
   * The name of the layout's slots object (SDD-21 §4.5). When given, the layout directives
   * resolve to calls on it — `@RenderBody()` becomes `await route.body($w)`. When absent (a
   * page, a component), a directive emits nothing: it was already reported as out of place by
   * SDD-10, and the emit must not invent markup for it.
   */
  readonly slots?: string;
  /**
   * Whether each outermost construct is followed by a `LAYOUT_ANCHOR` comment (SDD-48). Only
   * a layout's body: it is the markup a route's chunk crosses without knowing what it holds.
   */
  readonly anchors?: boolean;
  /**
   * The mode AROUND the nodes this emitter walks: a component's own `<style>` can put its
   * whole template in a preserving context, and a page body starts in the default one.
   * Everything below it is derived per element by `nestedSpaceMode`.
   */
  readonly space?: SpaceMode;
  /**
   * The box the nodes of this walk start in: the `:host` of the component whose shadow root
   * this is, or the `<body>` of a page. `unknown` — the default — proves nothing about any
   * edge, so every whitespace node survives (BUG-21 §4.3.a).
   */
  readonly container?: Display;
  /**
   * What this file knows about the display of a tag: the graph, and its own stylesheet
   * (BUG-21 §4.3.b/c). Defaults to knowing nothing, which conserves every node — a caller
   * that omits it loses the optimisation, never a node.
   */
  readonly boxes?: Boxes;
  /** The names this component declares with `signal(...)`: decision 151, see `crossingExpr`. */
  readonly signals?: ReadonlySet<string>;
  /**
   * What a CHILD tag declares about its props, or `undefined` when it cannot be read.
   *
   * It is what decides the form of the crossing (props-spec decision 153), so it is a fact
   * about another file and comes in from whoever holds the graph. Absent — a page compiled
   * with no catalogue, a test that only asks about markup — and every prop crosses by value,
   * which is exactly what BUG-23 §4.4 asks of anything that cannot see the child.
   */
  readonly declared?: (tag: string) => PropTarget | undefined;
  /**
   * The tags of the graph that hydrate (`level.ts`). A host of one of them is CLAIMED: it
   * takes the next `data-fud-id` of the page. Required, and with no default on purpose:
   * the emitter does not compute the set — that is a fact about the whole graph, and it
   * belongs to whoever holds the graph — and a defaulted empty set would let a caller
   * forget it and silently emit a page nothing can hydrate.
   */
  readonly hydratable: ReadonlySet<string>;
  /**
   * The tags of `hydratable` that hydrate only when somebody moves them: which ones do is the page's
   * to say, and this markup is in many. Absent in the route's own, which knows its page.
   */
  readonly asks?: ReadonlySet<string>;
  /**
   * The container a child host is handed as its fourth argument (SDD-38 §4.3).
   *
   * `$ioc` — the default — is what this component received and forwards intact. A component
   * that declares a provider passes `$own` instead, the container it owns, so its whole
   * subtree resolves that token to ITS instance and not to the global one.
   */
  readonly ioc?: string;
  /**
   * The `control` bindings of this template (SDD-34). Empty by default: a page body, a layout
   * and every test that asks only about markup have none, and an empty plan writes nothing.
   */
  readonly controls?: ControlPlan;
  /**
   * The tags marked `formassociated` (decision 111). A host of one of them opens its shadow
   * root with `delegatesFocus`, which is `shadowrootdelegatesfocus` on the template — without
   * it a `<label for>` outside focuses the host and not the input inside.
   *
   * Required, with no default, for the same reason `hydratable` is: it is a fact about the
   * whole graph, and a defaulted empty set would let a caller forget it and emit a
   * control-component that is silently not labelable.
   */
  readonly formAssociated: ReadonlySet<string>;
  /**
   * The id each control-component's shadow root forwards references to — its FIELD (decision
   * 132) — written as `shadowrootreferencetarget` on the template. A tag with
   * no entry opens its shadow root with no bridge.
   */
  readonly bridges: ReadonlyMap<string, string>;
  /**
   * The options each component's author wrote on its root template (SDD-57 §6.9), written back
   * on the template it opens. Required, as the sets above are: a fact about the whole graph
   * that a defaulted empty map would let a caller forget.
   */
  readonly shadowOptions: ReadonlyMap<string, ShadowOptions>;
  /**
   * The tags that carry a shared stylesheet (BUG-31 §T4). A host outside this set gets no
   * `data-fud-adopt`, and the writer reads that absence to leave `shadowrootadoptedstylesheets`
   * off its template too: one decision, both outputs.
   *
   * Required for the same reason the two sets above are — it is a fact about the whole
   * graph, and defaulting it empty would silently strip the styles off every component.
   */
  readonly styled: ReadonlySet<string>;
  /**
   * The project's sheet specifiers, in adoption order, already joined by a space — or `''`
   * when the project declares no guide (SDD-42 §4.1).
   *
   * They go in FRONT of the component's own, and that is the cascade: the guide defines,
   * the component adjusts. By TAG since SDD-43 §4.6: two components of one page can belong to
   * two packages, and each adopts the guides of its own chain.
   */
  readonly projectAdopt: ProjectAdopt;
  /**
   * The sheets each tag wears as files, joined (SDD-73 §3.5): with it, a host carries
   * `data-fud-sheets` in place of `data-fud-adopt`, and its template ends with a `<link>` per
   * sheet. Absent, and hosts adopt by specifier, as ever.
   */
  readonly sheets?: (tag: string) => string;
  /**
   * The `PageParts` of a page that goes out in parts (SDD-70), by the name of its variable.
   * Absent everywhere an `@await` cannot be — a component, a layout — where one is `FUD1322`
   * already and paints nothing.
   */
  readonly parts?: string;
  /**
   * Where each `@render` of the file landed (SDD-95 §4.7), and the table its functions go to.
   * A region that cannot be a function stays written in place, as the expansion left it.
   */
  readonly snippets: { readonly regions: readonly SnippetRegion[]; readonly table: SnippetTable };
}

/** What a snippet's markup cannot hold to be a function: what only means something in place. */
const IN_PLACE: ReadonlySet<string> = new Set(['inline-code', 'await', 'render-body', 'render-section']);


/** Every identifier-like word of a text. */
const WORDS = /[A-Za-z_$][\w$]*/gu;

/**
 * Whether a list holds, at any depth, a point where the page is cut or the route writes in: an
 * `@await` of this file, or a hole of a layout (SDD-70 §4.2).
 */
function holdsCut(children: readonly HtmlContent[], kinds: ReadonlySet<string>): boolean {
  return children.some(
    (node) =>
      kinds.has(node.type) ||
      (node.type === 'element' && holdsCut((node as ElementNode).children, kinds)) ||
      blocksOf(node).some((branch) => holdsCut(branch.body, kinds)),
  );
}

const AWAITS: ReadonlySet<string> = new Set(['await']);

/** Whether a page's markup holds an `@await` at any depth: it goes out in parts (SDD-70). */
export function hasAwait(children: readonly HtmlContent[]): boolean {
  return holdsCut(children, AWAITS);
}

/**
 * Whether a route goes out in parts (SDD-70 §4.2): an `@await` in its body or in one
 * of its sections. The one predicate the emit and the build ask — the build to give the page
 * the reader of its parts.
 */
export function inParts(entry: StructuredDocument): boolean {
  if (entry.type !== 'route-document') return false;
  return hasAwait([...entry.markup, ...entry.sections.flatMap((s) => s.children)]);
}

export class MarkupEmitter {
  /** The text spans read from: the file, or — inside a snippet's function — its view. */
  #source: string;
  /** Where the walk writes: the module's body, or a snippet's function. */
  #w: PieceWriter;
  readonly #regions: ReadonlyMap<number, readonly SnippetRegion[]>;
  readonly #snippets: SnippetTable;
  readonly #isComponent: (tag: string) => boolean;
  readonly #linker: AssetLinker;
  readonly #slots: string | undefined;
  readonly #signals: ReadonlySet<string>;
  readonly #declared: (tag: string) => PropTarget | undefined;
  readonly #hydratable: ReadonlySet<string>;
  readonly #asks: ReadonlySet<string> | undefined;
  readonly #ioc: string;
  readonly #controls: ControlPlan;
  readonly #formAssociated: ReadonlySet<string>;
  readonly #bridges: ReadonlyMap<string, string>;
  readonly #shadowOptions: ReadonlyMap<string, ShadowOptions>;
  readonly #forms = new Set<string>();
  readonly #styled: ReadonlySet<string>;
  readonly #projectAdopt: ProjectAdopt;
  readonly #sheets: ((tag: string) => string) | undefined;
  readonly #used = new Set<string>();
  readonly #stamp: SourceStamp | undefined;
  /** The slot the roots of the walk in progress are stamped with (SDD-48), and their depth. */
  #rootSlot: { readonly depth: number; readonly name: string } | undefined;
  /** Whether each outermost construct leaves an anchor behind it — a layout (SDD-48). */
  readonly #anchors: boolean;
  readonly #parts: string | undefined;
  #constructDepth = 0;
  /** How many elements are open around what is written now. */
  #depth = 0;
  /** Whether the walk is inside a `<select>` whose value is live: its options decide `selected`. */
  #liveSelect = false;
  #id = 0;
  /**
   * Where the walk is: the whitespace mode in force (`white-space` inherits, BUG-07 §4.4)
   * and the box that holds what is being written (BUG-21 §4.2). It is a stack in the same
   * sense the mode was — saved on the way into an element, restored on the way out.
   */
  #at: RunContext;

  constructor(options: MarkupOptions) {
    this.#stamp = options.stamp;
    this.#source = options.source;
    this.#w = options.w;
    this.#isComponent = options.isComponent;
    this.#linker = options.linker;
    this.#slots = options.slots;
    this.#anchors = options.anchors ?? false;
    this.#parts = options.parts;
    this.#at = rootContext(options.space ?? 'collapse', options.container ?? 'unknown', options.boxes ?? NO_BOXES);
    this.#signals = options.signals ?? new Set();
    this.#declared = options.declared ?? (() => undefined);
    this.#hydratable = options.hydratable;
    this.#asks = options.asks;
    this.#ioc = options.ioc ?? '$ioc';
    this.#controls = options.controls ?? EMPTY_CONTROLS;
    this.#formAssociated = options.formAssociated;
    this.#bridges = options.bridges;
    this.#shadowOptions = options.shadowOptions;
    this.#styled = options.styled;
    this.#projectAdopt = options.projectAdopt;
    this.#sheets = options.sheets;
    const regions = new Map<number, SnippetRegion[]>();
    for (const region of options.snippets.regions) {
      const list = regions.get(region.span.start) ?? [];
      list.push(region);
      regions.set(region.span.start, list);
    }
    this.#regions = regions;
    this.#snippets = options.snippets.table;
  }

  /**
   * What the walk calls of `@fudic/forms`, for the module to import: `summaryEntriesOf`, the one
   * function that decides a summary's list on both ends (BUG-42 §4.6), and `declaredOf`, the value
   * a bound field starts with.
   */
  get forms(): ReadonlySet<string> {
    return this.#forms;
  }

  /** The child component tags rendered so far, in first-use order (for ES imports). */
  get used(): ReadonlySet<string> {
    return this.#used;
  }

  /** Whether the walk filled a start tag: the module then imports `startTag`. */
  get startTags(): boolean {
    return this.#startTags;
  }
  #startTags = false;

  /**
   * As `emitChildren`, for the roots of a hole its layout puts in the named slot `slot`
   * (SDD-48): every element written at the top of the walk gets `slot="<slot>"`.
   */
  emitSlotted(children: readonly HtmlContent[], slot: string, follows = false): void {
    this.#rootSlot = { depth: this.#depth, name: slot };
    this.emitChildren(children, follows);
    this.#rootSlot = undefined;
  }

  /**
   * Emit what a child list writes.
   *
   * The list is walked as ITEMS, not as nodes: adjacent text and interpolation siblings
   * are coalesced into one run, because that is the tree the browser will hand back after
   * the markup makes the round trip (see `runs.ts`).
   */
  emitChildren(children: readonly HtmlContent[], follows = false): readonly EmitItem[] {
    const items = emitItems(this.#source, children, this.#at);
    // The comments the DOM gets (SDD-30 §3.4, `marker.ts`), by the same rule the client reads:
    // two runs only blocks separate come back from HTML as one text node, so the client needs a
    // boundary — and a boundary the server did not paint is a hydration that adopts nothing.
    const marks = new Set(markerSites(items).map((site) => site.at));
    for (let i = 0; i < items.length; i++) {
      if (marks.has(i)) this.#w.html('<!---->');
      const last = this.#call(items, i, marks, follows);
      if (last !== undefined) {
        i = last;
        continue;
      }
      this.#item(items, i, follows);
    }
    return items;
  }

  /** One item of a list. */
  #item(items: readonly EmitItem[], i: number, follows: boolean): void {
    const item = items[i]!;
    if (item.kind === 'run') {
      this.#run(item);
      return;
    }
    // Where the item sits in its level is what a construct's body needs: its own edges are the
    // container's only when nothing renders on that side of it (BUG-21 §4.2.b). Whether text
    // may follow it is what decides if a body of it closes with a comment.
    const follow = isConstructNode(item.node) && textMayFollow(items, i, follows);
    this.#emit(item.node, bodyContext(this.#at, i === 0, i === items.length - 1), follow);
  }

  /**
   * A `@render` whose markup is items `i` to some `j` of this list, written as a call to its
   * function (SDD-95 §4.7). The index of the last item it covers, or `undefined` when there is
   * none there or it stays in place.
   */
  #call(items: readonly EmitItem[], i: number, marks: ReadonlySet<number>, follows: boolean): number | undefined {
    const table = this.#snippets;
    for (const region of this.#regions.get(startOf(items[i]!)) ?? []) {
      let last: number | undefined;
      for (let j = i; j < items.length && endOf(items[j]!) <= region.span.end; j++) {
        if (endOf(items[j]!) === region.span.end) last = j;
      }
      if (last !== undefined && this.#asFunction(table, region, items, i, last, marks, follows)) return last;
    }
    return undefined;
  }

  /**
   * Items `i` to `last`, the markup of `region`, as a call to its function — or `false`, having
   * written nothing, when the markup only means what it means in place.
   *
   * The body is the same walk over the same items, but reading a VIEW of the source: each place
   * an argument of this call went holds the name of its parameter, padded to the same length,
   * so every span still points at what it pointed at and the code reads the parameter instead.
   */
  #asFunction(
    table: SnippetTable,
    region: SnippetRegion,
    items: readonly EmitItem[],
    i: number,
    last: number,
    marks: ReadonlySet<number>,
    follows: boolean,
  ): boolean {
    const nodes = items.slice(i, last + 1).flatMap((item) => (item.kind === 'node' ? [item.node] : []));
    if (holdsCut(nodes, IN_PLACE)) return false;
    const source = this.#source;
    // A signal handed over by name crosses as its value (`crossingExpr`), which is decided by the
    // name: behind a parameter it would cross as the object.
    const named = region.args.some((a) => (source.slice(a.at.start, a.at.end).match(WORDS) ?? []).some((word) => this.#signals.has(word)));
    if (named) return false;
    let view = '';
    let cursor = 0;
    const first = new Map<number, { readonly text: string; readonly src: number }>();
    for (const arg of region.args) {
      if (!first.has(arg.param)) first.set(arg.param, { text: source.slice(arg.at.start, arg.at.end), src: arg.at.start });
      view += source.slice(cursor, arg.at.start) + paramMarker(arg.param).padEnd(arg.at.end - arg.at.start, ' ');
      cursor = arg.at.end;
    }
    view += source.slice(cursor);
    const params = [...first.keys()].sort((a, b) => a - b);
    const markers = params.map(paramMarker);

    const outer = { source, w: this.#w, id: this.#id };
    const pieces = table.separate ? new StaticTable() : this.#w.table;
    const body = new PieceWriter(pieces);
    this.#source = view;
    this.#w = body;
    this.#id = 0;
    for (let k = i; k <= last; k++) {
      if (k > i && marks.has(k)) body.html('<!---->');
      this.#item(items, k, follows);
    }
    body.flush();
    this.#source = outer.source;
    this.#w = outer.w;
    this.#id = outer.id;

    const received = receivedNames(markers, body.toString());
    if (received === null) return false;
    const name = table.add([...markers, ...received], body, pieces);
    const parts: LinePart[] = [`${name}($w`];
    for (const param of params) parts.push(', ', first.get(param)!);
    for (const free of received) parts.push(`, ${free}`);
    parts.push(');');
    this.#w.mappedLine(...parts);
    return true;
  }

  /**
   * The opening of the component's own shadow root, in its `render`: its host's start tag — with
   * what the parent and this component put on it — and the template, with what the graph knows
   * of this tag's root. Its content follows, and `emitShadowClose`.
   */
  emitShadowOpen(tag: string): void {
    const options = this.#shadowOptions.get(tag);
    const bridge = this.#bridges.get(tag);
    const init = [
      ...(this.#formAssociated.has(tag) || options?.delegatesFocus === true ? ['delegatesFocus: true'] : []),
      ...(bridge === undefined ? [] : [`referenceTarget: ${JSON.stringify(bridge)}`]),
      ...(options?.clonable === true ? ['clonable: true'] : []),
      ...(options?.serializable === true ? ['serializable: true'] : []),
    ];
    this.#w.line('$w.start($host);');
    this.#w.line(init.length === 0 ? '$w.shadow($host);' : `$w.shadow($host, { ${init.join(', ')} });`);
  }

  /** The end of the component's shadow root. */
  emitShadowClose(): void {
    this.#w.html('</template>');
  }

  /** Write the static HTML still pending: the walk is over. */
  flush(): void {
    this.#w.flush();
  }

  /** One coalesced text run — one node, because that is what the parser will give back. */
  #run(run: TextRun): void {
    // Collapsed here, on the AST (BUG-07 §4.1), and the run REACHING this method is already
    // the decision of BUG-21: whatever arrives here becomes a node, the same node the client clones.
    if (!run.interpolated) {
      this.#w.html(escapeText(run.text));
      return;
    }
    // Its holes are read again from the text in force: inside a snippet's function, the view.
    const source = this.#source;
    const value = run.value.map((part) => (typeof part === 'string' ? part : { ...part, text: source.slice(part.src, part.src + part.text.length) }));
    this.#w.mappedLine('$w.text(', ...value, ');');
  }

  /**
   * Emit what a node writes. `body` is the context a CONSTRUCT's branches are written in — the
   * level's own, narrowed to where this item sits.
   */
  #emit(node: HtmlContent, body: RunContext, follow = false): void {
    switch (SERVER_ROLE[node.type]) {
      case 'element':
        this.#element(node as ElementNode);
        return;
      case 'if':
        this.#construct(() => this.#if(asIf(node), body, follow));
        return;
      case 'loop':
        this.#construct(() => this.#loop(asLoop(node), body, follow));
        return;
      case 'switch':
        this.#construct(() => this.#switch(asSwitch(node), body, follow));
        return;
      case 'render-body':
        // `@RenderBody()`: the route writes its body here, into the same writer (SDD-21 §4.5).
        // Awaited: a route with `@await` sends its parts from inside it (SDD-70 §4.2).
        if (this.#slots) this.#w.line(`await ${this.#slots}.body($w);`);
        return;
      case 'render-section': {
        if (this.#slots) {
          const name = asRenderSection(node).name;
          this.#w.line(`await ${this.#slots}.section(${JSON.stringify(name)}, $w);`);
        }
        return;
      }
      case 'await':
        this.#await(node as unknown as AwaitNode, body, follow);
        return;
      case 'inline-code':
        // Verbatim, in place: the author's statements are the author's, and this walk is
        // already inside the render function, so the scope they see is the one decision 17
        // promises — the block that contains them.
        this.#w.line(this.#slice((node as InlineCodeNode).group.inner));
        return;
      case 'none':
        // Every silent kind is named in `SERVER_ROLE`, each with the reason it paints nothing.
        return;
    }
  }

  /**
   * The body of a data `<script>`, verbatim (decision 129): no Razor and no escaping. `&quot;`
   * inside a `<script>` is not a quote to a JSON parser, it is six characters of garbage.
   */
  #rawBody(el: ElementNode): void {
    for (const child of el.children) {
      if (child.type === 'raw-text') this.#w.html(child.value);
    }
  }

  /**
   * The content of an element: its children, or — when an `@raw(…)` owns it whole — the HTML
   * that value writes (decision 18), through `htmlOf`, the function the browser applies too.
   */
  #content(el: ElementNode): void {
    // What its author wrote in the error of a control is said while there is no control.
    const marker = this.#controls.markers.get(el);
    if (marker?.own === true) {
      this.#w.line(`if ((${marker.node}) == null) {`);
      this.#w.indent();
      this.emitChildren(el.children);
      this.#w.dedent();
      this.#w.line('}');
      return;
    }
    const raw = rawChild(el);
    if (raw === null) {
      this.emitChildren(el.children);
      return;
    }
    this.#w.mappedLine('$w.html((', { text: this.#slice(raw.expr.expr), src: raw.expr.expr.start }, '));');
  }

  #fresh(prefix: string): string {
    return `${prefix}${this.#id++}`;
  }

  #slice(sp: Span): string {
    return this.#source.slice(sp.start, sp.end);
  }

  /** `$w.s(…)` of a piece, for a statement that writes one inside itself. */
  #s(piece: string): string {
    return `$w.s($S[${this.#w.table.at(piece)}])`;
  }

  #element(el: ElementNode): void {
    // `white-space` inherits, so the context is a stack: entering a `<pre>` puts everything
    // below it in preserve until the walk leaves again — and the box the children fall in is
    // derived by the SHARED `childrenContext`, so the client cannot derive a different one.
    const outer = this.#at;
    const isComponent = this.#isComponent(el.name);
    this.#at = childrenContext(outer, el, isComponent);
    // A root of a hole the layout slots (SDD-48): the layout named the slot, the route wrote
    // siblings, and each of them carries the name — what a branch or a loop writes at the root
    // of the walk included.
    const slot = this.#rootSlot !== undefined && this.#rootSlot.depth === this.#depth ? this.#rootSlot.name : undefined;
    if (isComponent) this.#host(el, slot);
    else this.#plain(el, slot);
    this.#at = outer;
  }

  /**
   * A component host. Its tag is the CHILD's to write (SDD-95 §4.3): this side fills it — the
   * identity first, so the ids come out in pre-order, then the adopt marker and the attributes
   * the parent writes — and hands it to the child's `render`, which adds its own, writes it and
   * its shadow root. The light DOM follows, projected by `<slot>`, and the end tag.
   */
  #host(el: ElementNode, slot: string | undefined): void {
    this.#used.add(el.name);
    const h = this.#fresh('$h');
    this.#startTags = true;
    this.#w.line(`const ${h} = startTag(${JSON.stringify(el.name)});`);
    if (this.#stamp !== undefined) this.#w.line(`${h}.set('${SOURCE_ATTRIBUTE}', ${JSON.stringify(this.#stamp(el))});`);
    if (this.#hydratable.has(el.name)) {
      const ask = this.#asks?.has(el.name) === true ? `if ($w.comesUp(${JSON.stringify(el.name)})) ` : '';
      this.#w.line(`${ask}${h}.set('data-fud-id', String($w.claim()));`);
    }
    // The parser consumes the template's `shadowrootadoptedstylesheets`; the host carries the
    // specifiers as `data-fud-adopt` so the style polyfill can read them (SDD-18 D-6) — only
    // when there IS something to adopt (BUG-31 §T4, SDD-42 §4.4). With `css: "link"` the same
    // decision names files (SDD-73 §3.5): `data-fud-sheets`.
    const [marker, adopt] =
      this.#sheets === undefined
        ? ['data-fud-adopt', adoptListOf(this.#projectAdopt, el.name, this.#styled.has(el.name))]
        : ['data-fud-sheets', this.#sheets(el.name)];
    if (adopt !== '') this.#w.line(`${h}.set('${marker}', ${JSON.stringify(adopt)});`);
    // The host's own attributes — its plain HTML ones (BUG-16 §4.1). Level 1 is HTML with no
    // JS, so this is the only place they can live.
    this.#tagAttrs(el, h, true, TAG_CALL);
    // A control-component host a marker or a summary describes from outside, and the id a
    // summary links to (BUG-42 §4.7, §4.9).
    this.#setAll(h, this.#extraWrites(el));
    // After what the child adds in its `render`: the layout's name for the hole goes last.
    if (slot !== undefined) this.#w.line(`${h}.last('slot', ${JSON.stringify(slot)});`);
    this.#w.line(
      `${renderName(el.name)}($w, ${h}, ${componentPropsExpr(this.#source, el, this.#signals, this.#declared(el.name), this.#controls.sites.get(el)?.limits)}, ${this.#ioc});`,
    );
    this.#depth++;
    // Its light DOM, projected by <slot>. A marker host's text goes there too, where the component's
    // `<slot>` paints it.
    this.#content(el);
    this.#markerText(el);
    this.#depth--;
    this.#w.html(`</${el.name}>`);
  }

  /** A native element: its start tag, its content and its end tag. */
  #plain(el: ElementNode, slot: string | undefined): void {
    const tag = el.name;
    const lower = tag.toLowerCase();
    // A `<script>` the page runs carries the response's nonce in the body as in the head
    // (finding 97): under `'strict-dynamic'` one without it does not load. A route and a layout
    // render with `io` in scope; a component does not, and a script in a shadow root never runs.
    const runs = this.#slots !== undefined && headScriptNeeds(el) !== null;
    const extras = this.#extraWrites(el);
    const host: HostContext = { isComponent: false, signals: this.#signals };
    const writes = this.#liveSelect && lower === 'option' ? null : attrWrites(this.#source, el, this.#linker, host);
    const all = writes === null ? null : [...(this.#stamp === undefined ? [] : [stampWrite(this.#stamp(el))]), ...writes];
    const field = this.#fieldValue(el);
    if (field !== null) this.#forms.add('declaredOf');
    const names = all === null || field?.name === null ? [] : [...all.map((w) => w.name), ...(field === null ? [] : [field.name]), ...extras.map((w) => w.name), ...(runs ? ['nonce'] : []), ...(slot === undefined ? [] : ['slot'])];
    let select: string | undefined;
    let textarea: string | undefined;
    if (all !== null && field?.name !== null && new Set(names).size === names.length) {
      this.#w.html(`<${tag}`);
      for (const write of all) this.#attr(tag, write);
      if (runs) this.#w.line(`if (io.nonce) { ${this.#s(' nonce="')}; $w.attr(io.nonce); ${this.#s('"')}; }`);
      for (const write of extras) this.#extra(write);
      if (field !== null) this.#attr(tag, { kind: 'value', name: field.name, expr: field.expr, url: false, aria: false });
      if (slot !== undefined) this.#w.html(` slot="${escapeAttr(slot)}"`);
      this.#w.html('>');
    } else {
      const t = this.#fresh('$t');
      this.#startTags = true;
      this.#w.line(`const ${t} = startTag(${JSON.stringify(tag)});`);
      if (this.#stamp !== undefined) this.#w.line(`${t}.set('${SOURCE_ATTRIBUTE}', ${JSON.stringify(this.#stamp(el))});`);
      // A `<select>` and a `<textarea>` have no attribute for their live value: it is kept aside
      // and written after the start tag — the `selected` of an option, the text of the field.
      if ((lower === 'select' || lower === 'textarea') && this.#hasLive(el)) {
        const kept = this.#fresh('$l');
        this.#w.line(`let ${kept};`);
        if (lower === 'select') select = kept;
        else textarea = kept;
      }
      const keep = select ?? textarea;
      this.#tagAttrs(el, t, false, keep === undefined ? TAG_CALL : tagCall((_, args) => `${keep} = ${args[1]!}`));
      // The control's value goes over the author's, which is the one of a field without a control.
      if (field !== null && field.name !== null) this.#w.line(`if ((${field.node}) != null) ${t}.live('${field.name}', ${field.expr});`);
      if (runs) this.#w.line(`if (io.nonce) ${t}.set('nonce', io.nonce);`);
      this.#setAll(t, extras);
      if (slot !== undefined) this.#w.line(`${t}.set('slot', ${JSON.stringify(slot)});`);
      this.#w.line(`$w.start(${t});`);
      if (select !== undefined) this.#w.line(`$w.select(${select});`);
      if (field?.name === null && lower === 'select') {
        this.#w.line(`if ((${field.node}) != null) $w.select(${field.expr});`);
        select ??= '';
      }
      if (field?.name === null && lower === 'textarea') textarea = `(${field.node}) != null ? ${field.expr} : ${textarea ?? 'undefined'}`;
      if (textarea !== undefined) this.#w.line(`$w.textarea(${textarea});`);
    }
    if (VOID_ELEMENTS.has(lower)) return;
    const outerSelect = this.#liveSelect;
    if (select !== undefined) this.#liveSelect = true;
    this.#depth++;
    // A data `<script>` — JSON-LD or an import map (decision 129) — carries its body VERBATIM,
    // and so does a script of a route or a layout (finding 50).
    if (dataScriptType(el) !== undefined || runs) this.#rawBody(el);
    else this.#shownText(el);
    this.#markerText(el);
    this.#depth--;
    this.#liveSelect = outerSelect;
    if (select !== undefined) this.#w.line('$w.endSelect();');
    else if (this.#liveSelect && lower === 'option') this.#w.line('$w.endOption();');
    else this.#w.html(`</${tag}>`);
  }

  /** What it has inside, or in one that shows a field, what that field says. */
  #shownText(el: ElementNode): void {
    const node = this.#controls.shown.get(el)?.node;
    const mark = SHOWN.find((name) => this.#attrValue(el, name) !== undefined);
    if (node === undefined || mark === undefined || mark === 'data-off-at') {
      this.#content(el);
      return;
    }
    this.#forms.add('shownOf');
    this.#w.line(`{ const $f = shownOf(${node}, '${mark}', ${this.#attrValue(el, mark)!}); if ($f !== undefined) $w.text($f); else {`);
    this.#w.indent();
    this.#content(el);
    this.#w.dedent();
    this.#w.line('} }');
  }

  /**
   * What the server writes in a bound field, so it is seen as it is before any script runs: the
   * value its form declares. An `<input>` says it in an attribute; a `<select>` in its options and a
   * `<textarea>` in its text, and for those `name` is `null`.
   *
   * Nothing for a file, for a type only known at runtime, for a `<textarea>` with a text of its
   * author, nor for a password, which does not travel in the page.
   */
  #fieldValue(el: ElementNode): { readonly node: string; readonly name: string | null; readonly expr: string } | null {
    const site = this.#controls.sites.get(el);
    // The palette beside the code of a colour is not bound, and shows it.
    const shown = el.name.toLowerCase() === 'input' ? this.#controls.shown.get(el)?.node : undefined;
    if (site === undefined && shown !== undefined) return { node: shown, name: 'value', expr: `declaredOf(${shown})` };
    if (site === undefined || site.target.kind !== 'value') return null;
    const bind = site.target.bind;
    if (bind === 'bindFile' || bind === 'bindByType' || bind === 'bindRadioGroup') return null;
    const lower = el.name.toLowerCase();
    if (lower === 'textarea' && el.children.length > 0) return null;
    const { node } = site;
    const declared = `declaredOf(${node})`;
    if (bind === 'bindChoices') {
      const own = this.#attrValue(el, 'value') ?? "'on'";
      return lower === 'input' ? { node, name: 'checked', expr: `[${declared}].flat().includes(${own})` } : null;
    }
    if (bind === 'bindCells') {
      // Which of its characters is this one's, that its author says; and without a control, of which text.
      const at = this.#attrValue(el, 'data-at');
      if (at === undefined || site.around === undefined) return null;
      const own = this.#attrValue(site.around, 'data-cells');
      return { node, name: 'value', expr: `[...((${node} == null ? (${own}) : ${declared}) ?? '')][${at}]` };
    }
    if (lower !== 'input') return { node, name: null, expr: declared };
    if (bind === 'bindCheckbox') return { node, name: 'checked', expr: `${declared} === true` };
    // A radio with no value of its own sends `on`, as the browser reads it.
    if (bind === 'bindRadio') return { node, name: 'checked', expr: `${declared} === ${this.#attrValue(el, 'value') ?? "'on'"}` };
    // With nothing in the form yet, where its author has put it.
    if (bind === 'bindRanges') {
      const own = this.#attrValue(el, 'value') ?? 'undefined';
      return { node, name: 'value', expr: `[${declared}].flat()[${site.inGroup === true ? 1 : 0}] ?? (${own})` };
    }
    const type = this.#attrValue(el, 'type') ?? '"text"';
    if (bind === 'bindDate') return { node, name: 'value', expr: `declaredOf(${node}, ${type})` };
    // Written as text it is known here; as an expression, when it is painted.
    if (!type.startsWith('"')) return { node, name: 'value', expr: `${type} === 'password' ? undefined : ${declared}` };
    // One that is only taken up and down has always a number.
    const least = bind === 'bindNumber' ? this.#attrValue(el, 'data-least') : undefined;
    if (least !== undefined) return { node, name: 'value', expr: `${declared} ?? (${least})` };
    return type.toLowerCase() === '"password"' ? null : { node, name: 'value', expr: declared };
  }

  /** The value of an attribute of the author, as an expression of the render; absent, `undefined`. */
  #attrValue(el: ElementNode, name: string): string | undefined {
    const attr = el.attributes.find((a) => typeof a.name === 'string' && a.name.toLowerCase() === name);
    return attr === undefined ? undefined : crossingExpr(this.#source, attr, attr.value, this.#signals);
  }

  /** Whether the element binds a live property: an interpolated `value` of a control. */
  #hasLive(el: ElementNode): boolean {
    return el.attributes.some((attr) => {
      const b = classifyAttribute(attr, this.#source).value;
      return b.type === 'attr' && isLiveProp(el.name, b.name) && b.value.some((p) => p.type !== 'attribute-text');
    });
  }

  /** One attribute of a tag written in place. */
  #attr(tag: string, write: AttrWrite): void {
    const name = write.name;
    if (write.kind === 'literal') {
      this.#w.html(` ${name}="${escapeAttr(write.value)}"`);
      return;
    }
    if (write.kind === 'ref') {
      this.#w.html(` ${name}="`);
      this.#w.line(`$w.attr(${write.binding});`);
      this.#w.html('"');
      return;
    }
    const value = write.url ? `$w.url(${JSON.stringify(tag)}, ${JSON.stringify(name)}, $v)` : '$w.attr(String($v))';
    const set = `{ ${this.#s(` ${name}="`)}; ${value}; ${this.#s('"')}; }`;
    // An ARIA state is an enumeration, `"true"` or `"false"` (finding 9): only `null` and
    // `undefined` take it off. Anything else omits a falsy value (decision 21).
    this.#w.line(
      write.aria
        ? `{ const $v = ${write.expr}; if ($v != null) ${set} }`
        : `{ const $v = ${write.expr}; if ($v === true) ${this.#s(` ${name}=""`)}; else if ($v !== false && $v != null) ${set} }`,
    );
  }

  /** One attribute the compiler adds, written in place. */
  #extra(write: ExtraWrite): void {
    const html = ` ${write.name}="${escapeAttr(write.value)}"`;
    if (write.when === undefined) this.#w.html(html);
    else this.#w.line(`if (${write.when}) ${this.#s(html)};`);
  }

  /** The attributes the compiler adds, set on a start tag `v`. */
  #setAll(v: string, writes: readonly ExtraWrite[]): void {
    for (const write of writes) {
      const set = `${v}.set(${JSON.stringify(write.name)}, ${JSON.stringify(write.value)});`;
      this.#w.line(write.when === undefined ? set : `if (${write.when}) ${set}`);
    }
  }

  /** The author's attributes, set on a start tag `v` by the rules every element follows. */
  #tagAttrs(el: ElementNode, v: string, isComponent: boolean, call: AttrCall): void {
    const declared = isComponent ? this.#declared(el.name) : undefined;
    const host: HostContext = {
      isComponent,
      signals: this.#signals,
      ...(declared === undefined ? {} : { declared }),
    };
    writeElementAttrs(this.#source, el, v, this.#w, this.#linker, host, inlineSink(this.#w), undefined, call);
  }

  /**
   * The attributes the compiler adds to the author's, in the order they are written.
   *
   * The accessibility wiring of a bound element (§4.3, BUG-41 §4.3): `aria-describedby` ALWAYS
   * when the author marked a message element — the relationship has to exist before the text
   * does — and `aria-invalid` when the form is rendered with errors already on it, touched, as
   * the client's effect asks. Then what the compiler adds to the author's `error` marker: the
   * `id` the bound element points at when the author wrote none, `aria-live` on a form's summary
   * (a live region announces what CHANGES, so it has to be there first), and `tabindex` on a
   * summary with `fields`, which a failed submit sends the focus to (BUG-42 §4.7).
   */
  #extraWrites(el: ElementNode): readonly ExtraWrite[] {
    const writes: ExtraWrite[] = [];
    // The id the compiler gives an element of the author's that has none: a field a summary
    // links to, or the field of this control-component (BUG-42 §3.3, §3.4).
    const id = this.#controls.ids.get(el);
    if (id !== undefined) writes.push({ name: 'id', value: id });
    const site = this.#controls.sites.get(el);
    if (site !== undefined) {
      if (site.describedBy !== '') writes.push({ name: 'aria-describedby', value: site.describedBy });
      if (site.noValidate) writes.push({ name: 'novalidate', value: '' });
      if (site.accept !== undefined) writes.push({ name: 'accept', value: site.accept });
      if (site.target.kind === 'value' && site.inGroup !== true) {
        writes.push({ name: 'aria-invalid', value: 'true', when: `${askOf(site.node)}touched() && ${site.node}.errors()` });
      }
    }
    const shown = this.#controls.shown.get(el);
    const limit = this.#attrValue(el, 'data-off-at');
    if (shown !== undefined && limit !== undefined) {
      this.#forms.add('declaredOf');
      const own = ['value', 'data-least'].map((name) => this.#attrValue(shown.field, name) ?? 'undefined').join(') ?? (');
      writes.push({ name: 'inert', value: '', when: `(${limit}) != null && String(declaredOf(${shown.node}) ?? (${own})) === String(${limit})` });
    }
    const marker = this.#controls.markers.get(el);
    if (marker !== undefined) {
      if (marker.writesId) writes.push({ name: 'id', value: marker.id });
      if (marker.live) writes.push({ name: 'aria-live', value: 'polite' });
      if (marker.links !== null) writes.push({ name: 'tabindex', value: '-1' });
    }
    return writes;
  }

  /**
   * The message a marker holds at render time — a 422 already published, or nothing. The
   * runtime only ever writes its text (decision 113), so a hydrated form and a server-rendered
   * one have the same markup, and with it the same accessibility.
   */
  #markerText(el: ElementNode): void {
    const marker = this.#controls.markers.get(el);
    if (marker === undefined) return;
    this.#w.line(marker.own ? `if ((${marker.node}) != null) {` : `{`);
    this.#w.indent();
    if (marker.attr === 'summary') this.#summaryList(marker);
    else {
      this.#w.line(`const $e = ${marker.text};`);
      this.#w.line(`if ($e) $w.text($e);`);
    }
    this.#w.dedent();
    this.#w.line(`}`);
  }

  /**
   * The list a summary holds at render time (BUG-42 §4.6), from the entries `@fudic/forms`
   * decides — the same function whose markup the client's effect writes, so the list is decided
   * once for both ends. Nothing to say: no child at all, so `:empty` holds.
   */
  #summaryList(marker: MarkerSite): void {
    this.#forms.add('summaryEntriesOf');
    const links = marker.links === null ? 'null' : JSON.stringify(marker.links);
    this.#w.line(`const $l = summaryEntriesOf(${marker.node}, ${JSON.stringify(marker.id)}, ${links});`);
    this.#w.line(`if ($l.length > 0) {`);
    this.#w.indent();
    this.#w.html('<ul>');
    this.#w.line(`for (const $i of $l) {`);
    this.#w.indent();
    this.#w.line(`if ('href' in $i) {`);
    this.#w.indent();
    this.#w.html('<li id="');
    this.#w.line('$w.attr($i.id);');
    this.#w.html('"><a href="');
    this.#w.line('$w.attr($i.href);');
    this.#w.html('">');
    this.#w.line('$w.text($i.text);');
    this.#w.html('</a></li>');
    this.#w.dedent();
    this.#w.line(`} else {`);
    this.#w.indent();
    this.#w.html('<li>');
    this.#w.line('$w.text($i.text);');
    this.#w.html('</li>');
    this.#w.dedent();
    this.#w.line(`}`);
    this.#w.dedent();
    this.#w.line(`}`);
    this.#w.html('</ul>');
    this.#w.dedent();
    this.#w.line(`}`);
  }

  /**
   * One construct, and — in a LAYOUT, for the outermost construct of a run of siblings — the
   * anchor that follows it (SDD-48). A construct writes a number of elements nobody can know
   * before it runs, and the route's chunk crosses the layout counting elements (SDD-39 §4.3),
   * so the layout leaves a comment behind each one and the chunk jumps to it. Only the
   * outermost: the chunk looks for the anchors of ONE level by their order.
   */
  #construct(write: () => void): void {
    this.#constructDepth++;
    write();
    this.#constructDepth--;
    if (this.#anchors && this.#constructDepth === 0) this.#w.html(`<!--${LAYOUT_ANCHOR}-->`);
  }

  /** Write the body of one branch of a construct, in the context that branch sits in. */
  #branch(children: readonly HtmlContent[], body: RunContext, follow: boolean): void {
    const outer = this.#at;
    this.#at = body;
    // A body whose last node may be text closes with a comment (`marker.ts`), or that text
    // would be one node with whatever text follows the block in the HTML.
    if (closesBody(this.emitChildren(children, follow)) && follow) this.#w.html('<!---->');
    this.#at = outer;
  }

  #if(node: IfNode, body: RunContext, follow: boolean): void {
    node.branches.forEach((branch, i) => {
      const head = i === 0 ? 'if' : '} else if';
      this.#w.mappedLine(`${head} (`, { text: this.#slice(branch.header.inner), src: branch.header.inner.start }, ') {');
      this.#w.indent();
      this.#branch(branch.body, body, follow);
      this.#w.dedent();
    });
    if (node.elseBody) {
      this.#w.line('} else {');
      this.#w.indent();
      this.#branch(node.elseBody, body, follow);
      this.#w.dedent();
    }
    this.#w.line('}');
  }

  /**
   * `@foreach` / `@for` / `@while` — one loop, three headers.
   *
   * The header is spliced WHOLE from the source (decision 93) by the same `loopHead` the
   * client uses, and anchored at the author's offset. The `key` is NOT read here: row
   * identity belongs to the client's reconciliation (§4.4).
   */
  #loop(loop: LoopNode, body: RunContext, follow: boolean): void {
    const head = loopHead(loop, this.#source);
    // `while (` or `for (` — the keyword holds no parenthesis, so the first one is the head's.
    const open = head.slice(0, head.indexOf('(') + 1);
    // A loop with an `@empty` remembers whether it turned at all (SDD-61 §4.4.3), and paints
    // that block, in the loop's place, when it did not.
    const turned = loop.empty === undefined ? undefined : this.#fresh('$n');
    if (turned !== undefined) this.#w.line(`let ${turned} = false;`);
    this.#w.mappedLine(open, { text: this.#slice(loop.header.inner), src: loop.header.inner.start }, ') {');
    this.#w.indent();
    if (turned !== undefined) this.#w.line(`${turned} = true;`);
    this.#branch(loop.body, body, follow);
    this.#w.dedent();
    this.#w.line('}');
    if (loop.empty === undefined) return;
    this.#w.line(`if (!${turned}) {`);
    this.#w.indent();
    this.#branch(loop.empty.body, body, follow);
    this.#w.dedent();
    this.#w.line('}');
  }

  /**
   * `@await data.users { … } @catch (e) { … }` (SDD-70 §4.2).
   *
   * The page is cut here: the part painted so far goes out with its block and its marker. Then
   * the field is awaited — already settled by `runLoad`, so it never throws — and its body is
   * painted in place, with `data` holding the value under the field's own name; or its
   * `@catch`, with the `Problem`. With no `@catch` the part stays empty and the error goes where
   * the server's errors go.
   *
   * Where there are no parts (a component, a layout) it paints nothing: it is `FUD1322`.
   */
  #await(node: AwaitNode, body: RunContext, follow: boolean): void {
    const field = awaitedField(node, this.#source);
    if (this.#parts === undefined || field === undefined) return;
    const settled = this.#fresh('$n');
    const outer = this.#fresh('$n');
    this.#w.line(`${this.#parts}.cut();`);
    this.#w.line(`const ${settled} = await data.${field};`);
    this.#w.line(`${this.#parts}.field(${JSON.stringify(field)}, ${settled});`);
    this.#w.line(`if ('ok' in ${settled}) {`);
    this.#w.indent();
    this.#w.line(`const ${outer} = data;`);
    this.#w.line('{');
    this.#w.indent();
    this.#w.line(`const data = { ...${outer}, ${field}: ${settled}.ok };`);
    this.#branch(node.body, body, follow);
    this.#w.dedent();
    this.#w.line('}');
    this.#w.dedent();
    if (node.catch === undefined) {
      this.#w.line(`} else io.onError?.(${settled}.cause);`);
      return;
    }
    this.#w.line('} else {');
    this.#w.indent();
    this.#w.mappedLine('const ', { text: this.#slice(node.catch.header.inner), src: node.catch.header.inner.start }, ` = ${settled}.error;`);
    this.#branch(node.catch.body, body, follow);
    this.#w.dedent();
    this.#w.line('}');
  }

  /**
   * `@switch` — one arm per `case`, in source order, `default` included. `break` in EVERY arm:
   * decision 14 says there is no fall-through. And every arm gets braces, because the lexical
   * scope of a bare `case` is the whole `switch` (SDD-30 §4.1).
   */
  #switch(node: SwitchNode, body: RunContext, follow: boolean): void {
    this.#w.mappedLine('switch (', { text: this.#slice(node.header.inner), src: node.header.inner.start }, ') {');
    this.#w.indent();
    for (const branch of node.cases) {
      if (branch.test === undefined) this.#w.line('default: {');
      else this.#w.mappedLine('case ', { text: this.#slice(branch.test), src: branch.test.start }, ': {');
      this.#w.indent();
      this.#branch(branch.body, body, follow);
      this.#w.line('break;');
      this.#w.dedent();
      this.#w.line('}');
    }
    this.#w.dedent();
    this.#w.line('}');
  }

  /**
   * The component's OWN host wrapper — the identity tag of decision 75 — on the server side of
   * BUG-32 T2: its attributes, on the `$host` its `render` received and is about to write.
   * Attributes only, because the server has no hookup.
   */
  emitHost(el: ElementNode): void {
    if (!hasHostAttrs(this.#source, el)) return;
    this.#tagAttrs(el, '$host', false, TAG_CALL);
  }
}

/** An attribute the compiler adds: a literal, written when `when` holds if there is one. */
interface ExtraWrite {
  readonly name: string;
  readonly value: string;
  readonly when?: string;
}

/** Where an element was written, as the first of its attributes. */
const stampWrite = (value: string): AttrWrite => ({ kind: 'literal', name: SOURCE_ATTRIBUTE, value });
