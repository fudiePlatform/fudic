/**
 * Markup codegen for the CLIENT branch (SDD-15 §4.3, §4.6, SDD-85 §4.2). One walk over the AST
 * writing every body at once — the template, the two adoptions and the hookup — because
 * computing them separately is how they drift out of alignment, and alignment is the whole
 * contract: `h` adopts exactly the tree the server built, and `c` adopts exactly the tree the
 * template clones.
 *
 * - **template** — the HTML of this walk's nodes with every value empty and every block closed
 *   (`template-html.ts`). Creating is cloning it: no `c` builds an element by hand.
 * - **adopt** — an ELEMENT cursor: `$dom.firstElementChild` to enter a level,
 *   `$dom.nextElementSibling` to advance. Never `querySelector`, never an index. It is written
 *   twice, line for line: `h` over what the server painted, with its blocks painted too, and
 *   `c` over the clone, with every block closed — so `c` creates its blocks instead of
 *   adopting them (SDD-85 §4.3), and the text a closed block leaves with text on both sides is
 *   created in its place, because a closed block is no boundary between two texts.
 * - **hook up** — the listeners of an element's `@event` / `bus:` bindings, which is the
 *   one body the two paths SHARE: `$s()` runs whichever way the instance came alive. It
 *   comes in through the same door as the others because it is the same fact about the
 *   same element, and `attrs.ts` goes on ignoring those bindings — the split it describes
 *   between attribute and hookup does not change, it just stops having an empty side.
 *
 * **Why the cursor counts elements and not nodes.** A tree that goes through HTML and back
 * does not preserve text-node boundaries: `text("a")` beside `text("b")` serializes to `ab`
 * and the parser hands back ONE node. A cursor that counts every node is therefore off by
 * one the first time a closed `@if` leaves two whitespace texts adjacent — which is nearly
 * every template. Elements have no such ambiguity: they survive the round trip one for one,
 * and the same condition takes the same branch on both paths, so the cursor advances in
 * step. Formatting whitespace is not something to locate; it is something nobody will ever
 * touch.
 *
 * **Text is reached from the element beside it, never counted.** A run that needs a
 * reference is anchored to the cursor's `previousSibling` (or the level's last node when no
 * element is left). Runs are coalesced into one node each (`runs.ts`), which is exactly what
 * makes that anchor land: one emitted run, one DOM node.
 *
 * **Control flow is not written here.** The five constructs, and `@await`, are blocks with a
 * life of their own (SDD-30) and go to the `BlockSink`: this module hands one the level it sits
 * in, what follows it and its anchor, and writes nothing about it itself.
 */

import { dataScriptType } from '../html/index.js';
import type {
  HtmlContent,
  ElementNode,
  AttributeValuePart,
  InlineCodeNode,
  RawTextNode,
} from '../html/index.js';
import type { ControlConstruct } from '../control/index.js';
import type { RazorExpression } from '../at/index.js';
import type { Span } from '../types/index.js';
import { classifyAttribute, crossing, CONTROL_PROP } from '../binding/index.js';
import type { ControlSite } from './controls.js';
import { Adopted, CodeWriter, here, Siblings, type LinePart, type ListPart } from './writer.js';
import { type AssetLinker } from './assets.js';
import {
  crossingExpr,
  hasHostBindings,
  readsMember,
  readsMoving,
  ruledProps,
  spreadProps,
  spreadReadsMoving,
  valueReadsMember,
  writeElementAttrs,
  type HostContext,
  type LiteralSink,
  type PropTarget,
  type ValueSink,
} from './attrs.js';
import { blocksOf, headerReads, rawChild, refTarget } from './constructs.js';
import { hoistInlineCode } from './hoist.js';
import { closesBody, isConstructAt, isConstructNode, markerSites, textMayFollow, type MarkerSite } from './marker.js';
import { adoptListOf, type ProjectAdopt } from './project-styles.js';
import { SOURCE_ATTRIBUTE, type SourceStamp } from './source-locations.js';
import { childrenNamespace, elementNamespace, TemplateHtml, type Namespace } from './template-html.js';
import { bodyContext, childrenContext, type RunContext } from './display.js';
import { emitItems, itemEnd, itemStart, type EmitItem, type TextRun } from './runs.js';
import type { SnippetRegion } from '../expand/index.js';
import type { Prop } from './oxc-code.js';
import {
  busHandler,
  delegatedHandler,
  eventHandler,
  isDatumEvent,
  type HookupContext,
  type Rebinding,
} from './events.js';
import { FUD0291 } from '@fudic/diagnostics';

const isControl = isConstructNode;
const asControl = (node: HtmlContent): ControlConstruct => node as unknown as ControlConstruct;

/** Where one DOM level is being written: its parent on each path, and its element cursor. */
export interface Level {
  /** Whether this is the level the walk starts at: a component's shadow root, a block body, a hole. */
  readonly root: boolean;
  /** The parent node on the `h` path (`$shadow` at the component root, `$parent` in a block). */
  readonly dom: string;
  /**
   * The parent node on the `c` path: the same as `dom`, except in a block body, whose clone is
   * the fragment `$f` until `m` places it — and `null` when the body has nothing to clone, so
   * the text it creates waits in `$r` unattached.
   */
  readonly made: string | null;
  /** The level's element cursor, or `null` when no element can appear in it. */
  readonly cursor: string | null;
  /**
   * What the END of this level is, as an insertion anchor: `null` to append. A block body
   * ends where its own `$anchor` does — its nodes are the parent's children, so "after
   * everything I render" is "before what follows ME" (§3.4).
   */
  readonly end: string | null;
  /** Whether this is the root of a block body: it may close with a comment, and has a `t`. */
  readonly body?: true;
  /** Whether text may come right after the end of this level (`marker.ts`, `textMayFollow`). */
  readonly follows?: true;
}

/**
 * The first element of a component's root, on each path: the clone's first, and the first the
 * server painted after the `<link>`s its sheets open the root with (SDD-73 §3.5).
 */
export interface RootStart {
  readonly cursor: string;
  readonly created: string;
  readonly painted: string;
}

/** What a root of a walk is: one of its own nodes, or a construct nested at its level. */
export type RootItem =
  | { readonly kind: 'node'; readonly name: string }
  | { readonly kind: 'block'; readonly registry: string };

/**
 * What still lies ahead of an item in its level — the two facts an anchor depends on.
 * `element` is a GUARANTEE (an element outside any construct), so where it holds the
 * cursor cannot be null; `any` only says something ahead might still render a node.
 */
export interface Tail {
  readonly element: boolean;
  readonly any: boolean;
}

/** The tail of the last item of a level: a level ends at its parent's boundary. */
export const NOTHING_AHEAD: Tail = { element: false, any: false };

/** Where a construct sits, and everything the block emitter needs to place it (SDD-30 §3.4). */
export interface BlockSite {
  readonly level: Level;
  readonly tail: Tail;
  /**
   * The variable of the next node of the level, or `null` ⇒ append at the end. It is what
   * a row created by an update inserts before, and no marker is needed to find it.
   */
  readonly anchor: string | null;
  /**
   * What an UPDATE inserts before, when other constructs follow this one before `anchor`: a
   * call that answers where the first of them that renders something begins, or `anchor` when
   * none does. Without it, an `@if` that turns on after the `@switch` behind it rendered lands
   * after that `@switch` — the order of insertion, not of the source (SDD-80 §8.2.36). Absent
   * when nothing but `anchor` follows. Creation needs none: it inserts in source order.
   */
  readonly liveAnchor?: string;
  /**
   * Where the construct sits, for the walk of its BODY: the whitespace mode in force
   * (BUG-07 §4.4) and the box that holds it, with its edges already narrowed to the
   * construct's place in the level (BUG-21 §4.2.b).
   */
  readonly at: RunContext;
  /** The namespace of the level the construct sits in: its body's template is parsed in it. */
  readonly ns: Namespace;
  /** The bodies of the PARENT: where the create / adopt / update lines go. */
  readonly bodies: ClientBodies;
  /**
   * Where the `c` path MOUNTS the block it created: a line that runs once every node of the
   * level has been adopted, because the anchor the block goes before is a node the adoption
   * reaches after it. At the end of the level's own walk, or in the block's `m` for the root
   * of a block body, whose nodes only reach the tree when `m` places them.
   */
  readonly mount: CodeWriter;
  /**
   * Whether text may come right after the construct (`marker.ts`, `textMayFollow`): then a body
   * of it that ends with text closes with a comment, so the two never meet in the HTML.
   */
  readonly follow: boolean;
  /**
   * The slot the construct's roots go in, when it sits at the root of a hole its layout
   * slots (SDD-48 §4.5): the elements it builds on an update are roots of that hole too.
   */
  readonly slot?: string;
}

/** What the walk hands a control construct to. Implemented by `block.ts`. */
export interface BlockSink {
  /** Emit the construct, and give back the name of its live-instance registry (§3.6). */
  construct(node: ControlConstruct, at: BlockSite): string;
}

/**
 * A comment the DOM is given between two items of a level (§3.4, `marker.ts`): after a run that
 * constructs follow, when another run or a text they may open with comes behind them.
 */
interface Marker extends MarkerSite {
  /** The comment's own variable, when it is a root of a block: it moves with the block. */
  readonly name?: string;
  /** Where the constructs it stands in front of start, for the source map. */
  readonly src: number;
}

/** The comment that closes a block body whose last node may be text (`marker.ts`). */
interface Closing {
  /** Its variable: it is a root the block moves. */
  readonly name: string;
  /** Where the block starts, for the source map. */
  readonly src: number;
}

/** What `#texts` walks back over: one level, as the forward walk left it. */
interface TextWalk {
  readonly items: readonly EmitItem[];
  readonly names: readonly (string | undefined)[];
  /** The comments between items, by the index of the item each one stands in front of. */
  readonly markAt: ReadonlyMap<number, Marker>;
  readonly closing: Closing | undefined;
  /** The registry of each construct, by its index. */
  readonly registries: readonly (string | undefined)[];
  readonly level: Level;
  /** The variable for a node that has no name of its own, once one is needed. */
  held?: string;
}

/** A shared source of node variable names, so no two blocks of a file reuse one. */
export interface NodeIds {
  next(): string;
}

export function nodeIds(): NodeIds {
  let n = 0;
  return { next: () => `$n${n++}` };
}

/**
 * Whether this DOM LEVEL holds a node matching `pred`. A construct is not a level of its
 * own — its branches render into the same parent — so the walk descends into every branch
 * and stops at every element.
 */
function levelHas(children: readonly HtmlContent[], pred: (node: HtmlContent) => boolean): boolean {
  return children.some((child) => {
    if (pred(child)) return true;
    return blocksOf(child).some((branch) => levelHas(branch.body, pred));
  });
}

const isElement = (node: HtmlContent): boolean => node.type === 'element';

/**
 * The bodies one walk fills. `create` and `adopt` are the two alternative ways to end up
 * holding the same tree; `apply` and `hook` are the two things every instance does whichever
 * way it got there.
 */
export interface ClientBodies {
  /**
   * `c` — adopt the clone of the template with every block closed, then create the blocks: the
   * same adoption as `h`, line for line, but for the blocks and the text around them.
   */
  readonly create: CodeWriter;
  /** `h` — take the SSR nodes with an element cursor. */
  readonly adopt: CodeWriter;
  /**
   * `t` of a block, on the `h` path — find the texts at its root, backwards from the node that
   * follows it (`$e`), and give back where it begins. Its parent calls it once its own level is
   * adopted, when that node is known.
   */
  readonly texts: CodeWriter;
  /** The same texts on the `c` path, over the clone: `$in` holds it, and nothing follows them. */
  readonly made: CodeWriter;
  /** `m` of a block — put its roots in the tree, and then the blocks at its root. */
  readonly mount: CodeWriter;
  /** `$a` — put a value on a node. The ONLY body that does (BUG-12 §3.3). */
  readonly apply: CodeWriter;
  /**
   * `$a` as `h` can run it too, with `$h`: it reads every value and records it, and writes none.
   * The server painted them; what it saves is saying every expression of the view a second time.
   */
  readonly recording: CodeWriter;
  /** `$s` — hook up: the values a child receives, and the subscriptions that renew them. */
  readonly hook: CodeWriter;
  /** `u` — after `$a`, the reconciliation of every construct of this closure (§4.2). */
  readonly update: CodeWriter;
  /**
   * The declarations of the enclosing closure: `let $kN = []`, and every `const $bN = …`.
   *
   * A block function is declared where it can SEE — beside `$dom`, the props and the
   * `@code { @client }` — and that is what lets its signature carry only what an update can
   * bring it again (§3.1). A nested block lands in the closure of the block that holds it,
   * so its registry is per instance of that one and not per component.
   */
  readonly decls: CodeWriter;
  /**
   * The registries of every construct of this closure, in source order.
   *
   * `r()` walks them, and that is the second defect of §1 closing: nulling one variable per
   * node released one row of a loop and left the other N−1 — with every disposer they had
   * registered — hanging off a DOM the component no longer owns.
   */
  readonly registries: string[];
}

/**
 * What this component knows about the ones around it and about itself:
 *
 * - `childProps(tag)` — the prop order of a child component, or `undefined` when the tag is
 *   not a component. A parent needs its child's ORDER to compose the positional array `u`
 *   takes: the payload carries no schema, only values in the order the child destructures.
 * - `signals` — the names its own `@code` declares with `signal(...)`. It is what tells a
 *   reactive `.prop` from a constant one, and it is a lookup, not a heuristic.
 * - `moving` — every name whose value this component can see change: its props, the
 *   `@client` bindings it reassigns, and its signals. It is `signals` widened, and the
 *   widening is the whole of §4.6: a PROP is not a constant. A component two levels down a
 *   drilling chain hands its own child a value it received, and that value moves every time
 *   its parent updates it — a test that only asks "is it a signal?" reads it as a constant
 *   and hands it over once, forever.
 */
export interface ClientScope {
  childProps(tag: string): readonly Prop[] | undefined;
  /**
   * The shadow root of the component whose view creates a child, handed to `live` so the child
   * resolves its services through it (SDD-85, `core/hydrate/scope.ts`). A route has none: what
   * it creates is in the page's own view.
   */
  readonly creator?: string;
  /**
   * What a child declares about one of its props — the other half of `childProps`, and the
   * one that decides the FORM of the crossing (props-spec decision 153). Two questions about
   * the same child because they are asked at different moments: the order when the tuple is
   * composed, the channel when each value in it is written.
   */
  declared(tag: string): PropTarget | undefined;
  /**
   * Whether the child `tag` emits `name`: then a `@name` on its tag receives the datum, as a
   * `bus:name` does (finding 10).
   */
  emits(tag: string, name: string): boolean;
  /**
   * The CELL a callback of this component publishes, by the author's name for it — `$pK`, or
   * `undefined` when the name has none (BUG-24 §4.6).
   *
   * A signal and a function are not symmetric here, and that asymmetry is the whole of it. A
   * `signal(…)` this component declares IS its own cell: `withCells` splices `$pK ?? ` in
   * front of the author's initialiser, so the local name and the cell are one object. A
   * function has no initialiser to splice into, so its cell is a SEPARATE object that the
   * hookup fills — and the local name is then a plain function, which is not what the child
   * reads. Only the second case needs to be looked up, so only the second case is here.
   */
  cellOf(name: string): string | undefined;
  readonly signals: ReadonlySet<string>;
  readonly moving: ReadonlySet<string>;
  /**
   * The names whose MEMBERS move: the stores it imports and the forms it binds. A value read
   * through one (`.issues=@personForm.$issues()`) is handed to the child again when it moves —
   * from the same function `level.ts` makes that child hydrate with (`memberSources`).
   */
  readonly through: ReadonlySet<string>;
  /**
   * The children a page may leave as they are painted (`page-level.ts`). One that was has no `u`, and
   * needs none: what it would be handed is what it shows.
   */
  readonly mayStay: ReadonlySet<string>;
  /**
   * The tags that carry a shared stylesheet (BUG-31 §T4). The client branch creates the
   * same host the server serialized, so it writes `data-fud-adopt` under exactly the same
   * condition — a marker on one side and not the other is a tree `h` would not recognise.
   */
  readonly styled: ReadonlySet<string>;
  /**
   * The project's sheet specifiers of ONE tag, joined, in front of the component's own
   * (SDD-42 §4.1, by tag since SDD-43 §4.6). The same answer the server branch writes: a host
   * that hydrates adopting a different list than it rendered with is a component that changes
   * appearance on hydration.
   *
   * Required for the same reason `styled` is — it is a fact about the project, and the two
   * branches have to answer it identically.
   */
  readonly projectAdopt: ProjectAdopt;
  /**
   * The sheets each tag wears as files, joined (SDD-73 §3.5) — the server branch's same list.
   * With it, a created host carries `data-fud-sheets`, and the runtime ends its shadow root
   * with a `<link>` per sheet.
   */
  readonly sheets?: (tag: string) => string;
  /**
   * How many `<link>`s THIS component's shadow root opens with, its sheets as files (SDD-73
   * §3.5). The adopt path finds the root's content from its first node and its first element,
   * and in a hydrated root those are the links: it steps over them. `0` — or absent — with no
   * files.
   */
  readonly leading?: number;
  /** The server branch's `data-fud-src` stamp, written on what this branch creates. */
  readonly stamp?: SourceStamp;
}

/** One slot of a child's positional payload: the expression, and where it can move from. */
interface Slot {
  readonly expr: string;
  /** The parent signal this value reads, when there is one; absent for a constant. */
  readonly signal?: string;
  /**
   * Whether this value can move WITHOUT a signal to subscribe to — a prop the parent
   * reassigns, a reassigned `@client` binding, or a compound expression that reads a signal
   * (`@(count() + 1)` is not a bare name, so it has no `signal` to hook onto either).
   *
   * `signal` and `changes` are the two halves of the same question and are deliberately
   * exclusive: what has a signal is renewed one slot at a time by `$sub` (BUG-18 §4.1), and
   * what only has `changes` is renewed in the update pass, with the whole tuple.
   */
  readonly changes: boolean;
  /**
   * Whether the value moves only with the ROW: it reads a parameter of this block and nothing
   * else that moves. The block's `u` runs on every pass of its owner, row changed or not, so
   * this one is renewed only when a parameter really changed (`$moved`): a row that kept its
   * data must not hand its child a second payload on top of the one its signals already sent.
   */
  readonly row?: boolean;
  /**
   * Whether the value crosses by REFERENCE (props-spec decision 153): the child asked for the
   * object, so what is written into the slot is the object itself.
   *
   * It is handed over ONCE and never again, and that is not an omission — it is the whole
   * point. There is nothing to renew: parent and child hold the same cell, so the child hears
   * every change through its own subscription. The handover still happens because an instance
   * the parent CREATED at runtime has no payload to have received it in (§6, criterion 17).
   */
  readonly ref?: true;
}

/**
 * What the chunk turns out to need from `@fudic/core`, discovered while walking.
 * Shared by every emitter of a file — a block is a separate walk, but its import
 * line is the module's (SDD-31 §4.8, criterion §6.20).
 */
export interface CoreUsage {
  subscribes: boolean;
  /** Whether any walk of this file creates a component host, and so has to raise it. */
  creates: boolean;
  /**
   * Whether the chunk subscribes something it could not prove is reactive — an IMPORT.
   *
   * Its own channel, and not a flag on `subscribes`, because the two import different
   * names: `subscribe` for a declaration this file can read, `subscribeIf` for one that
   * lives in another module and has to be asked at run time.
   */
  guarded: boolean;
  /**
   * Whether any walk of this file creates a `<select>` whose value it writes, and so imports
   * `selectDefault` from `@fudic/dom` — its own piece, so a page with no `<select>` does not carry
   * it (SDD-85 decision 42). Here because it is the same question: what the walk made the module
   * import.
   */
  selects: boolean;
  /** Whether any walk gives a field with an optional control its first value, through `fieldStart`. */
  starts: boolean;
}

/** A file starts owing `@fudic/core` nothing but `FudicElement`. */
export function coreUsage(): CoreUsage {
  return { subscribes: false, creates: false, guarded: false, selects: false, starts: false };
}

export interface MarkupOptions {
  readonly source: string;
  /**
   * Where each `@render` of the file landed (SDD-95 §4.7): the markup of a call is one piece of
   * the template, the same for every call of its snippet, so the module writes it once.
   */
  readonly regions: readonly SnippetRegion[];
  readonly bodies: ClientBodies;
  readonly scope: ClientScope;
  readonly linker: AssetLinker;
  readonly sink: BlockSink;
  readonly ids: NodeIds;
  /** Where this walk records what it made the module import. */
  readonly usage: CoreUsage;
  /** The template's JS and where an unsuitable handler is reported (§4.5). */
  readonly hookup: HookupContext;
  /**
   * Where this walk starts: the whitespace mode in force (BUG-07 §4.4) and the box that
   * holds its nodes (BUG-21 §4.3). Built by whoever holds the graph and the component's
   * `<style>` — the emitter derives every context below it, and derives it with the same
   * shared function the server branch uses.
   */
  readonly at: RunContext;
  /**
   * Whether the roots of this walk need a reference each. A block's do: it moves and
   * removes them, and a static text run it cannot name is a node its `r()` would leave
   * behind. A component's do not — the browser takes its shadow root away whole.
   */
  readonly trackRoots?: boolean;
  /**
   * Where a `control` whose node arrives as a prop is bound (SDD-34 §4.6): the `$cb` of the closure
   * this walk writes, the factory's or a block's. A route has none: nobody hands it props.
   */
  readonly rebinding?: Rebinding;
  /**
   * The slot every root element of this walk is stamped with (SDD-48 §4.5): a block body
   * that sits at the root of a hole its layout slots.
   */
  readonly slot?: string;
  /**
   * The names this walk's own `u` reassigns: a block's parameters — the row of a `@foreach`,
   * the values its body reads from outside. They move as much as a prop does, so a value read
   * off them has to be handed to a child again when the block updates; without them a row that
   * keeps its key and changes its data left its child painting the old one.
   */
  readonly params?: ReadonlySet<string>;
  /**
   * The namespace of the level the walk starts in: a block body inside an `<svg>` is SVG, and its
   * template has to be parsed as such (SDD-85 §3.1). HTML when absent.
   */
  readonly ns?: Namespace;
  /**
   * Whether `h` records what each text and attribute of this walk reads, so an update rewrites
   * only what it moved (finding 174). The component's and the route's own walk: what they read
   * written before the hookup repaints them whole (`recorded`, forgotten first). A block's walk
   * does not: nothing tells it that.
   */
  readonly records?: boolean;
}

export class ClientMarkupEmitter {
  readonly #source: string;
  readonly #records: boolean;
  readonly #recorded: number[] = [];
  /** The `@render` regions of the file, by the offset each starts at, longest first. */
  readonly #regions = new Map<number, SnippetRegion[]>();
  readonly #bodies: ClientBodies;
  readonly #create: CodeWriter;
  readonly #adopt: CodeWriter;
  readonly #apply: CodeWriter;
  readonly #recording: CodeWriter;
  readonly #hook: CodeWriter;
  readonly #scope: ClientScope;
  readonly #linker: AssetLinker;
  readonly #sink: BlockSink;
  readonly #ids: NodeIds;
  readonly #usage: CoreUsage;
  readonly #hookup: HookupContext;
  readonly #trackRoots: boolean;
  readonly #rebinding: Rebinding | undefined;
  /** The slot the roots of the walk in progress are stamped with, if any (SDD-48 §4.5). */
  #slot: string | undefined;
  readonly #nodes: string[] = [];
  readonly #rootItems: RootItem[] = [];
  /**
   * Where each element ended up, by node variable.
   *
   * They are per WALK and not per file: a block writes its own nodes into its own closure, so
   * a `control` inside an `@if` names the variables of that block. The plan they are looked up
   * from is the file's; what they resolve to is this walk's.
   */
  readonly #elementVars = new Map<ElementNode, string>();
  /**
   * Bind calls waiting for their `error` marker, keyed by the marker (BUG-41 §4.3).
   *
   * The author may write the marker AFTER the element it describes — a message under its
   * field is the ordinary case — and the call names both variables. So a call whose marker the
   * walk has not reached yet waits here, and is written the moment the walk reaches it. Both
   * are in this walk by construction: `pairMarkers` pairs within one block.
   */
  readonly #awaiting = new Map<ElementNode, () => void>();
  #depth = 0;
  /** How many value writes `$a` owns so far — each one gets its own slot in `$w`. */
  #writes = 0;
  /** See `inPlace`. */
  #inPlace = false;
  /** The `setDefault` lines of the element being written, held until its children are in. */
  readonly #defaults: string[] = [];
  /** The expression of each of those writes, in slot order, for `watchImports`. */
  readonly #expressions: (readonly LinePart[])[] = [];
  /** How many crossed nodes `$cb` has named so far: `$fc0`, `$fc1`… */
  #controlTemps = 0;
  /**
   * Where the walk is: the whitespace mode in force and the box that holds what is being
   * written. A stack in the same sense the mode alone was — pushed entering an element,
   * popped leaving it.
   */
  #at: RunContext;

  constructor(options: MarkupOptions) {
    this.#source = options.source;
    for (const region of options.regions) {
      const list = this.#regions.get(region.span.start) ?? [];
      list.push(region);
      this.#regions.set(region.span.start, list);
    }
    this.#bodies = options.bodies;
    this.#create = options.bodies.create;
    this.#adopt = options.bodies.adopt;
    this.#apply = options.bodies.apply;
    this.#recording = options.bodies.recording;
    this.#hook = options.bodies.hook;
    this.#scope = options.scope;
    this.#linker = options.linker;
    this.#sink = options.sink;
    this.#ids = options.ids;
    this.#usage = options.usage;
    this.#hookup = options.hookup;
    this.#trackRoots = options.trackRoots ?? false;
    this.#rebinding = options.rebinding;
    this.#records = options.records ?? false;
    this.#slot = options.slot;
    this.#at = options.at;
    this.#params = options.params ?? new Set();
    this.#ns = options.ns ?? 'html';
    this.#template = new TemplateHtml(this.#ns);
  }

  /** The namespace of the level being written: a stack like `#at`, pushed entering an element. */
  #ns: Namespace;
  readonly #template: TemplateHtml;

  /**
   * The HTML of this walk's nodes with every value empty and every block closed: what the browser
   * clones to create them (SDD-85 §4.1). Written by the same walk as the adoption, so the two
   * cannot describe different trees.
   */
  get template(): TemplateHtml {
    return this.#template;
  }

  /** A literal attribute of the element being written: its place in the template, and nothing else. */
  readonly #literal: LiteralSink = (name, value) => {
    this.#template.attr(name, value);
  };

  /**
   * A line of the adoption, on both paths: `h` over the server's nodes, `c` over the clone. `at` is
   * the place in the `.fud` it comes from, for the source map.
   */
  #adoptLine(line: string, at: number): void {
    this.#adopt.mappedLine(here(at), line);
    this.#create.mappedLine(here(at), line);
  }

  /** The names this walk's own `u` reassigns. See `MarkupOptions.params`. */
  readonly #params: ReadonlySet<string>;
  /** Whether a child of this walk is renewed only when the row moved — `$moved` is read. */
  #rowMoves = false;

  /** Whether the block's `u` has to compute `$moved` before reassigning its parameters. */
  get rowMoves(): boolean {
    return this.#rowMoves;
  }

  /** Whether this tag is a component of the graph. */
  #isComponent(tag: string): boolean {
    return this.#scope.childProps(tag) !== undefined;
  }

  /**
   * Every node variable the walk created, for the closure's `let` header and for `r()`: an
   * element's as its `Adopted`, which the module leaves out of both when nobody read it.
   */
  get nodes(): ListPart['list'] {
    return this.#nodes.map((name) => this.#adopted.get(name) ?? name);
  }

  /** The elements adopted so far, by variable. */
  readonly #adopted = new Map<string, Adopted>();
  /** The elements the walk is inside of, innermost last. */
  readonly #within: Adopted[] = [];
  /** The elements of each level, for the cursor steps that lead nowhere. */
  readonly #levels = new Map<Level, Siblings>();

  /** How many slots `$w` needs: one per value write, so each is compared against its own. */
  get writes(): number {
    return this.#writes;
  }

  /**
   * Subscribe every value write of this walk that reads a MEMBER of an imported name — and
   * say whether there was one (BUG-42 §4.3).
   *
   * `$subIf(name, $u)` hears an imported name only when the name itself is a source. An
   * imported form is not: it is an object whose members are, so `@(!userForm.$valid())` went
   * deaf — the button painted once and never moved again. The name cannot be subscribed, but
   * the expression can: `$sub` over a function watches everything it reads, through `computed`
   * and all, and its first pass only READS, so a hydration still writes nothing.
   *
   * Only member reads, and only this walk's: a bare imported name is `$subIf`'s, and a block's
   * reads may name its own locals, which do not exist where the root's `$s` runs. A block calls
   * this for its own walk, in its own `$s`, with `update` its repaint (SDD-80 §8.2.35).
   *
   * What decides a construct counts as one of these reads (`headerReads`, SDD-80 §8.2.34).
   */
  watchImports(imported: readonly string[], hook: CodeWriter, update = '$u'): boolean {
    let watched = false;
    for (const value of this.#expressions) {
      const text = value.map((part) => (typeof part === 'string' ? part : part.text)).join('');
      if (!readsMember(text, imported)) continue;
      hook.mappedLine('$d.push($sub(() => (', ...value, `), ${update}));`);
      watched = true;
    }
    return watched;
  }

  /**
   * The roots of this walk, in document order — its own nodes and the constructs nested
   * among them. It is what `move` unrolls: reordering a block means placing every one of
   * its roots again, and a nested block's rows are as much its content as its own nodes.
   */
  get rootItems(): readonly RootItem[] {
    return this.#rootItems;
  }

  /**
   * One value write, guarded by what it last applied. `u` re-applies the WHOLE payload —
   * the array arrives entire and the props are positional — so the filter has to sit on
   * each write, not on the call: a component with ten props must not repaint ten nodes
   * because one signal moved. The comparison is a string against a string; the write it
   * saves is a DOM mutation.
   */
  #applyValue(
    value: readonly LinePart[],
    write: (v: string) => string,
    keepPrev = false,
    live = false,
    recorded = false,
  ): number {
    this.#expressions.push(value);
    const slot = this.#writes++;
    if (this.#inPlace) {
      // Evaluated where the server evaluates it — after the `@{ }`s before it and before the
      // ones after it — on both passes that render: `c` and `u` (SDD-51 §3.8). `$a` then only
      // applies, so it reads what the pass saw at this point and not the end state of it.
      this.#create.mappedLine(`$x[${slot}] = `, ...value, ';');
      this.#bodies.update.mappedLine(`$x[${slot}] = `, ...value, ';');
      this.#apply.line(`$v = $x[${slot}];`);
    } else {
      this.#apply.mappedLine('$v = ', ...value, ';');
    }
    // `$o` is what the slot held before this write, for the one write that reads it: a spread.
    const prev = keepPrev ? `const $o = $w[${slot}]; ` : '';
    // A live property is written on every pass: it compares with the DOM, which the user moves.
    // Never on `h`: the server painted it right, and what the user typed before the script
    // arrived is theirs, as a form keeps it.
    // A slot `h` never filled is a value nobody applied yet, not a value of `undefined`: the server
    // painted something there, and an update to `undefined` has to take it off.
    const moved = `$v !== $w[${slot}] || !(${slot} in $w)`;
    if (live) this.#apply.line(write('$v'));
    else this.#apply.line(`if (${moved}) { ${prev}$w[${slot}] = $v; ${write('$v')} }`);
    // `h` writes nothing — the server painted it — but records what the browser's state says
    // there, so an update rewrites only what it moved. Without it the first update of ANY value
    // rewrote every text and attribute, and the browser's string is not always the server's: an
    // id a service counts, built once per request on the server and once on the page, took the
    // place of the painted one in one component and not in the one beside it (finding 174).
    // Not where values are evaluated in place: there `h` would run them out of their order.
    if (this.#records && !this.#inPlace) {
      if (recorded) {
        this.#recorded.push(slot);
        this.#recording.mappedLine('$v = ', ...value, ';');
        this.#recording.line(`if (${moved}) { $w[${slot}] = $v; if (!$h) { ${write('$v')} } }`);
      } else {
        const rest = live ? write('$v') : `if (${moved}) { ${prev}$w[${slot}] = $v; ${write('$v')} }`;
        this.#recording.mappedLine('if (!$h) { $v = ', ...value, `; ${rest} }`);
      }
    }
    return slot;
  }

  /** The slots `h` records (`records`): what a repaint at hookup forgets before it runs. */
  get recorded(): readonly number[] {
    return this.#recorded;
  }

  /**
   * Whether this closure evaluates its values in place: it, or a block nested in it, holds an
   * `@{ }` (SDD-51 §3.8). Without one, nothing in the pass can change state between two values,
   * and `$a` evaluating them all at once is the same thing, cheaper.
   */
  get inPlace(): boolean {
    return this.#inPlace;
  }

  /** Decide `inPlace` from what the closure will walk. Called before any value is written. */
  planInPlace(content: unknown): void {
    if (holdsInlineCode(content, new WeakSet())) this.#inPlace = true;
  }

  /**
   * Where an element's value writes go: always `$a`. Inside a block they go to the BLOCK's
   * `$a`, because a block instance owns its nodes for as long as it lives — which is what
   * closes the hole BUG-12 §3.3.c left open for the inside of a loop.
   */
  #sinkFor(el?: ElementNode): ValueSink {
    // A field with a control has one owner of its value, and it is the control. With none it is the user:
    // what the view says is only what the field starts with.
    const site = el === undefined ? undefined : this.#hookup.controls.sites.get(el);
    return {
      repeats: true,
      once: (expr, write) => this.#applyValue([expr], write, false, false, true),
      bound: (expr, write) => this.#applyValue([expr], write, false, false, true),
      // A control `c` creates gets its default first, as the server paints it, and after its
      // children: the `<option>`s a `<select>` value picks may come from a block inside it.
      live: (expr, write, initial, select, start) => {
        if (select) this.#usage.selects = true;
        if (site !== undefined) this.#usage.starts = true;
        const said = site === undefined ? write : ($v: string): string => `if ((${site.node}) == null) ${start($v)}`;
        const slot = this.#applyValue([expr], said, false, true);
        this.#defaults.push(initial(this.#inPlace ? `$x[${slot}]` : expr));
      },
      // A native spread, or `class=@expr`. `h` writes nothing — the server painted it — but it
      // does record the value that painted it, or the first update would not know which
      // attributes, or which tokens, are this write's to take off. `c` records nothing: its
      // clone carries none of it, and its `$a()` is what writes it the first time.
      //
      // The `rewrites` writes behind it are its element's `class:` toggles, and their slots are
      // the next ones: forgetting what they last wrote makes them run again, in the same pass,
      // right after the swap (SDD-85 §4.5, rule 5).
      diff: (expr, write, rewrites = 0) => {
        const next = this.#writes;
        const forget = Array.from({ length: rewrites }, (_, i) => ` delete $w[${next + 1 + i}];`).join('');
        const slot = this.#applyValue([expr], ($v) => write($v, '$o') + forget, true);
        this.#adopt.line(`$w[${slot}] = ${expr};`);
      },
    };
  }

  /**
   * The `.prop`s of a native element: `<input type="checkbox" .indeterminate=@partial>`.
   *
   * A property is the one value no HTML says, so the server paints nothing of it and `h` has to
   * assign it as well as `$a` (finding 60): until then the browser only ever heard of it through
   * a component's prop. `$a` keeps it in step on every update, as any other value.
   */
  #elementProps(el: ElementNode, v: string): void {
    for (const attr of el.attributes) {
      const b = classifyAttribute(attr, this.#source).value;
      if (b.type !== 'property') continue;
      const name = JSON.stringify(b.name);
      const expr = b.value.length === 0 ? 'true' : crossingExpr(this.#source, attr, b.value, this.#scope.signals);
      const slot = this.#applyValue([expr], ($v) => `$dom.setProp(${v}, ${name}, ${$v});`);
      this.#adopt.line(`$w[${slot}] = ${expr}; $dom.setProp(${v}, ${name}, $w[${slot}]);`);
    }
  }

  /** What `attrs.ts` needs to know about the element it is writing: see `HostContext`. */
  #host(isComponent: boolean, tag?: string): HostContext {
    const declared = tag === undefined ? undefined : this.#scope.declared(tag);
    return {
      isComponent,
      signals: this.#scope.signals,
      ...(declared === undefined ? {} : { declared }),
    };
  }

  /**
   * The component's OWN host wrapper, on the client side of BUG-32 T2. What it takes is an
   * attribute and an event: a `class:` there would be resolved against the page's stylesheet
   * and not against this file's `<style>`, which is inside the shadow, so it is an error the
   * semantic pass reports rather than something to emit.
   *
   * The node is never CREATED here — the parent made it, or the server painted it — and it is
   * in no template of this file, so the literal writes go in the `c` body, where an instance
   * created at runtime needs them, and the interpolated ones in `$a()`, which `c` and `u` both
   * call. On `h` the literals are already in the markup the server wrote, which is exactly why
   * they must not be repeated there.
   */
  emitHost(el: ElementNode): void {
    if (!hasHostBindings(this.#source, el)) return;
    // Saying so is what makes the factory declare `$host` (§4.4).
    this.#hookup.hostUsed = true;
    writeElementAttrs(
      this.#source,
      el,
      '$host',
      this.#create,
      this.#linker,
      this.#host(false),
      this.#sinkFor(),
    );
    this.#listeners(el, '$host');
  }

  /**
   * The `<template shadowrootmode>`'s own events: listeners on the SHADOW ROOT.
   *
   * The template is not an element of the output — the parser consumes it into the shadow root
   * — so it takes no attribute write at all, only its listeners. Where the host hears what
   * leaves the shadow, the shadow root hears everything that happens inside it, composed or not.
   */
  emitShadow(el: ElementNode): void {
    this.#listeners(el, '$shadow');
  }

  /** The component template: the direct children of the shadow root. `at` is where it starts. */
  emitRoots(children: readonly HtmlContent[], at: number): void {
    this.#root = at;
    const cursor = this.#cursorFor(children);
    // Not written into either body: where the walk starts is the one thing the two paths may
    // disagree on, and leaving it out is what lets the rest of the walk be written once.
    if (cursor !== null) this.#start = { cursor, created: '$dom.firstElementChild($shadow)', painted: this.#firstPainted() };
    const level = { root: true, dom: '$shadow', made: '$shadow', cursor, end: null };
    // The shadow root is the parent of the root's elements: a walk that needs none of them is
    // a walk nobody needs, and the module leaves it out whole.
    this.#within.push(this.top);
    this.#items(this.#itemsOf(children), level, NOTHING_AHEAD);
    this.#within.pop();
  }

  /** The shadow root, as the element the root walk goes down into. */
  readonly top = new Adopted('$ad', null, new Siblings(false, null));

  #start: RootStart | null = null;

  /** Where the walk of `emitRoots` starts on each path, or `null` when its root holds no element. */
  get start(): RootStart | null {
    return this.#start;
  }

  /**
   * ONE hole of a composed page: the run of markup a ROUTE owns, at a point the layout
   * decided (SDD-39 §4.3).
   *
   * It takes the level's `parent` and `cursor` instead of opening its own, and that is the
   * whole difference with `emitRoots`: the route's elements are SIBLINGS of the layout's, so
   * the cursor has to arrive standing on the first of them and leave standing on whatever
   * the layout wrote next. A hole that opened a cursor of its own would restart the level.
   *
   * `tail` says what the LAYOUT still has ahead at this level, which is what locates a
   * trailing text run of the route: with something after it the run is the cursor's previous
   * sibling, and only with nothing after it is it the last child of the parent.
   *
   * `slot` is the slot the layout puts the hole in (SDD-48 §4.5). The server stamped the
   * roots it painted, so adopting them writes nothing; what needs it is every root a
   * construct of the hole BUILDS on an update, or it would fall into the default slot.
   */
  emitHole(
    children: readonly HtmlContent[],
    parent: string,
    cursor: string | null,
    tail: Tail,
    slot?: string,
  ): void {
    this.#slot = slot;
    // What follows a hole is the layout's, and may be text.
    this.#items(this.#itemsOf(children), { root: true, dom: parent, made: parent, cursor, end: null, follows: true }, tail);
    this.#slot = undefined;
  }

  /**
   * A block body. It is NOT a level of its own: its nodes are children of `$parent`, and
   * its element cursor comes in from the level it shares with its siblings (§4.3).
   *
   * On the `c` path it is the clone `$f`, which the block declares when its template has
   * anything to clone — `fragment` says whether it does, decided here before the walk from the
   * same items the template is written from.
   */
  emitBlockBody(children: readonly HtmlContent[], cursor: string, tail: Tail, at: number, follow: boolean): void {
    const items = this.#itemsOf(children);
    this.#root = at;
    this.#fragment = templateHolds(items, follow);
    // While it is created its nodes are in the clone, and `$in` says so.
    const made = this.#fragment ? '$in' : null;
    const follows = follow ? { follows: true as const } : {};
    this.#items(items, { root: true, dom: '$parent', made, cursor, end: '$anchor', body: true, ...follows }, tail);
  }

  /** Where the component's template starts: what the lines of its root level map to. */
  #root = 0;

  /** Whether the block body this walk wrote has a template to clone into `$f`. */
  get fragment(): boolean {
    return this.#fragment;
  }

  #fragment = false;

  /** Whether the roots of THIS level are ones the walk has to be able to name again. */
  #tracked(level: Level): boolean {
    return this.#trackRoots && level.root;
  }

  /** The cursor variable a level needs, or `null` when no element can appear in it. */
  #cursorFor(children: readonly HtmlContent[]): string | null {
    return levelHas(children, isElement) ? `$c${this.#depth}` : null;
  }

  #itemsOf(children: readonly HtmlContent[]): readonly EmitItem[] {
    return emitItems(this.#source, children, this.#at);
  }

  /**
   * The `@render` regions whose markup is items `i` to some `j` of this level, as each one's
   * last index: what the template names as one piece. A region that shares its edges with text
   * of the level, or covers part of an item, is no piece and stays in its place.
   */
  #regionsAt(items: readonly EmitItem[], i: number): readonly number[] {
    const out: number[] = [];
    for (const region of this.#regions.get(itemStart(items[i]!)) ?? []) {
      for (let j = i; j < items.length && itemEnd(items[j]!) <= region.span.end; j++) {
        if (itemEnd(items[j]!) === region.span.end) {
          out.push(j);
          break;
        }
      }
    }
    return out;
  }

  /**
   * Walk the items of a level.
   *
   * Two passes, and the first is not an optimization. Node variables are handed out BEFORE
   * anything is written because a construct needs the name of what FOLLOWS it — that name is
   * its anchor (§3.4).
   *
   * The walk itself goes forwards: elements by the cursor, constructs in their place, the
   * template as it goes. Texts are found afterwards, backwards (`#texts`), once everything the
   * level holds is known.
   *
   * On the `c` path the constructs it creates are mounted once the whole level is adopted,
   * because what each one goes before is a node of the level the adoption reaches after it.
   */
  #items(items: readonly EmitItem[], level: Level, tail: Tail): void {
    const tails = tailsOf(items, tail);
    const tracked = this.#tracked(level);

    const markers = this.#markersFor(items, tracked);
    const names = this.#namesFor(items, level);
    const closes = level.body === true && level.follows === true && closesBody(items);
    const closing = closes ? this.#closing() : undefined;
    // A block body's root mounts in the block's `m`; every other level, right after its walk.
    const mount = tracked ? this.#bodies.mount : new CodeWriter();
    const anchors: (string | null)[] = [];
    let anchor: string | null = null;
    for (let i = items.length - 1; i >= 0; i -= 1) {
      anchors[i] = anchor;
      const name = names[i];
      // A construct is transparent as an anchor: consecutive blocks share the one behind
      // them, and the order between them is the order they were inserted in (§3.4).
      if (name !== undefined) anchor = name;
    }

    // The constructs that follow each construct before its anchor, and the registry each one
    // ends up with: what its live anchor walks (`BlockSite.liveAnchor`).
    const registries: (string | undefined)[] = [];
    const live: { readonly name: string; readonly base: string; readonly after: readonly number[] }[] = [];
    const liveAnchors: (string | undefined)[] = items.map((item, i) => {
      if (item.kind !== 'node' || !isControl(item.node)) return undefined;
      const after: number[] = [];
      for (let j = i + 1; j < items.length && names[j] === undefined; j += 1) {
        if (isConstructAt(items, j)) after.push(j);
      }
      if (after.length === 0) return undefined;
      const name = `${this.#ids.next()}a`;
      live.push({ name, base: anchors[i] ?? level.end ?? 'null', after });
      return `${name}()`;
    });

    // The level's cursor is dead once its walk ends unless a block body hands it back, a hole
    // shares it with its layout, or its texts are found from it.
    const siblings = new Siblings(
      level.body !== true && level.follows !== true && this.#endOf(level, tail) === 'null',
      this.#within.at(-1) ?? null,
    );
    this.#levels.set(level, siblings);
    const markAt = new Map(markers.map((m) => [m.at, m]));
    // Where the markup of each `@render` of this level ends, by the index of its last item.
    const regionEnds = new Map<number, number>();
    items.forEach((item, i) => {
      const at = tails[i]!;
      const mark = markAt.get(i);
      if (mark !== undefined) {
        this.#template.comment();
        if (mark.name !== undefined) this.#rootItems.push({ kind: 'node', name: mark.name });
      }
      for (const last of this.#regionsAt(items, i)) {
        this.#template.startRegion();
        regionEnds.set(last, (regionEnds.get(last) ?? 0) + 1);
      }
      if (item.kind === 'run') {
        this.#run(item, level, names[i]);
      } else if (isControl(item.node)) {
        // The body of a construct is at the container's edge only when nothing of the level
        // renders on that side of it — which is a fact about this list (BUG-21 §4.2.b).
        const body = bodyContext(this.#at, i === 0, i === items.length - 1);
        const follow = textMayFollow(items, i, level.follows === true);
        const site = { tail: at, anchor: anchors[i] ?? null, at: body, mount, follow };
        siblings.reads();
        const registry = this.#construct(asControl(item.node), level, site, liveAnchors[i]);
        registries[i] = registry;
        if (tracked) this.#rootItems.push({ kind: 'block', registry });
      } else {
        this.#node(item.node, level, names[i]);
      }
      const name = names[i];
      if (name !== undefined && tracked) this.#rootItems.push({ kind: 'node', name });
      for (let n = regionEnds.get(i) ?? 0; n > 0; n -= 1) this.#template.endRegion();
    });
    if (closing !== undefined) {
      this.#template.comment();
      this.#rootItems.push({ kind: 'node', name: closing.name });
    }

    const walk: TextWalk = { items, names, markAt, closing, registries, level };
    // On `h`: at the root of a block body, in its `t`, from the node its parent says follows it.
    if (level.body === true) this.#texts(this.#bodies.texts, walk, level.made ?? level.dom, '$e', true);
    else this.#texts(this.#adopt, walk, level.dom, this.#endOf(level, tail), true);
    // On `c`, over the clone, where nothing but the template is yet: a block body's ends with it.
    if (level.made !== null) {
      if (level.body === true) this.#texts(this.#bodies.made, walk, level.made, '$e', false);
      else this.#texts(this.#create, walk, level.made, this.#endOf(level, tail), false);
    }

    if (!tracked) this.#create.appendWriter(mount);
    // Back to front, as `move` places: what each step hands back is where that block begins,
    // and a block already in place is not moved — this only finds the reference.
    for (const { name, base, after } of live) {
      const steps = after
        .toReversed()
        .map((j) => `for (let $j = ${registries[j]!}.length - 1; $j >= 0; $j -= 1) $ref = ${registries[j]!}[$j].move($ref);`)
        .join(' ');
      this.#bodies.decls.line(`const ${name} = () => { let $ref = ${base}; ${steps} return $ref; };`);
    }
  }

  /**
   * The node right after a level, which is where its texts are found from: nothing past the end
   * of a parent — `null` — or, in a route's hole, the layout's next element when there is one.
   */
  #endOf(level: Level, tail: Tail): string {
    return level.cursor !== null && (tail.element || tail.any) ? level.cursor : 'null';
  }

  /**
   * Find the texts of a level — runs and comments — backwards, from `end`, the node that follows
   * the level: each one is the node in front of the node after it. No text of the HTML touches
   * another (`marker.ts`), so in front of a run there is never a text that is not it; a run painted
   * as `''` left no node, and is created where it goes.
   *
   * On `h` a construct is the server's: each of its instances finds its own texts in its `t` and
   * says where it begins. On `c` the constructs are not mounted yet, and nothing stands between.
   *
   * A block's `t` (`end` is `$e`) walks its whole level: it has to say where the block begins.
   * Anything else stops at the leftmost item that has a node to find.
   */
  #texts(out: CodeWriter, walk: TextWalk, dom: string, end: string, painted: boolean): void {
    const { items, names, markAt, closing, registries, level } = walk;
    const tracked = this.#tracked(level);
    // What has a node to find: a named run, and on `h` every construct, whose `t` finds its own
    // texts. A comment is named only where every run is too, and there is a run in front of it.
    const wants = (i: number): boolean =>
      items[i]!.kind === 'run' ? names[i] !== undefined : painted && registries[i] !== undefined;
    const stop = end === '$e' ? 0 : items.findIndex((_, i) => wants(i));
    // Nothing to find. A body that closes with a comment has a run, and every run of a body is named.
    if (stop === -1) return;

    // `cur` is the node after the one being found: a variable that names it, `null` past the end of
    // the parent, or `e` when only the runtime knows — what a block's `t` hands back. What is known
    // of it decides how the one in front is reached.
    let held: string | undefined = end === '$e' ? '$e' : walk.held;
    // Declared only by a level that needs one, and the same one on both paths.
    const e = (): string => (held ??= walk.held = this.#fresh());
    let state: 'end' | 'node' | 'unknown' = end === 'null' ? 'end' : 'unknown';
    let cur = end;
    const prev = (): string => {
      if (state === 'end') return `$dom.lastChild(${dom})`;
      if (state === 'node') return `$dom.previousSibling(${cur})`;
      return `${cur} === null ? $dom.lastChild(${dom}) : $dom.previousSibling(${cur})`;
    };
    /** The node after the next one is in `e`, whatever it was named. */
    const settle = (): void => {
      if (cur !== held) out.line(`${e()} = ${cur};`);
      cur = e();
    };
    const find = (name: string | undefined, at: number, run?: TextRun): void => {
      if (name === undefined) {
        out.mappedLine(here(at), `${e()} = ${prev()};`);
        cur = e();
      } else {
        out.mappedLine(here(at), `${name} = ${prev()};`);
        // Painted as `''`, the run left no node in the HTML: what stands in front is not it.
        if (run?.interpolated === true) out.mappedLine(here(at), `${name} = $dom.textAt(${dom}, ${name}, ${cur});`);
        if (tracked) out.mappedLine(here(at), `$r.push(${name});`);
        cur = name;
      }
      state = 'node';
    };

    if (closing !== undefined) find(closing.name, closing.src);
    for (let i = items.length - 1; i >= stop; i -= 1) {
      const item = items[i]!;
      const name = names[i];
      if (item.kind === 'run') {
        find(name, item.at, item);
      } else if (item.node.type === 'element') {
        [cur, state] = [name!, 'node'];
      } else if (painted && registries[i] !== undefined) {
        const r = registries[i]!;
        settle();
        out.mappedLine(here(item.node.span.start), `for (let $j = ${r}.length - 1; $j >= 0; $j -= 1) ${e()} = ${r}[$j].t(${e()});`);
        state = 'unknown';
      }
      // The comment in front of this item: stepped over when the walk goes on past it.
      const mark = markAt.get(i);
      if (mark !== undefined && i > stop) find(mark.name, mark.src);
    }
    // A block's `t` says where it begins.
    if (end === '$e') settle();
  }

  /**
   * Hand out the node variables of a level, in source order.
   *
   * An element always takes one. A run takes one when it can be rewritten, when the level's
   * roots are tracked, or when a construct in front of it needs it as an anchor — a static
   * run with no name is a place an update could not insert before.
   */
  #namesFor(items: readonly EmitItem[], level: Level): (string | undefined)[] {
    // Set the moment a construct is passed, cleared by the first node that can be named:
    // that node is the construct's anchor, and a construct with no anchor is one an update
    // could only append to.
    let wanted = false;
    return items.map((item) => {
      if (item.kind === 'node' && isControl(item.node)) {
        wanted = true;
        return undefined;
      }
      if (item.kind === 'node') {
        if (item.node.type !== 'element') return undefined;
        wanted = false;
        return this.#fresh();
      }
      if (!(item.interpolated || this.#tracked(level) || wanted)) return undefined;
      wanted = false;
      return this.#fresh();
    });
  }

  /**
   * The comments between the items of a level, where `marker.ts` says they go — the rule is
   * stated there because the SERVER has to paint the same comments, and a marker on one side only
   * is worse than none: the two trees would differ by a node. What this adds is what only the
   * client needs: a variable, for a comment that is a root of a block and moves with it.
   */
  #markersFor(items: readonly EmitItem[], tracked: boolean): readonly Marker[] {
    return markerSites(items).map((site) => {
      const src = (items[site.at] as { readonly node: HtmlContent }).node.span.start;
      return tracked ? { ...site, name: this.#fresh(), src } : { ...site, src };
    });
  }

  /** The comment that closes a block body: a root the block moves, so it has a name. */
  #closing(): Closing {
    return { name: this.#fresh(), src: this.#root };
  }

  #node(node: HtmlContent, level: Level, name: string | undefined): void {
    if (node.type === 'element') {
      this.#element(node, level, name!);
      return;
    }
    if (node.type === 'inline-code') {
      this.#inlineCode(node as unknown as InlineCodeNode);
      return;
    }
    // Comments, `@code` and layout directives: no client markup.
  }

  /**
   * `@{ … }` — the author's statements, run in place (decisions 13, 16, 17).
   *
   * Into BOTH bodies, and that is the whole point of writing it here rather than in one of
   * them: it paints no node, so `h` has nothing to adopt for it, but it is the statement
   * that leaves the surrounding scope in the state the rest of the walk reads. A block run
   * only while creating would leave a hydrated instance with different variables from a
   * created one — the two paths would stop agreeing about what the template says, which is
   * the one invariant this module exists to keep.
   *
   * Verbatim: the region is opaque JS that Oxc has already validated, and the closure it
   * lands in is the one decision 17 promises — the block that contains it.
   */
  #inlineCode(node: InlineCodeNode): void {
    // What it declares, the closure declares and every body assigns, in its place: a block of this
    // closure, or `$a`, reads the name as the server's single function does. Once per name: the
    // server declares them all in that one function, where a second declaration does not compile.
    const { js, names } = hoistInlineCode(this.#source, node.group.inner, this.#hookup.template);
    if (names.length > 0) this.#bodies.decls.line(`let ${names.join(', ')};`);
    this.#adoptLine(js, node.group.inner.start);
    // And into the UPDATE pass, because that pass is a render too. It is what makes a
    // `@while` reconcilable: its header declares no iteration, so it terminates by consuming
    // state that lives outside the block, and by the second pass that state is spent —
    // `while (cur !== null)` with `cur` already `null` gives zero rows and retires every one
    // that was alive. Written as decision 91 has it, with the cursor SEEDED in the template,
    // the seed runs again ahead of the reconciliation and the walk starts over:
    //
    //     @{ cur = lista; }
    //     <ul>@while (cur !== null) key (cur.id) { <li>@cur.n</li> @{ cur = cur.next; } }</ul>
    //
    // Inside a block too, and there it is not an extra — it is the iteration itself. The
    // reconciliation walks the header once per row and reaches each row through ONE of two
    // doors: a key it already has (`u()`) or one it does not (`c()`). The advance has to
    // happen behind both, or the header reads the same cursor twice: a hit that did not move
    // it makes the next turn miss the key it just deleted, build a duplicate row, and only
    // then move on — three nodes come back as five.
    this.#bodies.update.line(js);
  }

  /**
   * One coalesced text run: its value, and its place in the template. It is found afterwards,
   * with the other texts of its level (`#texts`). A run with no name is one nobody will ever
   * rewrite, move or remove: a reference to it would only be weight in the `let` header.
   */
  #run(run: TextRun, level: Level, name: string | undefined): void {
    // The value is `$a`'s, on both paths: the node is structure and the text is state.
    if (name !== undefined && run.interpolated) {
      this.#applyValue(run.value, ($v) => `$dom.setText(${name}, ${$v});`, false, false, true);
    }
    if (level.made !== null) {
      // Its static text, with every hole empty: an interpolated run that is nothing else leaves
      // no node, and the adoption creates it where it goes (`textAt`), as after the server (§4.4).
      this.#template.text(run.text);
      return;
    }
    // A block body with nothing to clone: its runs are holes with nothing around them — a run
    // with characters would be in a template — created unattached, in `$r`, until `m` places them.
    this.#create.mappedLine(here(run.at), `${name!} = $dom.text('');`);
    this.#create.mappedLine(here(run.at), `$r.push(${name!});`);
  }
  /**
   * The first element of the component's root, on the markup the server painted: the one after
   * the `<link>`s its sheets open it with, when they are files (SDD-73 §3.5). The clone has none
   * in front — the runtime only puts them there afterwards — and starts at the first.
   */
  #firstPainted(): string {
    let at = '$dom.firstElementChild($shadow)';
    for (let i = 0; i < (this.#scope.leading ?? 0); i += 1) at = `$dom.nextElementSibling(${at})`;
    return at;
  }

  #fresh(): string {
    const v = this.#ids.next();
    this.#nodes.push(v);
    return v;
  }

  #slice(sp: Span): string {
    return this.#source.slice(sp.start, sp.end);
  }

  #element(el: ElementNode, level: Level, v: string): void {
    const outer = this.#at;
    const outerNs = this.#ns;
    const isComponent = this.#isComponent(el.name);
    // Derived by the SAME function the server branch uses: the two have to answer the box
    // question identically, or they stop building the same tree (BUG-21 §4.5).
    this.#at = childrenContext(outer, el, isComponent);
    this.#ns = childrenNamespace(elementNamespace(outerNs, el.name), el.name);
    this.#elementVars.set(el, v);
    this.#template.open(el.name);
    // Take the element the cursor is on, then advance it — before anything is written on it, and
    // before descending, so the levels below are walked with this element already accounted for.
    const at = el.openSpan.start;
    const adopted = new Adopted(v, this.#within.at(-1) ?? null, this.#levels.get(level)!);
    this.#adopted.set(v, adopted);
    const cursor = level.cursor!;
    for (const out of [this.#adopt, this.#create]) {
      out.mappedLine(here(at), { of: adopted, cursor });
    }
    if (this.#tracked(level)) this.#adoptLine(`$r.push(${v});`, at);
    // Only in the template: an adopted element already came from the server with it.
    const stamp = this.#scope.stamp?.(el);
    if (stamp !== undefined) {
      this.#literal(SOURCE_ATTRIBUTE, stamp);
    }
    if (isComponent) {
      // A child component host: its light DOM, but NOT its shadow — that is the child's template
      // — and not its controller. Who downloads a child's chunk, and in which order its
      // instances come alive, is the runtime's decision (SDD-17), not the parent's.
      // `data-fud-adopt` carries the style specifier the shared sheet is keyed by (SDD-18 D-6),
      // and only for a child that HAS a sheet (BUG-31 §T4) — the same condition the server
      // branch applies, because both write the same host.
      // With `css: "link"` the same decision names files (SDD-73 §3.5): `data-fud-sheets`.
      const sheets = this.#scope.sheets;
      const [marker, adopt] =
        sheets === undefined
          ? ['data-fud-adopt', adoptListOf(this.#scope.projectAdopt, el.name, this.#scope.styled.has(el.name))]
          : ['data-fud-sheets', sheets(el.name)];
      if (adopt !== '') {
        this.#literal(marker, adopt);
      }
      // The host's own attributes, same as the server writes them (BUG-16 §4.1): the two
      // branches have to agree byte for byte, or `h` adopts a tree it does not recognise.
      writeElementAttrs(
        this.#source,
        el,
        v,
        this.#create,
        this.#linker,
        this.#host(true, el.name),
        this.#sinkFor(),
        this.#literal,
      );
      // What a marker or a summary says of this control-component from outside, and the id a
      // summary links to — the same attributes the server writes on the host (BUG-42 §4.9).
      this.#controlAttrs(el);
      // A marker that is itself a component host (`<app-error error=@f.email>`): the same id
      // the server writes, or the `aria-describedby` that names it points at nothing.
      this.#markerAttrs(el);
      this.#childValues(el, v);
    } else {
      writeElementAttrs(
        this.#source,
        el,
        v,
        this.#create,
        this.#linker,
        this.#host(false),
        this.#sinkFor(el),
        this.#literal,
      );
      this.#elementProps(el, v);
      // The `aria-describedby` of a bound control — written by the emit and never by the
      // runtime, and written on BOTH branches with the same value (SDD-34 §4.3). The
      // `aria-invalid` is not here: on the client it follows the errors, so it belongs to the
      // effect `bindErrors` installs, which is also what takes it back.
      this.#controlAttrs(el);
      this.#markerAttrs(el);
    }
    // A root of a hole its layout slots (SDD-48 §4.5), in the template only: the server
    // already wrote it on every node `h` adopts.
    if (this.#slot !== undefined && level.root) {
      this.#literal('slot', this.#slot);
    }
    this.#listeners(el, v);
    this.#delegationMarks(el, v);
    const defaults = this.#defaults.splice(0);
    this.#children(el, v);
    for (const line of defaults) this.#create.mappedLine(here(at), line);
    this.#template.close();
    this.#at = outer;
    this.#ns = outerNs;
    this.#controlBinding(el, v);
    this.#messageBinding(el, v);
    this.#ref(el, v);
    // A marker the walk has just reached releases the call that was waiting for it.
    this.#awaiting.get(el)?.();
  }

  /**
   * The call of a marker that speaks for a control crossing into a control-component (BUG-42
   * §4.9). The child binds the control to its own input; the marker is in THIS tree, so this
   * template writes its text.
   */
  #messageBinding(el: ElementNode, v: string): void {
    const marker = this.#hookup.controls.markers.get(el);
    if (marker?.bind !== 'bindMessage') return;
    this.#hookup.binds.add(marker.bind);
    // A control that arrives as a prop may move, or never come: as in `#writeBinding`.
    const prop = this.#crossedProp(marker.node);
    if (prop === null) {
      this.#hook.line(`${v} && $d.push(bindMessage(${v}, ${marker.node}));`);
      return;
    }
    const { calls, names } = this.#rebinding!;
    names.add(prop);
    const node = `$fc${this.#controlTemps++}`;
    calls.line(`const ${node} = ${marker.node};`);
    calls.line(`${v} && ${node} && $cd.push(bindMessage(${v}, ${node}));`);
  }

  /**
   * `ref="@name"` (decision 30): the author's own `let` receives the node.
   *
   * Into the hookup, the point create and hydrate converge on, so the variable holds the node
   * whichever way the instance came alive; and back to `null` with the teardowns, so a removed
   * node is not kept alive by a variable nobody clears. Inside a block both happen with the
   * block, because a block has its own hookup and its own teardowns.
   */
  #ref(el: ElementNode, v: string): void {
    const name = refTarget(el, this.#source);
    if (name === null) return;
    this.#hook.line(`${name} = ${v};`);
    this.#hook.line(`$d.push(() => { ${name} = null; });`);
  }

  /**
   * The `aria-describedby` of a bound control, on the client side of §4.3.
   *
   * A static attribute, in the template with the element and identical to what the server wrote:
   * the reference EXISTS before the error does, whether the instance came alive by `c` or by
   * `h`. What follows the errors — `aria-invalid` and the message — is the effect's, because
   * it also has to take them back.
   */
  #controlAttrs(el: ElementNode): void {
    const id = this.#hookup.controls.ids.get(el);
    if (id !== undefined) this.#literal('id', id);
    const site = this.#hookup.controls.sites.get(el);
    if (site === undefined) return;
    if (site.describedBy !== '') {
      this.#literal('aria-describedby', site.describedBy);
    }
    if (site.noValidate) this.#literal('novalidate', '');
    if (site.accept !== undefined) {
      this.#literal('accept', site.accept);
    }
  }

  /**
   * The attributes the compiler adds to an `error` marker, identical to the server's.
   *
   * It carries no text here. The server writes the message it had at render time and the
   * effect writes it afterwards, so an instance created at runtime starts empty and one
   * adopted from the server keeps exactly what arrived — which is what makes the two paths
   * produce the same HTML (§6.10).
   */
  #markerAttrs(el: ElementNode): void {
    const marker = this.#hookup.controls.markers.get(el);
    if (marker === undefined) return;
    if (marker.writesId) this.#literal('id', marker.id);
    if (marker.live) this.#literal('aria-live', 'polite');
    if (marker.links !== null) this.#literal('tabindex', '-1');
  }

  /**
   * The bind call of one site, written into `$s()` — the point create and hydrate converge on,
   * so the form is wired whichever way the instance came alive.
   *
   * **The `switch` the prototype ran in the browser is already spent** (§4.2): the function
   * named here is the one function for THIS shape of element, and the other five are not
   * mentioned, so a page with one text field downloads one of them.
   *
   * `$nX && …` for the same reason the listeners carry it: the DOM is the authority on
   * position, and a projection can leave a variable unassigned.
   */
  #controlBinding(el: ElementNode, v: string): void {
    const site = this.#hookup.controls.sites.get(el);
    if (site === undefined || site.bind === null) return;
    const marker = site.marker;
    // Its marker comes later in the document: the call is written when the walk gets there.
    const bind = site.bind;
    if (marker !== null && !this.#elementVars.has(marker)) {
      this.#awaiting.set(marker, () => {
        this.#writeBinding(el, site, bind, v, this.#varOf(marker));
      });
      return;
    }
    this.#writeBinding(el, site, bind, v, marker === null ? null : this.#varOf(marker));
  }

  /**
   * The call itself, once the variables of the bound element and of its marker both exist.
   * `slot` is the marker's variable, or `null` when the author wrote none.
   */
  #writeBinding(
    el: ElementNode,
    site: ControlSite,
    bind: string,
    v: string,
    slot: string | null,
  ): void {
    this.#hookup.binds.add(bind);
    // A node that arrives as a prop is bound from `$cb` instead, under a name of its own and
    // behind a guard: at the moment this walk hooks up, that prop is still empty (§4.6).
    const prop = this.#crossedProp(site.node);
    // And so is a binding whose SHAPE comes from a prop — an `<input type="@t">` (decision
    // 109). The reason is the same one seen from the other side: what the call depends on can
    // move, so the call has to be remade. `$cb` undoes its own work first, so a rebind is a
    // teardown and a hookup, never two live bindings on one element.
    const shape = this.#dynamicTypeProp(el, site.target);
    const deferred = prop !== null || shape !== null;
    const out = deferred ? this.#rebinding!.calls : this.#hook;
    const list = deferred ? '$cd' : '$d';
    if (shape !== null) this.#rebinding!.names.add(shape);
    let node = site.node;
    if (prop !== null) {
      this.#rebinding!.names.add(prop);
      node = `$fc${this.#controlTemps++}`;
      // Once, into a const: the guard and the argument have to be the SAME evaluation, and
      // what the author wrote is an expression the emit does not get to run twice.
      out.line(`const ${node} = ${site.node};`);
    }
    const carries = prop === null ? '' : `${node} && `;
    // The fourth argument of `bindByType`, and it is read off the ELEMENT rather than
    // recomputed from the author's expression. The attribute is already written by then — `$a`
    // runs before `$s` on the create path, the server painted it on the adopt path, and `u`
    // applies the values before calling `$cb` — so the DOM is the one place where the answer
    // is guaranteed current, whatever shape the author's `type` value had.
    const shapeArg =
      site.target.kind === 'value' && site.target.dynamicType === true ? `, ${v}.type` : '';
    // The marker is guarded like the element: a variable the adoption could not fill is a
    // position the DOM disagrees about, and binding half of it would write into nothing.
    const slotGuard = slot === null ? '' : `${slot} && `;
    // A summary with `fields` hands its map path → id to `bindForm` / `bindGroup` (BUG-42 §4.7).
    const links = site.marker === null ? null : (this.#hookup.controls.markers.get(site.marker)?.links ?? null);
    // A summary is painted through the `fudic` policy (SDD-84 §4.6): the page needs its name.
    if (site.marker !== null && this.#hookup.controls.markers.get(site.marker)?.attr === 'summary') this.#hookup.paintsHtml = true;
    // `form:=@save`: the function the valid submit sends to, after the links (SDD-56 §4.7). Then
    // the ids of the form's fields, which `$issues()` links to (BUG-51). Positional, so a later
    // argument that is there writes the earlier ones that are not.
    const args = [slot ?? 'null', links === null ? 'null' : JSON.stringify(links), site.send ?? 'undefined'];
    if (site.fields !== undefined) args.push(JSON.stringify(site.fields));
    while (args.length > 1 && (args[args.length - 1] === 'null' || args[args.length - 1] === 'undefined')) args.pop();
    const slotArg = args.join(', ');
    if (site.group.length > 0) {
      const guards = site.group.map((radio) => this.#varOf(radio));
      out.line(
        `${guards.map((g) => `${g} && `).join('')}${slotGuard}${carries}${list}.push(${bind}([${guards.join(', ')}], ${node}, ${slotArg}));`,
      );
      return;
    }
    out.line(
      `${v} && ${slotGuard}${carries}${list}.push(${bind}(${v}, ${node}, ${slotArg}${shapeArg}));`,
    );
  }

  /**
   * The prop an `<input type="@t">` reads its SHAPE from, or `null`.
   *
   * Only a prop, and only when the target really is the runtime dispatch. A dynamic `type`
   * built out of this component's own state moves through that state's own channel and `$a`
   * rewrites the attribute; what `$cb` exists for is a value the PARENT sends, which arrives
   * through `u` and has no channel of its own.
   */
  #dynamicTypeProp(el: ElementNode, target: ControlSite['target']): string | null {
    if (target.kind !== 'value' || target.dynamicType !== true) return null;
    for (const attr of el.attributes) {
      if (typeof attr.name !== 'string' || attr.name.toLowerCase() !== 'type') continue;
      for (const part of attr.value) {
        if (part.type !== 'razor-expression') continue;
        const found = this.#crossedProp(this.#slice(part.expr));
        if (found !== null) return found;
      }
    }
    return null;
  }

  /**
   * The prop a `control` expression is rooted at, or `null` when it is rooted at anything
   * else — a neutral import, a `@client` binding, a name of the module.
   *
   * That difference is the whole of §4.6 seen from the emit. A control-component's
   * `<input control="@ctrl">` names a node the PARENT owns, and the parent hands it over
   * through the update channel: the child is hooked up first, in post-order, so at that
   * moment `ctrl` is empty and binding it there would bind nothing — and, before the guard
   * existed, would call `bindText` with `null` and throw inside the hydration.
   */
  #crossedProp(expr: string): string | null {
    if (this.#rebinding === undefined) return null;
    const root = /^[A-Za-z_$][\w$]*/u.exec(expr)?.[0];
    return root !== undefined && this.#hookup.props.has(root) ? root : null;
  }

  /** The node variable an element was adopted under — for the radios of a group. */
  #varOf(el: ElementNode): string {
    return this.#elementVars.get(el)!;
  }

  /**
   * The listeners of one element, written into `$s()` (§4.5).
   *
   * `$nX && …` because a node may not be there: the DOM is the authority on position, and a
   * projection can leave a variable unassigned. Inside a block the body written to is the
   * BLOCK's, so a `@click` in a row of a `@foreach` registers in the `s()` of that row, with
   * its own nodes and its own `$d` — there is no special case to write here, and §6.17 falls
   * out of the scope rather than out of a rule of this emitter.
   */
  /**
   * What a marked row registers (SDD-37 §4.1): its node in the table of the name it delegates.
   *
   * ```js
   * $t0.set($n4, () => day);
   * ```
   *
   * **A getter, and not the value.** `day` is a parameter of the block that `u(...)` reassigns
   * on every reconciliation; a closure over it reads the current one, so the registration is
   * written ONCE and never has to be wired into the update path. A `$t0.set($n4, day)` would
   * serve the first turn's row for as long as the node lives.
   *
   * Into `c` and into `h` alike: a row the server painted is a row the client has to be able
   * to identify, or delegation would work on a page created and not on the same page adopted.
   * There is nothing to undo — the table is a `WeakMap`, so an entry leaves with its node.
   */
  #delegationMarks(el: ElementNode, v: string): void {
    for (const mark of this.#hookup.delegation.marks.get(el) ?? []) {
      this.#adoptLine(`${mark.table}.set(${v}, () => ${mark.name});`, el.openSpan.start);
    }
  }

  #listeners(el: ElementNode, v: string): void {
    for (const attr of el.attributes) {
      const b = classifyAttribute(attr, this.#source).value;
      if (b.type !== 'event' && b.type !== 'bus') continue;
      const at = b.value.expr;
      // A delegated handler is the same handler with a lookup around it (SDD-37 §4.1). It is
      // asked for FIRST because it is the narrower case: a binding with no delegated read is
      // not in the plan at all and takes the path it has always taken.
      const delegated = this.#hookup.delegation.reads.get(attr);
      const handler =
        delegated !== undefined
          ? delegatedHandler(this.#source, at, this.#hookup, delegated, this.#hookup.delegation.values.get(attr))
          : b.type === 'event'
            ? eventHandler(
                this.#source,
                at,
                this.#hookup,
                isDatumEvent(b.name) || this.#scope.emits(el.name, b.name),
                this.#hookup.delegation.values.get(attr),
              )
            : busHandler(this.#source, at, this.#hookup);
      if (handler === undefined) {
        // The emit does not throw (§5): the binding is dropped and the page still emits.
        this.#hookup.diagnostics.push(FUD0291({ span: at, by: 'emit' }));
        continue;
      }
      if (b.type === 'event') {
        // A `@fudic:error` takes the error: cancelled, it no longer goes to the error page.
        const listener = b.name === 'fudic:error' ? `($event) => { $event.preventDefault(); return (${handler})($event); }` : handler;
        this.#hook.line(`${v} && $d.push($dom.event(${v}, ${JSON.stringify(b.name)}, ${listener}));`);
        continue;
      }
      // A bus subscription reads no node — the listener goes on the document and the
      // context is the host — so it carries no `$nX &&` guard. What it does read is
      // `$host`, and saying so here is what makes the factory declare it.
      this.#hookup.hostUsed = true;
      this.#hook.line(`$d.push($dom.bus($host, ${this.#channel(b.eventName)}, ${handler}));`);
    }
  }

  /**
   * The channel a `bus:` subscribes, as an expression evaluated in `s()`.
   *
   * `bus:carrito` is the string; `bus:(EVENTOS.carrito)` is the expression, read where the
   * subscription happens. Both produce a listener that works. Resolving the name STATICALLY
   * (decision 28.c) is a different question and not this one: all it decides is who goes
   * into `fud-bus`, which is a fact about the page. A name that cannot be resolved is not
   * an error and still emits its listener — we do not protect what we cannot see.
   */
  #channel(name: string | RazorExpression): string {
    return typeof name === 'string' ? JSON.stringify(name) : `(${this.#slice(name.expr)})`;
  }

  /**
   * The values a child host receives, written into `$s()` — the point create and hydrate
   * converge on, so the child is served whichever way this instance came alive.
   *
   * The property of a signal is the PARENT's: decision 151 lets only a value cross the
   * shadow boundary, and SDD-17 makes it structural, because the props of a hydrated
   * instance travel serialized in `fud-state` and a signal is a function with a live `Set`
   * inside. A child therefore cannot subscribe to anything; the owner of the value is the
   * one who writes it again, once at hookup and once per notification.
   *
   * A host with nothing that can move among its values emits NOTHING (decision 142): a
   * constant crossed once, it is already in the markup the server painted, and `const` is
   * its exact semantics — a channel for it would be scaffolding around a value that cannot
   * move.
   *
   * **And "cannot move" is not "is not a signal".** That reading is what broke prop
   * drilling: in `padre → hijo → nieto`, the signal is the ROOT's, so only the first hop had
   * a channel. For `hijo`, `count` is a prop — no signal, so no channel, so `nieto` was
   * handed its value once at hookup and never heard from again, and the chain died at depth
   * one. What a prop has instead of a channel is the update pass: it is reassigned by `u`,
   * and right after that is exactly when the child has to be told (§4.2).
   *
   * **And a value that crosses by REFERENCE has neither** (BUG-24 §4.5). The child holds the
   * very cell the parent does, so there is nothing to reforward: the `$sub(count, …u(…))`
   * this used to emit for it is gone, and so is its slot in the update pass. It is still
   * handed over ONCE, because an instance the parent creates at runtime never received a
   * payload to have found it in.
   */
  #childValues(el: ElementNode, v: string): void {
    const slots = this.#slots(el);
    const bound = [...slots.values()];

    // The slots in the CHILD's declared order: the payload carries no schema, so the index
    // is the whole contract. A slot the parent does not bind is a hole in both passes.
    const cells = this.#scope.childProps(el.name)!.map((p) => slots.get(p.name));

    // The handover is DENSE, and stays dense (BUG-18 §4.1): every prop has to land, and the
    // array is the exact mirror of the `Object.values` the server serialized. The two
    // leading holes are `$dom` and `$shadow`, which the parent does not own.
    const last = cells.reduce((n, cell, i) => (cell === undefined ? n : i + 1), 0);
    const initial = cells
      .slice(0, last)
      .map((cell) => (cell === undefined ? '' : cell.signal === undefined ? cell.expr : `${cell.signal}()`))
      .join(', ');

    // ON THE CREATE PATH ONLY, and for every child host whether it binds anything or not:
    // an instance created here is one NOTHING PAINTED, so no page map names it, no payload
    // holds it and the cascade will never reach it. The parent is the only one who knows it
    // exists, so the parent is who raises it — with the very props it just composed, and
    // through the runtime, because what is missing is the child's definition and that is a
    // download. The adopt path stays untouched: those instances came from the server and
    // belong to the cascade.
    this.#usage.creates = true;
    const from = this.#scope.creator === undefined ? '' : `, ${this.#scope.creator}`;
    this.#create.mappedLine(here(el.openSpan.start), `$live(${v}, [${initial}]${from});`);

    const call = this.#scope.mayStay.has(el.name) ? '.u?.' : '.u';
    // A value that moves only with the ROW is renewed when the row moved, and then only — the
    // update pass below already covers it when something else of the host moves too. No
    // hookup call for it: `c` composed it into `$live` and `h` adopted what the server painted.
    if (bound.some((s) => s.row === true) && !bound.some((s) => s.changes)) {
      this.#rowMoves = true;
      this.#bodies.update.line(`if ($moved) ${v}${call}([, , ${initial}]);`);
    }

    if (!bound.some((s) => s.signal !== undefined || s.changes || s.ref === true)) return;
    this.#hook.line(`${v}${call}([, , ${initial}]);`);

    // What has no signal to subscribe to is renewed by the UPDATE PASS: the same handover,
    // recomposed from bindings that were just reassigned. Dense like the handover it repeats
    // — a prop that did not move recomputes to the same string and the child's own `$w`
    // drops it, so the cost of the extra slots is a comparison, not a DOM write.
    //
    // This is what makes drilling work to any depth. The pass reaches one level, that level
    // reassigns its props and runs its own update, which reaches the next: the chain advances
    // by one hop per level, in order, and no level needs to know how far the signal is.
    if (bound.some((s) => s.changes)) this.#bodies.update.line(`${v}${call}([, , ${initial}]);`);
    // A value read through a store or a form has no name to subscribe to, and no prop of this
    // component moves it: the pass that hands it over again has to hear the read itself, as a
    // value write that reads it does (`watchImports`).
    for (const s of bound) {
      if (s.changes && readsMember(s.expr, this.#scope.through)) this.#expressions.push([s.expr]);
    }

    for (const source of new Set(bound.flatMap((s) => (s.signal !== undefined ? [s.signal] : [])))) {
      // The update is SPARSE: one subscription per signal, and each writes ONLY the slots
      // that signal feeds. No `peek()` of the others, and a constant prop — `const` in the
      // sense decision 142 means — never travels again after the handover.
      //
      // Two statements and not an expression, and that is forced: there is no sparse array
      // literal. `[, , , $v]` is DENSE in its first three holes, each holding `undefined`,
      // which is precisely the value the child reads as "apply the default".
      const writes = cells
        .flatMap((cell, i) => (cell?.signal === source ? [`$p[${i + 2}] = $v;`] : []))
        .join(' ');
      // `$sub`, not a method: subscription left the `Signal` surface in SDD-31 §4.0, and
      // the alias lives in the `$` reserve so the author cannot shadow it — as does `$p`.
      this.#usage.subscribes = true;
      this.#hook.line(`$d.push($sub(${source}, ($v) => { const $p = []; ${writes} ${v}.u($p); }));`);
    }
  }

  /**
   * The values a host hands its child, by prop name: its `.prop` bindings, and only those
   * — the same set `componentPropsExpr` sends by SSR (BUG-16 §4.2). A plain attribute is
   * HTML's own vocabulary and belongs to the host, not to the child's contract.
   *
   * Which of them can MOVE is not a guess, and it is asked in two steps. A value whose
   * source is exactly the name of a `signal(...)` this component declares is reactive and
   * has a channel of its own. Everything else is asked the WEAKER question — does it read
   * anything that moves? — and only what answers no to both is a constant: `.prop="info"`
   * has no expression at all, and `.total="@(1 + 1)"` reads nothing that can change.
   */
  #slots(el: ElementNode): Map<string, Slot> {
    const out = new Map<string, Slot>();
    const declared = this.#scope.declared(el.name);
    // `...item` (decisions 146–149): one slot per key of the child's `T` that no `.prop` writes,
    // each a VALUE read off the object — never a bare name, so never a reference — and moving
    // exactly when the object does (81).
    const spread = spreadProps(this.#source, el, declared);
    if (spread.length > 0) {
      const changes = this.#spreadMoves(el);
      const row = !changes && this.#spreadRow(el);
      for (const p of spread) out.set(p.name, { expr: p.expr, changes, row });
    }
    for (const p of ruledProps(this.#source, el, declared, this.#hookup.controls.sites.get(el)?.limits)) out.set(p.name, { expr: p.expr, changes: false });
    for (const attr of el.attributes) {
      const b = classifyAttribute(attr, this.#source).value;
      // `control="@f.body"` on a component tag: the REFERENCE crosses, under the `ctrl` prop
      // (decision 112). It is the `ref` shape and not a new one, and that is the whole
      // argument of §4.6 in one line — what crosses is the model, named by the author at the
      // point of use, so the child subscribes to it on its own and no `u` is emitted for it.
      // Decision 151 is untouched: the emit builds no implicit reactive graph here.
      if (b.type === 'control') {
        out.set(CONTROL_PROP, { expr: this.#slice(b.value.expr), changes: false, ref: true });
        continue;
      }
      if (b.type !== 'property') continue;
      const how = crossing(this.#source, b.value, this.#scope.signals, declared?.(b.name));
      // By reference: the object goes in, once. No signal to hook onto and nothing that
      // `changes` — the child is not downstream of this parent any more, it is beside it.
      if (how?.kind === 'ref') {
        out.set(b.name, {
          expr: this.#reference(how.name, declared?.(b.name)?.channel),
          changes: false,
          ref: true,
        });
        continue;
      }
      const naked = how?.name;
      if (naked !== undefined) {
        out.set(b.name, { expr: naked, signal: naked, changes: false });
      } else {
        const expr =
          b.value.length === 0
            ? 'true'
            : crossingExpr(this.#source, attr, b.value, this.#scope.signals);
        const changes = this.#reads(b.value);
        out.set(b.name, { expr, changes, row: !changes && this.#readsRow(b.value) });
      }
    }
    return out;
  }

  /**
   * What actually goes into the slot of a value crossing by REFERENCE — which is not always
   * the name the author wrote (BUG-24 §4.6).
   *
   * The child reads a callback prop as `onSave()`, because its cell may still be empty when
   * its listener is registered and the read has to happen at DISPATCH. That convention only
   * holds if what lands in the slot is a CELL, and the parent's local name is not one: for a
   * `signal(…)` it is — `withCells` made the declaration and the cell the same object — but a
   * function has no initialiser to splice into, so its cell is the separate `$pK` the hookup
   * fills. Handing the bare function over made the child call it to read it: `sumar()` ran
   * with no argument, wrote `NaN`, and returned `undefined` for the call that followed.
   *
   * Two shapes, and the `??` is what makes them one expression. `$pK` is the cell on the `h`
   * path, so the parent hands back exactly what the runtime already put in the child's slice
   * and the two ends stay on the same object. On the `c` path there is no payload and no
   * cell, so the fallback is a reader over the closure — the same one every time, since the
   * function it names is a binding of this instance. A name with no cell at all (a callback
   * declared in the neutral zone) takes the fallback alone.
   *
   * A RELAY takes the name untouched, and it is the same rule seen from one level down: a
   * callback this component received as a prop is already the cell — the runtime resolved the
   * marker before handing the slice over — so wrapping it would mint a reader over a reader
   * and the grandchild's single `()` would unwrap one layer too few.
   *
   * Everything else crosses under its own name: a `Signal<T>` prop, and the `control` node of
   * SDD-34 decision 112, which the child reads directly and never calls to unwrap.
   */
  #reference(name: string, channel: 'signal' | 'fn' | undefined): string {
    if (channel !== 'fn' || this.#hookup.callbacks.has(name)) return name;
    const cell = this.#scope.cellOf(name);
    const reader = `() => ${name}`;
    return cell === undefined ? `(${reader})` : `(${cell} ?? (${reader}))`;
  }

  /**
   * Whether an attribute value reads anything this component can see move — asked with the
   * SAME function the level rule uses, because the two answers have to agree (`attrs.ts`).
   */
  #reads(value: readonly AttributeValuePart[]): boolean {
    return (
      readsMoving(value, this.#hookup.template.ast, this.#scope.moving) ||
      valueReadsMember(value, this.#source, this.#scope.through)
    );
  }

  /** Whether an attribute value reads a parameter of this block — it moves with the row. */
  #readsRow(value: readonly AttributeValuePart[]): boolean {
    return this.#params.size > 0 && readsMoving(value, this.#hookup.template.ast, this.#params);
  }

  /** Whether any `...object` of this host reads something that moves — the same question. */
  #spreadMoves(el: ElementNode): boolean {
    return spreadReadsMoving(el, this.#hookup.template.ast, this.#scope.moving);
  }

  /** And whether one reads a parameter of this block. */
  #spreadRow(el: ElementNode): boolean {
    return this.#params.size > 0 && spreadReadsMoving(el, this.#hookup.template.ast, this.#params);
  }

  /** Descend into an element: a level of its own, with its own cursor. */
  #children(el: ElementNode, v: string): void {
    if (el.children.length === 0) return;
    // A data `<script>` (decision 129) carries in its template the same verbatim text the
    // server writes, and neither adoption enters it: the level's cursor walks ELEMENTS, so
    // there is none to advance.
    if (dataScriptType(el) !== undefined) {
      // Its one child is the raw text the parser kept whole (decision 129).
      for (const child of el.children) this.#template.text((child as RawTextNode).value);
      return;
    }
    // An `@raw(…)` that owns the element (decision 18) is ONE value write: `c` paints it with
    // `$a` into the empty element its template has, `h` adopts the element without entering it — the HTML arrived inside it — and an
    // update rewrites the content, never the level around it.
    const raw = rawChild(el);
    if (raw !== null) {
      const expr = raw.expr.expr;
      const value = { text: this.#slice(expr), src: expr.start };
      const slot = this.#applyValue([value], ($v) => `$dom.setHtml(${v}, ${$v});`);
      this.#hookup.paintsHtml = true;
      // `h` writes nothing — the HTML arrived inside the element — but it does record what the
      // server painted, or the first update of ANY value would find the guard empty and rebuild
      // this HTML from scratch, taking the focus, the selection and what was typed in it along.
      this.#adopt.mappedLine(`$w[${slot}] = `, value, ';');
      return;
    }
    this.#depth += 1;
    const cursor = this.#cursorFor(el.children);
    // Every line of the descent is the element's own: when nothing inside it needs the walk, the
    // module leaves the whole descent out (`CodeWriter.settle`).
    const adopted = this.#adopted.get(v)!;
    const at = here(el.openSpan.start);
    if (cursor !== null) {
      // The braces are here to scope the cursor `let`, and for nothing else: a level that
      // declares none writes no block, because an empty `{ }` is bytes that say nothing.
      for (const out of [this.#adopt, this.#create]) {
        out
          .descentLine(adopted, 'open', at, '{')
          .indent()
          .descentLine(adopted, 'head', at, `let ${cursor} = $dom.firstElementChild(${v});`);
      }
    }
    this.#within.push(adopted);
    this.#items(this.#itemsOf(el.children), { root: false, dom: v, made: v, cursor, end: null }, NOTHING_AHEAD);
    this.#within.pop();
    if (cursor !== null) for (const out of [this.#adopt, this.#create]) out.dedent().descentLine(adopted, 'close', '}');
    this.#depth -= 1;
  }

  /** One construct, `@await` included: a block with a life of its own, handed over whole (SDD-30). */
  #construct(
    node: ControlConstruct,
    level: Level,
    site: {
      readonly tail: Tail;
      readonly anchor: string | null;
      readonly at: RunContext;
      readonly mount: CodeWriter;
      readonly follow: boolean;
    },
    liveAnchor?: string,
  ): string {
    // What decides the construct is read by the parent, like a value write: watched the same way.
    for (const read of headerReads(node, this.#source)) this.#expressions.push([read]);
    return this.#sink.construct(node, {
      level,
      ...site,
      ...(liveAnchor === undefined ? {} : { liveAnchor }),
      ns: this.#ns,
      bodies: this.#bodies,
      // Only a construct at the root: one inside an element builds that element's children.
      ...(this.#slot !== undefined && level.root ? { slot: this.#slot } : {}),
    });
  }
}

/** What lies ahead of each item of a level, given what lies ahead of the level itself. */
function tailsOf(items: readonly EmitItem[], tail: Tail): readonly Tail[] {
  const tails: Tail[] = [];
  let ahead = tail;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    tails[i] = ahead;
    const item = items[i]!;
    // A construct makes `any` true and `element` no truer: its body may render nothing.
    if (item.kind === 'node') ahead = { element: ahead.element || isElement(item.node), any: true };
  }
  return tails;
}

/**
 * Whether a block body's template has anything to clone: an element, a comment, or the text of a
 * run. Decided from the items, before the walk that writes the template from them, so the `c`
 * path knows whether `$f` exists.
 */
function templateHolds(items: readonly EmitItem[], follow: boolean): boolean {
  return (
    markerSites(items).length > 0 ||
    (follow && closesBody(items)) ||
    items.some((item) => (item.kind === 'run' ? item.text !== '' : isElement(item.node)))
  );
}

/** Whether a piece of the tree holds an `@{ }` at any depth: what makes a closure `inPlace`. */
function holdsInlineCode(value: unknown, seen: WeakSet<object>): boolean {
  if (typeof value !== 'object' || value === null || seen.has(value)) return false;
  seen.add(value);
  if ((value as { readonly type?: unknown }).type === 'inline-code') return true;
  return Object.values(value).some((item) => holdsInlineCode(item, seen));
}

/**
 * One rendering pass of a closure: its reconciliation, and the value writes. In order when the
 * closure is `inPlace` — the values were evaluated inside the reconciliation, at their place,
 * and `$a` only applies them — and `$a` first otherwise, as it always was.
 */
export function renderPass(inPlace: boolean, reconcile: string): string {
  return inPlace ? `${reconcile.trim()} $a();`.trim() : `$a();${reconcile}`;
}
