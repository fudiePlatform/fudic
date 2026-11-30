/**
 * Markup codegen shared by the component template and the page body. `MarkupEmitter`
 * walks the AST once and writes the imperative build statements — fabricate a node, set
 * its attributes, build its children (which append themselves), then append it to its
 * parent — through the injected `Dom<N>` adapter. Component hosts get a shadow root and
 * a call to the child's `render`; light-DOM children are projected by `<slot>`.
 *
 * The five control-flow nodes (`@if`, `@switch`, `@foreach`, `@for`, `@while`) live in
 * `HtmlContent` as the base `RazorConstruct` (only `type` survives the union), but the parser
 * produced the concrete node. They are recovered by discriminant in `asIf` / `asLoop` /
 * `asSwitch` — the single, documented place the cast happens, instead of one at every use
 * site.
 */

import { dataScriptType } from '../html/index.js';
import type { HtmlContent, ElementNode, InlineCodeNode } from '../html/index.js';
import type { AwaitNode, IfNode, SwitchNode } from '../control/index.js';
import type { RenderSectionNode } from '../layout/index.js';
import type { StructuredDocument } from '../document/index.js';
import type { Span } from '../types/index.js';
import type { ShadowOptions } from '../binding/index.js';
import { CodeWriter } from './writer.js';
import { type AssetLinker } from './assets.js';
import {
  componentPropsExpr,
  hasHostAttrs,
  writeElementAttrs,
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
import { emitItems, type EmitItem, type TextRun } from './runs.js';
import { closesBody, isConstructNode, markerSites, textMayFollow } from './marker.js';
import { adoptListOf, type ProjectAdopt } from './project-styles.js';
import { awaitedField, blocksOf, loopHead, rawChild, type LoopNode } from './constructs.js';
import { EMPTY_CONTROLS, type ControlPlan, type MarkerSite } from './controls.js';
import { writeStamp, type SourceStamp } from './source-locations.js';
import { headScriptNeeds } from './parts.js';

/** `render` + PascalCase of a `prefix-name` tag: `app-button` → `renderAppButton`. */
export const renderName = (tag: string): string =>
  'render' + tag.split('-').map((s) => (s ? s[0]!.toUpperCase() + s.slice(1) : '')).join('');

/** Wrap a CSS/text body in a template literal, escaping backticks, backslashes and `${`. */
export const tpl = (s: string): string => '`' + s.replace(/[`\\$]/gu, '\\$&') + '`';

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
  // it is a statement of the render body, at the point the template writes it. It used to sit
  // here as `'none'` beside `@code`, on the grounds that both are "hoisted by module.ts" —
  // true of `@code`, whose region IS the module, and false of this one, which is hoisted
  // nowhere and so ran nowhere. A block that never runs is the reason a `@while` cannot
  // advance its cursor from its body.
  'inline-code': 'inline-code',
  code: 'none',
  // A `@section` is collected by SDD-21 through another door — the layout reads it by name
  // and calls it back where `@RenderSection` sits; painting it in place would render it twice.
  section: 'none',
  // The two nodes of SDD-29 never reach a correct build: the expansion replaces every
  // `@render` with the markup it names and drops every `@snippet` before the semantic pass
  // runs (§4.8). What DOES reach here is a call the expansion refused — an unresolved name,
  // a wrong arity, a cycle — which is left inert on purpose, with its diagnostic already
  // reported. Painting it is not possible (there is no markup to paint) and erroring twice
  // about it helps nobody.
  snippet: 'none',
  render: 'none',
  // The component's `<style>` body is the component's stylesheet (`module.ts`), and a `<script>`
  // body is opaque author text: neither is a node this walk fabricates.
  'style-content': 'none',
  'raw-text': 'none',
  // Document-level lexical nodes. The page's doctype is written by the serializer, not by build
  // statements, and CDATA only exists inside foreign content.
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
  readonly w: CodeWriter;
  /** Whether a tag is a component of the graph — what decides host vs plain element. */
  readonly isComponent: (tag: string) => boolean;
  readonly linker: AssetLinker;
  /**
   * The name of the layout's slots object (SDD-21 §4.5). When given, the layout directives
   * resolve to calls on it — `@RenderBody()` becomes `route.body($dom, parent)`. When
   * absent (a page, a component), a directive emits nothing: it was already reported as out
   * of place by SDD-10, and the emit must not invent markup for it.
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
   * root with `delegatesFocus`, which serializes as `shadowrootdelegatesfocus` on the
   * template — without it a `<label for>` outside focuses the host and not the input inside.
   *
   * Required, with no default, for the same reason `hydratable` is: it is a fact about the
   * whole graph, and a defaulted empty set would let a caller forget it and emit a
   * control-component that is silently not labelable.
   */
  readonly formAssociated: ReadonlySet<string>;
  /**
   * The id each control-component's shadow root forwards references to — its FIELD (decision
   * 132) — which the serializer writes as `shadowrootreferencetarget` on the template. Empty by
   * default: a tag with no entry opens its shadow root with no bridge.
   */
  readonly bridges?: ReadonlyMap<string, string>;
  /**
   * The options each component's author wrote on its root template (SDD-57 §6.9), which the
   * serializer writes back on the template it opens. Required, as the sets above are: a fact
   * about the whole graph that a defaulted empty map would let a caller forget.
   */
  readonly shadowOptions: ReadonlyMap<string, ShadowOptions>;
  /**
   * The tags that carry a shared stylesheet (BUG-31 §T4). A host outside this set gets no
   * `data-fud-adopt`, and the serializer reads that absence to leave
   * `shadowrootadoptedstylesheets` off its template too: one decision, both outputs.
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
   * the component adjusts. The other way round, a component could not override the guide
   * without raising specificity.
   *
   * Required, like the three sets above and for the same reason: it is a fact about the
   * PROJECT, so a caller that could forget it would emit a document whose components
   * quietly adopt nothing. A function that answers `''` for everyone is the honest value for
   * a project with no guide, and it is what every emit that is not a project build passes.
   *
   * By TAG since SDD-43 §4.6: two components of one page can belong to two packages, and
   * each adopts the guides of its own chain.
   */
  readonly projectAdopt: ProjectAdopt;
  /**
   * The sheets each tag wears as files, joined (SDD-73 §3.5): with it, a host carries
   * `data-fud-sheets` in place of `data-fud-adopt`, and the serializer ends its template with a
   * `<link>` per sheet. Absent, and hosts adopt by specifier, as ever.
   */
  readonly sheets?: (tag: string) => string;
  /**
   * The `PageParts` of a page that goes out in parts (SDD-70), by the name of its variable.
   * Absent everywhere an `@await` cannot be — a component, a layout — where one is `FUD1322`
   * already and paints nothing.
   */
  readonly parts?: string;
}

/**
 * Whether a list holds, at any depth, a point where the page is cut or the route writes in: an
 * `@await` of this file, or a hole of a layout (SDD-70 §4.2). An element above one is appended
 * to its parent BEFORE its content is built, so a part sent from inside it finds it in the tree.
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
const HOLES: ReadonlySet<string> = new Set(['render-body', 'render-section']);


export class MarkupEmitter {
  readonly #source: string;
  readonly #w: CodeWriter;
  readonly #isComponent: (tag: string) => boolean;
  readonly #linker: AssetLinker;
  readonly #slots: string | undefined;
  readonly #signals: ReadonlySet<string>;
  readonly #declared: (tag: string) => PropTarget | undefined;
  readonly #hydratable: ReadonlySet<string>;
  readonly #ioc: string;
  readonly #controls: ControlPlan;
  readonly #formAssociated: ReadonlySet<string>;
  readonly #bridges: ReadonlyMap<string, string>;
  readonly #shadowOptions: ReadonlyMap<string, ShadowOptions>;
  #summaries = false;
  readonly #styled: ReadonlySet<string>;
  readonly #projectAdopt: ProjectAdopt;
  readonly #sheets: ((tag: string) => string) | undefined;
  readonly #used = new Set<string>();
  readonly #stamp: SourceStamp | undefined;
  /** The slot the roots of the walk in progress are stamped with (SDD-48), if any. */
  #rootSlot: { readonly parent: string; readonly name: string } | undefined;
  /** Whether each outermost construct leaves an anchor behind it — a layout (SDD-48). */
  readonly #anchors: boolean;
  readonly #parts: string | undefined;
  #constructDepth = 0;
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
    this.#at = rootContext(
      options.space ?? 'collapse',
      options.container ?? 'unknown',
      options.boxes ?? NO_BOXES,
    );
    this.#signals = options.signals ?? new Set();
    this.#declared = options.declared ?? (() => undefined);
    this.#hydratable = options.hydratable;
    this.#ioc = options.ioc ?? '$ioc';
    this.#controls = options.controls ?? EMPTY_CONTROLS;
    this.#formAssociated = options.formAssociated;
    this.#bridges = options.bridges ?? new Map();
    this.#shadowOptions = options.shadowOptions;
    this.#styled = options.styled;
    this.#projectAdopt = options.projectAdopt;
    this.#sheets = options.sheets;
  }

  /**
   * Whether the walk painted a summary: the module then imports `summaryEntriesOf` from
   * `@fudic/forms`, the one function that decides the list on both ends (BUG-42 §4.6).
   */
  get summaries(): boolean {
    return this.#summaries;
  }

  /** The child component tags rendered so far, in first-use order (for ES imports). */
  get used(): ReadonlySet<string> {
    return this.#used;
  }

  /**
   * As `emitChildren`, for the roots of a hole its layout puts in the named slot `slot`
   * (SDD-48): every element appended straight under `parent` gets `slot="<slot>"`.
   */
  emitSlotted(children: readonly HtmlContent[], parent: string, slot: string, follows = false): void {
    this.#rootSlot = { parent, name: slot };
    this.emitChildren(children, parent, follows);
    this.#rootSlot = undefined;
  }

  /**
   * Emit the build statements for a child list, appending each under `parent`.
   *
   * The list is walked as ITEMS, not as nodes: adjacent text and interpolation siblings
   * are coalesced into one run, because that is the tree the browser will hand back after
   * the markup makes the round trip (see `runs.ts`). Emitting them one by one would build
   * a server tree the client cannot adopt.
   */
  emitChildren(children: readonly HtmlContent[], parent: string, follows = false): readonly EmitItem[] {
    const items = emitItems(this.#source, children, this.#at);
    // The comments the DOM gets (SDD-30 §3.4, `marker.ts`). They are painted HERE too, and by
    // the same rule: two runs only blocks separate come back from HTML as one text node, so the
    // client needs a boundary — and a boundary the server did not paint is a node of difference
    // between the two trees, which is a hydration that adopts nothing.
    const marks = new Set(markerSites(items).map((site) => site.at));
    items.forEach((item, i) => {
      if (marks.has(i)) {
        const v = this.#fresh();
        this.#w.line(`const ${v} = $dom.comment(''); $dom.append(${parent}, ${v});`);
      }
      if (item.kind === 'run') this.#run(item, parent);
      // Where the item sits in its level is what a construct's body needs: its own edges
      // are the container's only when nothing renders on that side of it (BUG-21 §4.2.b).
      else {
        // Whether text may follow it is what decides if a body of it closes with a comment.
        const follow = isConstructNode(item.node) && textMayFollow(items, i, follows);
        this.#emit(item.node, parent, bodyContext(this.#at, i === 0, i === items.length - 1), follow);
      }
    });
    return items;
  }

  /** One coalesced text run — one node, because that is what the parser will give back. */
  #run(run: TextRun, parent: string): void {
    const v = this.#fresh();
    // Collapsed here, on the AST, not by a pass over the generated HTML (BUG-07 §4.1) —
    // and the run REACHING this method is already the decision of BUG-21: `emitItems` left
    // out the whitespace runs it could prove render nothing, and left in every one it could
    // not. Whatever arrives here becomes a node, and the same node the client clones.
    this.#w.mappedLine(`const ${v} = $dom.text(`, ...run.value, `); $dom.append(${parent}, ${v});`);
  }

  /**
   * Emit the build statements for a node and append it under `parent`. `body` is the context
   * a CONSTRUCT's branches are written in — the level's own, narrowed to where this item sits.
   */
  #emit(node: HtmlContent, parent: string, body: RunContext, follow = false): void {
    switch (SERVER_ROLE[node.type]) {
      case 'element':
        this.#element(node as ElementNode, parent);
        return;
      case 'if':
        this.#construct(parent, () => this.#if(asIf(node), parent, body, follow));
        return;
      case 'loop':
        this.#construct(parent, () => this.#loop(asLoop(node), parent, body, follow));
        return;
      case 'switch':
        this.#construct(parent, () => this.#switch(asSwitch(node), parent, body, follow));
        return;
      case 'render-body':
        // `@RenderBody()`: the route appends its nodes under the SAME parent, with the
        // layout's own `$dom` — one tree, one serialization (SDD-21 §4.5). Delegated with
        // `yield*`: a route with `@await` sends its parts from inside it (SDD-70 §4.2).
        if (this.#slots) this.#w.line(`yield* ${this.#slots}.body($dom, ${parent});`);
        return;
      case 'render-section': {
        if (this.#slots) {
          const name = asRenderSection(node).name;
          this.#w.line(`yield* ${this.#slots}.section(${JSON.stringify(name)}, $dom, ${parent});`);
        }
        return;
      }
      case 'await':
        this.#await(node as unknown as AwaitNode, parent, body, follow);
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
   * The body of a data `<script>`, verbatim (decision 129).
   *
   * No Razor and no escaping: decision 43 made a `<script>` raw for the lexer, so `@context`
   * and `@type` — the two keys JSON-LD is built out of — arrive here as the four characters
   * the author typed. Escaping the text would be worse than dropping it: `&quot;` inside a
   * `<script>` is not a quote to a JSON parser, it is six characters of garbage.
   */
  #rawBody(el: ElementNode, v: string): void {
    for (const child of el.children) {
      if (child.type !== 'raw-text') continue;
      this.#w.line(`$dom.append(${v}, $dom.text(${JSON.stringify(child.value)}));`);
    }
  }

  /**
   * The content of an element: its children, or — when an `@raw(…)` owns it whole — the HTML
   * that value writes (decision 18). `setHtml` is the adapter's, and it applies `htmlOf`, the
   * same function the browser's applies, so the two sides paint the same tree.
   */
  #content(el: ElementNode, v: string): void {
    const raw = rawChild(el);
    if (raw === null) {
      this.emitChildren(el.children, v);
      return;
    }
    this.#w.mappedLine(`$dom.setHtml(${v}, (`, { text: this.#slice(raw.expr.expr), src: raw.expr.expr.start }, `));`);
  }

  #fresh(): string {
    return `$n${this.#id++}`;
  }

  #slice(sp: Span): string {
    return this.#source.slice(sp.start, sp.end);
  }

  #element(el: ElementNode, parent: string): void {
    const v = this.#fresh();
    // `white-space` inherits, so the context is a stack, not a per-node lookup: entering a
    // `<pre>` puts everything below it in preserve until the walk leaves again — and the
    // box the children fall in is derived by the SHARED `childrenContext`, so the client
    // branch cannot derive a different one (BUG-21 §4.5).
    const outer = this.#at;
    const isComponent = this.#isComponent(el.name);
    this.#at = childrenContext(outer, el, isComponent);
    // In the tree BEFORE its content when a part may be sent from inside it (SDD-70 §4.2): an
    // `@await` of a page, or a layout's hole a route may cut in. Same tree, same bytes.
    const early =
      (this.#parts !== undefined && holdsCut(el.children, AWAITS)) ||
      (this.#slots !== undefined && holdsCut(el.children, HOLES));
    const attach = (): void => {
      // A root of a hole the layout slots (SDD-48): the layout named the slot, the route wrote
      // siblings, and each of them carries the name. A construct keeps the same `parent`, so
      // what a branch or a loop writes at the root is stamped too.
      if (this.#rootSlot !== undefined && this.#rootSlot.parent === parent) {
        this.#w.line(`$dom.setAttr(${v}, 'slot', ${JSON.stringify(this.#rootSlot.name)});`);
      }
      this.#w.line(`$dom.append(${parent}, ${v});`);
    };
    if (isComponent) {
      this.#used.add(el.name);
      const s = this.#fresh();
      this.#w.line(`const ${v} = $dom.element(${JSON.stringify(el.name)});`);
      writeStamp(this.#w, this.#stamp, el, v);
      // Identity first, and the pre-order of §3.2 falls out of the walk: the host is
      // fabricated before this emitter descends into its shadow and before its light DOM,
      // so the counter in the adapter hands out `0,1,2,…` in exactly that order.
      if (this.#hydratable.has(el.name)) this.#w.line(`$dom.claim(${v});`);
      // The <template>'s shadowrootadoptedstylesheets is consumed by the parser and gone
      // from the DOM; project the specifier onto the host as data-fud-adopt so the style
      // polyfill can read it (SDD-18 D-6). The native attribute still rides the template.
      // Prefixed for the same reason as `data-fud-id`: `data-*` is the author's vocabulary,
      // and an unprefixed marker is a name we do not own.
      //
      // Only when there IS something to adopt (BUG-31 §T4, widened by SDD-42 §4.4). The
      // marker is what the serializer reads to decide the template's own attribute, so a
      // component that adopts nothing announces no sheet anywhere and the polyfill never
      // builds an empty one for it.
      //
      // The condition used to be *this component has CSS*; it is now *its adopted list is
      // empty*, and with no project guide the two say the same thing — which is why the
      // output of every project that had none is unchanged.
      // With `css: "link"` the same decision names files (SDD-73 §3.5): `data-fud-sheets`.
      const [marker, adopt] =
        this.#sheets === undefined
          ? ['data-fud-adopt', adoptListOf(this.#projectAdopt, el.name, this.#styled.has(el.name))]
          : ['data-fud-sheets', this.#sheets(el.name)];
      if (adopt !== '') {
        this.#w.line(`$dom.setAttr(${v}, '${marker}', ${JSON.stringify(adopt)});`);
      }
      // The host's own attributes — its `.prop`s and its plain HTML ones (BUG-16 §4.1).
      // Level 1 is HTML with no JS, so this is the only place they can live.
      this.#elementAttrs(el, v, true);
      // A control-component host that a marker or a summary describes from outside, and the id a
      // summary links to (BUG-42 §4.7, §4.9): the relay carries both to its input.
      this.#controlAttrs(el, v);
      // A marker can be a component host too — `<app-error error=@f.email>` — and it needs the
      // same id as a native one, or the `aria-describedby` that names it points at nothing.
      this.#markerAttrs(el, v);
      // A control-component's shadow root delegates focus, and the serializer turns that into
      // `shadowrootdelegatesfocus` on the template (SDD-34 §4.5). The bridge its author wrote —
      // any component's, not only a control-component's — becomes `shadowrootreferencetarget`
      // (decision 132). Each argument is only written when it says something: a page with
      // neither keeps the bytes it had.
      const bridge = this.#bridges.get(el.name);
      const options = this.#shadowOptions.get(el.name);
      // The options its author wrote on the template (SDD-57 §6.9) travel too, after the two
      // above and only when one of them is set: trailing defaults are not written.
      const args = [
        String(this.#formAssociated.has(el.name) || options?.delegatesFocus === true),
        bridge === undefined ? 'undefined' : JSON.stringify(bridge),
        String(options?.clonable === true),
        String(options?.serializable === true),
      ];
      while (args.at(-1) === 'false' || args.at(-1) === 'undefined') args.pop();
      const init = args.length === 0 ? '' : `, ${args.join(', ')}`;
      this.#w.line(`const ${s} = $dom.attachShadow(${v}${init});`);
      this.#w.line(
        `${renderName(el.name)}($dom, ${s}, ${componentPropsExpr(this.#source, el, this.#signals, this.#declared(el.name))}, ${this.#ioc});`,
      );
      if (early) attach();
      this.#content(el, v); // light DOM (projected by <slot>)
      // A marker host's text goes into its light DOM, where the component's `<slot>` paints it.
      this.#markerText(el, v);
    } else {
      this.#w.line(`const ${v} = $dom.element(${JSON.stringify(el.name)});`);
      writeStamp(this.#w, this.#stamp, el, v);
      this.#elementAttrs(el, v, false);
      // A `<script>` the page runs carries the response's nonce in the body as in the head
      // (finding 97): under `'strict-dynamic'` one without it does not load. A route and a layout
      // render with `io` in scope; a component does not, and a script in a shadow root never runs.
      if (this.#slots !== undefined && headScriptNeeds(el) !== null) {
        this.#w.line(`if (io.nonce) $dom.setAttr(${v}, 'nonce', io.nonce);`);
      }
      this.#controlAttrs(el, v);
      this.#markerAttrs(el, v);
      if (early) attach();
      // A data `<script>` — JSON-LD or an import map (decision 129) — carries its body
      // VERBATIM, and it is the one place a `raw-text` becomes a node. The generic walk cannot
      // do this: `raw-text` knows the element it belongs to and not its `type`, and the `type`
      // is the whole question. So the element decides, which is also what keeps `<style>` out
      // of it — a `<style>` body is the component's stylesheet and travels by another door.
      // So does a script of a route or a layout (finding 50): `script-body` lets one carry a body
      // only there, outside every block, and it runs inline with the nonce written above.
      if (dataScriptType(el) !== undefined || (this.#slots !== undefined && headScriptNeeds(el) !== null)) {
        this.#rawBody(el, v);
      } else this.#content(el, v);
      this.#markerText(el, v);
    }
    this.#at = outer;
    if (!early) attach();
  }

  /**
   * The accessibility wiring of a bound element, written into the MARKUP (§4.3, BUG-41 §4.3).
   *
   * `aria-describedby` is written ALWAYS when the author marked a message element, whether it
   * holds text or not. Adding the reference only when an error appears is what makes some
   * screen readers fail to announce it: the relationship has to exist before the text does.
   *
   * `aria-invalid` is written HERE when the form is rendered with errors already on it — a 422
   * the server published with `$setErrors`. That is the whole of §4.3: a form with errors is
   * accessible with **zero JavaScript**, and the client, hydrating over this same HTML,
   * produces byte for byte the same thing (§6.10).
   */
  #controlAttrs(el: ElementNode, v: string): void {
    // The id the compiler gives an element of the author's that has none: a field a summary
    // links to, or the field of this control-component (BUG-42 §3.3, §3.4).
    const id = this.#controls.ids.get(el);
    if (id !== undefined) this.#w.line(`$dom.setAttr(${v}, 'id', ${JSON.stringify(id)});`);
    const site = this.#controls.sites.get(el);
    if (site === undefined) return;
    if (site.describedBy !== '') {
      this.#w.line(`$dom.setAttr(${v}, 'aria-describedby', ${JSON.stringify(site.describedBy)});`);
    }
    if (site.noValidate) this.#w.line(`$dom.setAttr(${v}, 'novalidate', '');`);
    if (site.accept !== undefined) this.#w.line(`$dom.setAttr(${v}, 'accept', ${JSON.stringify(site.accept)});`);
    if (site.target.kind !== 'value') return;
    // Touched, exactly as the client's effect asks: an untouched field is unfilled, not wrong,
    // and the two branches cannot disagree about that or the hydration would repaint.
    this.#w.line(
      `if (${site.node}.touched() && ${site.node}.errors()) $dom.setAttr(${v}, 'aria-invalid', 'true');`,
    );
  }

  /**
   * What the compiler adds to the author's `error` marker: the `id` the bound element points
   * at, when the author wrote none, and `aria-live` on a form's summary.
   *
   * A live region announces what CHANGES inside it, so it has to be there before the text is
   * (§4.4). `polite`, because a form error is not an interruption.
   */
  #markerAttrs(el: ElementNode, v: string): void {
    const marker = this.#controls.markers.get(el);
    if (marker === undefined) return;
    if (marker.writesId) this.#w.line(`$dom.setAttr(${v}, 'id', ${JSON.stringify(marker.id)});`);
    if (marker.live) this.#w.line(`$dom.setAttr(${v}, 'aria-live', 'polite');`);
    // A summary with `fields` is where a failed submit sends the focus (BUG-42 §4.7).
    if (marker.links !== null) this.#w.line(`$dom.setAttr(${v}, 'tabindex', '-1');`);
  }

  /**
   * The message a marker holds at render time — a 422 already published, or nothing.
   *
   * It is a node of the server's tree like any other, and that is the point: the runtime only
   * ever writes its text (decision 113), so a hydrated form and a server-rendered one have the
   * same markup, and with it the same accessibility.
   */
  #markerText(el: ElementNode, v: string): void {
    const marker = this.#controls.markers.get(el);
    if (marker === undefined) return;
    this.#w.line(`{`);
    this.#w.indent();
    if (marker.attr === 'summary') this.#summaryList(marker, v);
    else {
      this.#w.line(`const $e = ${marker.text};`);
      this.#w.line(`if ($e) $dom.append(${v}, $dom.text($e));`);
    }
    this.#w.dedent();
    this.#w.line(`}`);
  }

  /**
   * The list a summary holds at render time (BUG-42 §4.6), built node by node from the entries
   * `@fudic/forms` decides — the same function whose markup the client's effect writes, so the
   * list is decided once for both ends. Nothing to say: no child at all, so `:empty` holds.
   */
  #summaryList(marker: MarkerSite, v: string): void {
    this.#summaries = true;
    const links = marker.links === null ? 'null' : JSON.stringify(marker.links);
    this.#w.line(`const $l = summaryEntriesOf(${marker.node}, ${JSON.stringify(marker.id)}, ${links});`);
    this.#w.line(`if ($l.length > 0) {`);
    this.#w.indent();
    this.#w.line(`const $u = $dom.element('ul');`);
    this.#w.line(`for (const $i of $l) {`);
    this.#w.indent();
    this.#w.line(`const $li = $dom.element('li');`);
    this.#w.line(`if ('href' in $i) {`);
    this.#w.indent();
    this.#w.line(`$dom.setAttr($li, 'id', $i.id);`);
    this.#w.line(`const $a = $dom.element('a');`);
    this.#w.line(`$dom.setAttr($a, 'href', $i.href);`);
    this.#w.line(`$dom.append($a, $dom.text($i.text));`);
    this.#w.line(`$dom.append($li, $a);`);
    this.#w.dedent();
    this.#w.line(`} else $dom.append($li, $dom.text($i.text));`);
    this.#w.line(`$dom.append($u, $li);`);
    this.#w.dedent();
    this.#w.line(`}`);
    this.#w.line(`$dom.append(${v}, $u);`);
    this.#w.dedent();
    this.#w.line(`}`);
  }

  /** Write the body of one branch of a construct, in the context that branch sits in. */
  /**
   * One construct, and — in a LAYOUT, for the outermost construct of a run of siblings — the
   * anchor that follows it (SDD-48).
   *
   * A construct writes a number of elements nobody can know before it runs, and the route's
   * chunk crosses the layout counting elements (SDD-39 §4.3). So the layout leaves a comment
   * behind each one, and the chunk jumps to it instead of counting (`compose.ts`). Only the
   * outermost: an inner construct's anchor would land among the siblings of the outer one's
   * output, and the chunk looks for the anchors of ONE level by their order.
   */
  #construct(parent: string, write: () => void): void {
    this.#constructDepth++;
    write();
    this.#constructDepth--;
    if (this.#anchors && this.#constructDepth === 0) {
      const v = this.#fresh();
      this.#w.line(`const ${v} = $dom.comment(${JSON.stringify(LAYOUT_ANCHOR)}); $dom.append(${parent}, ${v});`);
    }
  }

  #branch(children: readonly HtmlContent[], parent: string, body: RunContext, follow: boolean): void {
    const outer = this.#at;
    this.#at = body;
    // A body whose last node may be text closes with a comment (`marker.ts`), or that text
    // would be one node with whatever text follows the block in the HTML.
    if (closesBody(this.emitChildren(children, parent, follow)) && follow) {
      const v = this.#fresh();
      this.#w.line(`const ${v} = $dom.comment(''); $dom.append(${parent}, ${v});`);
    }
    this.#at = outer;
  }

  #if(node: IfNode, parent: string, body: RunContext, follow: boolean): void {
    node.branches.forEach((branch, i) => {
      const head = i === 0 ? 'if' : '} else if';
      this.#w.mappedLine(`${head} (`, { text: this.#slice(branch.header.inner), src: branch.header.inner.start }, ') {');
      this.#w.indent();
      this.#branch(branch.body, parent, body, follow);
      this.#w.dedent();
    });
    if (node.elseBody) {
      this.#w.line('} else {');
      this.#w.indent();
      this.#branch(node.elseBody, parent, body, follow);
      this.#w.dedent();
    }
    this.#w.line('}');
  }

  /**
   * `@foreach` / `@for` / `@while` — one loop, three headers.
   *
   * The header is spliced WHOLE from the source (decision 93) by the same `loopHead` the
   * client uses, and anchored at the author's offset. The body goes out under the SAME
   * `parent`: a block is not a level of the DOM. Its node variables are `const` inside the
   * loop's braces, so every turn declares its own and there is nothing else to do — the
   * server builds and serializes, it does not reconcile.
   *
   * The `key` is NOT read here, and that is the whole difference between the two branches:
   * row identity belongs to the client's reconciliation (§4.4).
   */
  #loop(loop: LoopNode, parent: string, body: RunContext, follow: boolean): void {
    const head = loopHead(loop, this.#source);
    // `while (` or `for (` — the keyword holds no parenthesis, so the first one is the head's.
    const open = head.slice(0, head.indexOf('(') + 1);
    // A loop with an `@empty` remembers whether it turned at all (SDD-61 §4.4.3), and paints
    // that block, in the loop's place, when it did not.
    const turned = loop.empty === undefined ? undefined : this.#fresh();
    if (turned !== undefined) this.#w.line(`let ${turned} = false;`);
    this.#w.mappedLine(open, { text: this.#slice(loop.header.inner), src: loop.header.inner.start }, ') {');
    this.#w.indent();
    if (turned !== undefined) this.#w.line(`${turned} = true;`);
    this.#branch(loop.body, parent, body, follow);
    this.#w.dedent();
    this.#w.line('}');
    if (loop.empty === undefined) return;
    this.#w.line(`if (!${turned}) {`);
    this.#w.indent();
    this.#branch(loop.empty.body, parent, body, follow);
    this.#w.dedent();
    this.#w.line('}');
  }

  /**
   * `@await data.users { … } @catch (e) { … }` (SDD-70 §4.2).
   *
   * The page is cut here: the part built so far goes out with its block and its marker, and
   * the buffer is flushed. Then the field is awaited — already settled by `runLoad`, so it
   * never throws — and its body is painted at the SAME insertion point, with `data` holding
   * the value under the field's own name; or its `@catch`, with the `Problem`. With no
   * `@catch` the part stays empty and the error goes where the server's errors go.
   *
   * Where there are no parts (a component, a layout) it paints nothing: it is `FUD1322`.
   */
  #await(node: AwaitNode, parent: string, body: RunContext, follow: boolean): void {
    const field = awaitedField(node, this.#source);
    if (this.#parts === undefined || field === undefined) return;
    const settled = this.#fresh();
    const outer = this.#fresh();
    // Cut at the insertion point: it and its ancestors stay open, the rest is finished.
    this.#w.line(`yield* ${this.#parts}.cut(${parent});`);
    this.#w.line(`const ${settled} = await data.${field};`);
    this.#w.line(`${this.#parts}.field(${JSON.stringify(field)}, ${settled});`);
    this.#w.line(`if ('ok' in ${settled}) {`);
    this.#w.indent();
    this.#w.line(`const ${outer} = data;`);
    this.#w.line('{');
    this.#w.indent();
    this.#w.line(`const data = { ...${outer}, ${field}: ${settled}.ok };`);
    this.#branch(node.body, parent, body, follow);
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
    this.#branch(node.catch.body, parent, body, follow);
    this.#w.dedent();
    this.#w.line('}');
  }

  /**
   * `@switch` — one arm per `case`, in source order, `default` included.
   *
   * Two things the shape depends on. `break` is written in EVERY arm, the last one too:
   * decision 14 says there is no fall-through and each `SwitchCase` carries an independent
   * body, so without it one match would paint two arms. And every arm gets braces, because
   * the body declares `const $nN` and the lexical scope of a bare `case` is the whole
   * `switch` — the ids are unique per emission, so today nothing would collide, and the
   * braces are there so it does not depend on that (SDD-30 §4.1).
   */
  #switch(node: SwitchNode, parent: string, body: RunContext, follow: boolean): void {
    this.#w.mappedLine(
      'switch (',
      { text: this.#slice(node.header.inner), src: node.header.inner.start },
      ') {',
    );
    this.#w.indent();
    for (const branch of node.cases) {
      if (branch.test === undefined) this.#w.line('default: {');
      else this.#w.mappedLine('case ', { text: this.#slice(branch.test), src: branch.test.start }, ': {');
      this.#w.indent();
      this.#branch(branch.body, parent, body, follow);
      this.#w.line('break;');
      this.#w.dedent();
      this.#w.line('}');
    }
    this.#w.dedent();
    this.#w.line('}');
  }

  /**
   * The component's OWN host wrapper — the identity tag of decision 75 — on the server side of
   * BUG-32 T2. Its bindings reached neither branch before: the structuring pass reads a couple
   * of attributes off it by name and the walk starts INSIDE the `<template>`, so an attribute
   * written there was dropped without a line of output and without a diagnostic.
   *
   * Attributes only, because the server has no hookup: an `@event` on the host is the client
   * branch's, exactly as it is on any other element.
   *
   * `$host` is reached through the shadow and not passed in, because `render` is called with
   * the shadow root: `attachShadow` is what leaves the link, and both adapters implement the
   * inverse. Written into the markup body, so it lands after the props, the inert reactives
   * and the neutral zone the value may read.
   */
  emitHost(el: ElementNode): void {
    if (!hasHostAttrs(this.#source, el)) return;
    this.#w.line('const $host = $dom.host($shadow);');
    this.#elementAttrs(el, '$host', false);
  }

  #elementAttrs(el: ElementNode, v: string, isComponent: boolean): void {
    const declared = isComponent ? this.#declared(el.name) : undefined;
    const host: HostContext = {
      isComponent,
      signals: this.#signals,
      ...(declared === undefined ? {} : { declared }),
    };
    writeElementAttrs(this.#source, el, v, this.#w, this.#linker, host);
  }
}
