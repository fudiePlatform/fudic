/**
 * `@code` extraction for the SSR emit: read the component's `props<T>()` object pattern
 * and its `signal(init)` declarations out of the JS parsed by Oxc (SDD-11).
 *
 * Oxc hands back an untyped estree-shaped node whose children are reached by property
 * name. That stringly-typed access is quarantined here behind `field` / `fieldArray`
 * and the `is()` discriminant check, so the traversal below reads as plain typed code
 * and the rest of the emit never touches an `OxcNode` index. Offsets come back in the
 * synthetic batch buffer and are mapped to the original source via `mapOffset`.
 */

import type {
  ComponentDocument,
  LayoutDocument,
  RouteDocument,
} from '../document/index.js';
import type { HtmlContent } from '../html/index.js';
import type { ResolvedComponent } from './resolve.js';
import type { Diagnostic, Span } from '../types/index.js';
import { isEmptySpan, span } from '../types/index.js';
import { FUD0290, FUD0684 } from '@fudic/diagnostics';
import { JsBatch, isHookStatement, scanHooks, type HookShadow, type HookUse, type JsFragmentKind, type OxcNode } from '../oxc/index.js';
import { unwrapParens } from '../binding/index.js';
import {
  awaitedReads,
  collectAttributeJs,
  collectTemplateJs,
  type AwaitedRead,
  type JsFragmentVisitor,
} from './constructs.js';
import type { Anchor } from './writer.js';
import { formSendDiagnostics } from './controls.js';
import { iconFacts, type IconFacts } from './icon-facts.js';
import { formFills, type FormFill } from './form-fill.js';
import { deferredSpans, serverCut } from './server-cut.js';
import {
  changeableBindings,
  freeReferenceNodes,
  freeReferences,
  reservedIdentifiers,
  setCalls,
  topLevelBindings,
  topLevelFunctions,
  topLevelTasks,
  type FragmentAst,
} from './scope.js';

/** One destructured prop from `props<T>()`, with its default expression source if any. */
export interface Prop {
  readonly name: string;
  readonly def?: string;
  /**
   * The property inside the `{ … }` of `props<T>()`, in SOURCE coordinates — `theme` for a
   * bare key, `theme = "light"` for one with a default.
   *
   * A prop was a nameless fact until SDD-40: every reader wanted the name and the shape of
   * the crossing, and none of them had anything to say ABOUT the declaration. `FUD0701` does
   * — a layout prop that asks for a reactive is wrong where it is written — and a diagnostic
   * without a span is a diagnostic a language server cannot place (repo invariant).
   */
  readonly at: Span;
  /**
   * `false` only when the key of `T` is written WITHOUT `?`. When `T` cannot be read at all
   * nothing can be proven about it, so every prop reads as optional and a build invents no
   * error (BUG-23 §4.4).
   */
  readonly optional: boolean;
  /**
   * What the child asks to be handed by REFERENCE (props-spec decision 153): `'signal'` when
   * its type is `Signal<…>`, `'fn'` when it is a function signature, absent otherwise.
   *
   * It is read off `T` and nowhere else, for the same reason `optional` is: what decides the
   * form of the crossing is what the CHILD declares, and a `T` this file cannot read declares
   * nothing — so a build with no type argument marks no channel and everything keeps crossing
   * by value, byte for byte (BUG-23 §4.4).
   */
  readonly channel?: 'signal' | 'fn';
  /**
   * The source of the key's type in `T`, verbatim — `string`, `Signal<number>`, `Post[]`.
   *
   * Absent when the key declares none or when `T` is not a literal this file can read, which
   * is the same «not provable» the other two fields already mean. Two readers, both of which
   * want the text and not a resolved type: `FUD0703` compares what two layouts of one chain
   * wrote under the same name, and the editor's repair writes a value OF the type.
   */
  readonly type?: string;
  /**
   * The name of the rest binding that gathers this key — `resto` in
   * `const { label, ...resto } = props<T>()` — or absent for a key destructured by name.
   *
   * A gathered key is a prop like any other for whoever hands it over (it has its slot in the
   * payload, the parent writes it with a `.`), but it has no local of its own: what the
   * component reads is the rest object. So it exists only when `T` can be read — the keys of a
   * rest are the keys of `T` nobody named, and a `T` this file cannot read names none.
   */
  readonly rest?: string;
  /**
   * The JSDoc of the key in `T`, delimiters included, in SOURCE coordinates: the one before the
   * member, or the one after its type, where the formatter may park it. Absent when it has none.
   */
  readonly doc?: Span;
}

/**
 * One reactive declaration of `@code`: `const x = signal(init)` or
 * `const x = computed(fn)`.
 *
 * Both kinds go in the SAME list on purpose (SDD-31 §4.7). What that list answers is «can
 * this name move?», and the answer decides whether a `.prop` crosses a value or a reference
 * (decision 151) and whether the parent emits a subscription — and it is the same answer for
 * the two. Only the server's inert stub cares which one it is, so only `kind` distinguishes
 * them.
 */
export interface Reactive {
  readonly name: string;
  /** `signal` → the initial value's source. `computed` → the derive function's, verbatim. */
  readonly init: string;
  readonly kind: 'signal' | 'computed';
  /**
   * The whole declarator — `n = signal(0)` — in SOURCE coordinates.
   *
   * `at` says where to SPLICE; this says where the declaration IS, which is a different
   * question and the one a diagnostic asks. `FUD0700` is its first reader: a layout declares
   * no reactive state, and what is wrong there is the declaration and not its call.
   */
  readonly span: Span;
  /**
   * Where the `signal(…)` / `computed(…)` CALL starts in the `.fud`.
   *
   * The client emit splices `$pK ?? ` in front of it when the name occupies a cell (BUG-24
   * §4.4), and an offset is the only way to do that: the `@client` body is copied verbatim,
   * so a `signal` inside a string or a comment is not a declaration and a text search would
   * not know the difference.
   */
  readonly at: number;
  /** Where its argument is in the `.fud`, for the client emit to wrap it. Absent without one. */
  readonly arg?: Span;
  /**
   * The callee as the author wrote it — `signal` — when the initial value is exactly `now()`
   * (SDD-61 §3.12). Absent otherwise.
   *
   * Such a signal always occupies a slot of its instance: the server evaluates the instant
   * once, it travels in `fud-state`, and the client that hydrates takes it from there instead
   * of calling `now()` again. The callee is kept because the client wraps the slot's value in
   * a signal of its own, under whatever name the author imported it as.
   */
  readonly now?: string;
  /**
   * Present when a `signal`'s initial value reads `data`: it is sown from it (BUG-55 §2).
   *
   * A route that asks for its `data` again sows it again from the new one, so a list the page
   * paints from a signal says what the server says. A `computed` is never marked: it derives
   * on its own, and its `init` is a function, not a value to write.
   */
  readonly seeded?: true;
}

/**
 * One call to the `emit` of `@fudic/dom` inside `@code { @client }`, in SOURCE coordinates
 * (SDD-15 §4.4). The developer writes `emit(name, detail)` and never sees the host; the
 * compiler splices it in as the `this` of the call, so the exported type stays honest.
 *
 * Three offsets and not a text match, because none of this is a `replace` over the source:
 * `import { emit as fire }` is legal and then the name to patch is `fire`, and an `emit`
 * inside a string or a comment is not a call at all. Both facts are the AST's to state.
 */
export interface EmitCall {
  /** End of the callee identifier: where `.call` is spliced in. */
  readonly calleeEnd: number;
  /** Where `$host` goes: before the first argument, or before the `)` of a call with none. */
  readonly hostAt: number;
  /** Whether the call already carries arguments, and so needs a comma after `$host`. */
  readonly hasArgs: boolean;
  /**
   * The event name, when the first argument RESOLVES statically (§4.4, decision 28.c) —
   * and in v1 that means a string literal and nothing else. It is what puts this tag in
   * `fud-bus`; the splice above happens either way.
   *
   * Absent is not an error and produces no diagnostic: the binding still works as a plain
   * DOM listener, it just does not take part in directed hydration. We do not protect what
   * we cannot see. A `const` local and an imported `as const` are the widening decision 28.c
   * also admits; the second needs the module graph, which one file's model does not have.
   */
  readonly name?: string;
  /**
   * The second argument — the event's detail — in SOURCE coordinates, when the call passes one.
   * The contract asks the checker for its type there.
   */
  readonly detail?: Span;
  /**
   * Where the innermost statement holding the call starts, in SOURCE coordinates: a JSDoc
   * written right before it documents the event.
   */
  readonly statement: number;
}

/**
 * The `@code { @client }` body, split where the JS module grammar forces it: an `import`
 * declaration is only legal at the top level of a module, but the rest of the region has
 * to live INSIDE the factory closure, because that is where it is per instance (§4.7).
 *
 * Both halves are the author's source, copied verbatim — including its TypeScript. The
 * emitted chunk is bundler input, and stripping types is the bundler's job (esbuild, via
 * the Vite plugin); the compiler parses JS/TS, it does not transpile it.
 */
export interface ClientCode {
  /** `import` declarations, hoisted to module scope. */
  readonly imports: string[];
  /** Everything else, in source order, for the body of the factory closure. */
  readonly body: ClientStatement[];
}

/**
 * One top-level statement of the NEUTRAL zone — the half of `@code` that runs on BOTH sides,
 * and until SDD-34 the half that reached NEITHER emitted module.
 *
 * The zone used to contribute only two things: the `props<T>()` destructuring and the
 * reactive declarations, both of which the emit writes in its own shape. Everything else was
 * read for those two facts and then dropped, so decision 33.c — *imports inside the regions,
 * hoisted at emit* — was true of `@client` alone, and an `import { userForm } from
 * './user.form.js'` named a binding that existed in no module. That is the shape SDD-34 needs:
 * a form is written in a `.ts` and IMPORTED by the view, so that the server renders its values
 * and the client hydrates the very same object — and `control="@userForm.title"` compiles to a
 * call that has to find `userForm` on both sides.
 *
 * **What declares a TYPE and nothing else does not travel.** A `type Post = …`, an
 * `interface`, an `import type` — the emit reads them (that is how `props<T>()` resolves) and
 * neither module runs them. The same goes for a type specifier inside a value import, which is
 * why a mixed `import { type Post, userForm }` is NARROWED rather than copied: the specifier
 * sits in the middle of a list and cutting it textually would take a comma with it.
 *
 * Everything else is the author's source, verbatim — annotations included. A neutral
 * `const f: Form<Post> = form(schema)` is TypeScript, so both emitted modules are TypeScript
 * whenever the author wrote it, and both are stripped by the plugin on their way through the
 * bundler. That was already the rule for the client chunk (`?client`) and for `@server`; the
 * component's server module joins them, because until now nothing of the author's ever
 * reached it.
 */
export interface NeutralStatement {
  /** The author's source, with any type-only import specifier removed. */
  readonly text: string;
  /**
   * Where `text` starts in the `.fud`, so the emit can anchor it (SDD-13 / SDD-19 §4.6).
   *
   * The neutral zone is the author's own code, copied verbatim into both emitted modules —
   * it is the half of a component a breakpoint is actually set in. Written through plain
   * `line()` it reached the output carrying no offset at all, so no `.fud` had a single
   * mapping to its `@code`. `ClientStatement` has carried its `at` since SDD-34 for the same
   * reason; this is the neutral half catching up.
   */
  readonly at: number;
  /** Line starts and identifiers inside `text`, so it can hold breakpoints and resolve names. */
  readonly anchors: readonly Anchor[];
  /** An `import` is only legal at module scope; everything else goes inside the function. */
  readonly hoisted: boolean;
  /** The module an `import` reads, as written: `@fudic/i18n`. Absent for any other statement. */
  readonly from?: string;
  /**
   * Whether this line REGISTERS something (SDD-38 §4.5).
   *
   * The server runs it where it stands; the browser must not. A provider's owner may be
   * level 1, with no chunk for the factory to live in, so it travels in the route's IoC
   * module instead — which is fetched only when somebody on that route injects.
   */
  readonly provides: boolean;
  /**
   * The server's half of a line that declares a reactive beside something else, `const k = 2, n =
   * signal(k)`: the browser has that line whole among its own statements, and does not run this one.
   */
  readonly half?: true;
}

/** `personForm.$set(data.person)` at the top level: what the server fills the form with to paint. */
export interface FillStatement extends Pick<FormFill, 'local' | 'name' | 'partial'> {
  /** The value, as the author wrote it. */
  readonly text: string;
  /** Where the statement starts in the `.fud`. */
  readonly at: number;
}

/**
 * One top-level statement of `@client`, and where it came from.
 *
 * The offset travels with the text because a later pass — the one that knows the GRAPH, and
 * therefore which names occupy a cell — has to splice into it (BUG-24 §4.4). `extractCode`
 * cannot do that itself: whether a name crosses by reference is a fact about the CHILD, and
 * this pass reads one file.
 */
export interface ClientStatement {
  /** The statement's source, with the `emit(…)` host and the cell reads already spliced in. */
  readonly text: string;
  /** Where `text` starts in the `.fud`. */
  readonly at: number;
  /** Line starts and identifiers inside `text`, so it can hold breakpoints and resolve names. */
  readonly anchors: readonly Anchor[];
  /**
   * What this pass already inserted, as an offset RELATIVE to `at` and the length it added.
   *
   * A later splice has to land on a character, and the characters moved: without this the
   * cell rewrite of BUG-24 §4.4 would compute its position against the author's source and
   * write into the middle of an `emit.call($host, …)` this pass had put there.
   */
  readonly splices: readonly Splice[];
}

/** One edit already applied to a statement's text, by how much it moved what follows. */
export interface Splice {
  readonly at: number;
  /** The characters gained — NEGATIVE when the edit replaced more than it wrote. */
  readonly length: number;
}

/**
 * One `inject(...)` or `provide(...)` written in a `@code`, in SOURCE coordinates
 * (SDD-38 §3.4).
 *
 * By offset and never by text, for the same reason `emit(…)` is: the body of a region is
 * copied verbatim, so an `"inject("` inside a string and a `// inject(` in a comment are
 * not calls — and `import { inject as ask }` is legal, after which the name to rewrite is
 * `ask`. Both facts are the AST's to state.
 */
export interface DiCall {
  readonly kind: 'inject' | 'provide';
  /** The zone it was written in — the zone decides where it runs (SDD-38 §4.1). */
  readonly zone: CodeZone;
  /** The provider expression's source, verbatim: `Cart`, `LOCALE`. */
  readonly provider: string;
  /** Where that expression is, in SOURCE coordinates: the span a diagnostic points at. */
  readonly providerSpan: Span;
  /**
   * The module specifier the provider's leading identifier was imported from, when it was
   * imported at all. It is the one import hop a build follows to ask whether anybody
   * registers this class — and its absence is why a locally declared provider is never
   * reported (SDD-38 §6.21).
   */
  readonly from?: string;
  /**
   * The name this call was declared INTO, when it was the whole initialiser of one:
   * `db` in `const db = inject(Db)`. Absent for a call written anywhere else, because
   * only a name a region binds can be read from somewhere the region does not reach.
   */
  readonly binds?: string;
  /** Start of the callee identifier, and of the `(` after it: the rewrite is a prefix splice. */
  readonly at: number;
  readonly open: number;
}

/**
 * How a region reads `data`: not at all, by a knowable set of roots, or in a way no read of
 * the AST can bound (SDD-39 §4.8).
 */
export type DataAccess =
  | { readonly kind: 'none' }
  // `at` is the FIRST read, in source coordinates: a diagnostic about reading `data` has to
  // point at a place the author can see, and the first one is where they would look.
  | { readonly kind: 'roots'; readonly roots: readonly string[]; readonly at: Span }
  | { readonly kind: 'all'; readonly at: Span };

/**
 * Which half of `@code` a statement went to (SDD-60 §4.8): the server's cut, which both sides
 * evaluate, or the browser's alone.
 */
export type CodeZone = 'neutral' | 'client';

/**
 * The top-level statements of one zone, split where the JS module grammar forces it: an
 * `import` is only legal at module scope, and everything else belongs inside the function
 * the zone is emitted into.
 *
 * The same shape as `ClientCode`, and deliberately so — one way of carrying their text, so
 * no emitter has to learn a second one.
 */
export interface ZoneCode {
  readonly imports: string[];
  readonly body: ClientStatement[];
}

/** Where a source-relative offset ended up in a statement's text, after its own splices. */
export function splicedOffset(statement: ClientStatement, sourceOffset: number): number {
  const rel = sourceOffset - statement.at;
  return statement.splices.reduce((out, s) => (s.at <= rel ? out + s.length : out), rel);
}

/**
 * The AST of every JS fragment the TEMPLATE holds — interpolations, attribute values,
 * control headers, keys and `@{ … }` — keyed by its source span.
 *
 * It exists because the block render has to tell a reference from a declaration (SDD-30
 * §3.3), and that is a question only the AST answers. Registering these in the SAME batch
 * as `@code` is what keeps the golden rule intact: one Oxc invocation per file, whether it
 * is asked one question or a hundred.
 */
export interface TemplateJs {
  /** The AST at `span`, or an empty list when nothing was registered there. */
  ast(span: Span): FragmentAst;
  /**
   * A node offset back in the `.fud`. Oxc node offsets are BUFFER coordinates (§4.4), and
   * an emitter that has to slice a sub-expression out of a fragment — the callee of an
   * event binding, its argument list — needs the source positions to do it.
   */
  offset(bufferOffset: number): number;
}

export interface ExtractedCode {
  readonly props: Prop[];
  /** Every name the component declares with `signal(...)` or `computed(...)`, in order. */
  readonly signals: Reactive[];
  readonly client: ClientCode;
  /**
   * The neutral zone, in source order, minus what the emit writes in its own shape.
   *
   * A `props<T>()` destructuring and a `signal(...)`/`computed(...)` declaration are NOT here:
   * the two modules each write their own form of those — the props pattern with its defaults,
   * the reactive inert on the server and cell-spliced on the client — and copying the source
   * beside them would declare the same name twice.
   */
  readonly neutral: readonly NeutralStatement[];
  /** What fills a form before the server paints with it, in source order. */
  readonly fills: readonly FillStatement[];
  /** The parsed JS of the template. Empty for a document with no renderable tree. */
  readonly template: TemplateJs;
  /**
   * The `@code { @client }` names whose VALUE can change (§3.3).
   *
   * They are what a block has to take by parameter. A `const` or a `function` nobody
   * reassigns is not here: `u` would have nothing new to hand it, so it reaches the block
   * through the closure and a parameter for it would be noise in the signature.
   */
  readonly mutable: ReadonlySet<string>;
  /**
   * The names `@code { @client }` declares at its top level, in the order it declares them.
   *
   * It is what orders the cells of a component inside its payload slice (BUG-24 §4.2), and it
   * covers a `function` as much as a `const`: a callback crosses by reference exactly like a
   * signal does, and the two have to be laid out by one rule.
   */
  readonly clientNames: readonly string[];
  /**
   * The `@client` names declared as FUNCTIONS, and the ones this component calls `.set(…)` on.
   *
   * Both are what the crossing rules of §4.9 compare a value against: a callback prop has to
   * be fed a function, and a `computed` may not cross to a prop the child WRITES — a derived
   * value is not writable (SDD-31 §4.3), and the child is the one who would try.
   */
  readonly clientFunctions: ReadonlySet<string>;
  readonly setCalls: ReadonlySet<string>;
  /**
   * The names `@code { @client }` IMPORTS from another module — a store, in practice.
   *
   * They are the reactive sources this file cannot prove anything about: the module is
   * somewhere else, the emit is per file, and `const count = signal(0)` in `store.ts` is a
   * declaration this component never sees. Without them a module-level signal crosses by
   * reference, reads correctly, and never repaints — the value is right and nobody is
   * listening, which is a defect that appears and vanishes with whatever repaints beside it.
   *
   * Type-only imports are NOT here: they are erased, and a `$sub` on an erased binding is a
   * `ReferenceError`. Neither are the framework's own packages — `signal`, `computed`,
   * `emit` and their siblings are never a component's state, and a line per import is a line
   * every instance of the tag downloads.
   */
  readonly clientImports: readonly string[];
  /**
   * Where each of those names comes from: the module as written (`./stores/cart.js`) and the
   * name it exports (`default`, `*` for a namespace). Two components that import one module
   * share its state, and whether a name can hold state is the module's to say (finding 68).
   */
  readonly clientImportSources: readonly ImportedBinding[];
  /**
   * The top-level names bound to a `task(…)` (SDD-68 §3.1): names that move, and that the
   * pass subscribes to through what the view reads of them.
   */
  readonly tasks: readonly string[];
  /**
   * Whether `@code { @client }` calls `effect(...)` at its top level (SDD-39 §4.6).
   *
   * It is what puts a tag — or a route — in `fud-eager`: an effect is by definition what
   * happens with nobody touching anything, so one that waits for a gesture is not an effect.
   * The clock of §6.21 is the case that makes it: unhydrated it paints the server's time and
   * freezes, which is not "works worse", it is does not work.
   *
   * Top level only: an `effect` inside a helper is flow
   * analysis, and flow analysis belongs to the language server (§7).
   */
  readonly clientEffects: boolean;
  /**
   * Whether the browser half does something on its own when it loads, which makes the file
   * hydrate (SDD-60 §4.8). The client zone holds every declaration the markup does not read,
   * and a declaration does nothing until it is called: what counts is a top-level statement that
   * runs, as `document.title = …` or `setInterval(…)`.
   */
  readonly clientRuns: boolean;
  /** Every name the `@code` declares at its top level, whatever its zone: what a linked `.fudapi` may not give again (`FUD1113`). */
  readonly declared: readonly string[];
  /**
   * Every call to a lifecycle hook (`afterHydrate(…)`, `onConnect(…)`…), in source order. The
   * client registers the top-level ones; the server and the Service Worker drop them.
   */
  readonly hooks: readonly HookUse[];
  /** Every declaration or import of the `@code` named like a hook (`FUD1562`). */
  readonly hookShadows: readonly HookShadow[];
  /** Every name the top-level hook calls read from outside them: in a layout, a prop is `FUD1563`. */
  readonly hookReads: readonly { readonly name: string; readonly span: Span }[];
  /**
   * What the client half reads out of `data` — what `load()` returned (SDD-39 §4.8).
   *
   * `load` runs on the server and its result lives there; the moment a `@client` handler can
   * read it, it has to travel. It travels TRIMMED, and this is what says to what: the ROOTS
   * the region reads, so `data.user` and `data.items[0].id` publish `user` and `items` and
   * the rest of the payload never leaves the server.
   *
   * `all` is the overapproximation, and it is deliberate: `data[campo]` names no root that
   * can be known, and a function the region hands `data` to reads whatever it likes. It is
   * NOT a diagnostic — that would be a warning for writing correct JavaScript — so it
   * silently sends everything (§4.8).
   */
  readonly dataAccess: DataAccess;
  /**
   * Every `emit(...)` of `@client` (§4.4), as the walk finds them — the patches are applied
   * by descending offset, so the order they arrive in is not one of. Empty when the
   * component does
   * not import `emit` from `@fudic/dom`, and that is the whole test: a raw
   * `host.dispatchEvent(...)` is valid DOM and stays untouched, because it does not
   * participate in directed hydration — which is exactly the distinction `emit` buys.
   */
  readonly emitCalls: readonly EmitCall[];
  /**
   * Every `inject`/`provide` of this `@code`, in source order (SDD-38 §3.4).
   *
   * Empty when the component does not import them from `@fudic/di`, and that is the whole
   * test — a local function of the same name is the author's, and a DI call is a fact about
   * bindings rather than about a word.
   */
  readonly di: readonly DiCall[];
  /**
   * The statements that REGISTER and run in a browser — the cut's and the client's — with
   * the imports they reference (SDD-38 §4.5).
   *
   * They are what the component's IoC module is built out of, and the reason there is one:
   * the owning ancestor may be N1, with no chunk at all, so its factory cannot live inside
   * it. It lives beside it, in a module that is fetched only when the page publishes a map
   * that names this tag.
   */
  readonly providers: ZoneCode;
  /** What this `@code` says about the icons of the guide: the props that take one, and from where. */
  readonly icons: IconFacts;
  /**
   * What Oxc had to say about this `@code`, already in source coordinates (BUG-13 §5.3).
   *
   * Without them the three lists above are ambiguous: empty reads as "there was no code"
   * whether the block was absent or unparseable, and the emit then writes a module that
   * references identifiers nobody declares. Empty here means the JS parsed.
   */
  readonly diagnostics: readonly Diagnostic[];
}

// ── Typed access over the untyped Oxc node (the only place that indexes by name) ──
// A type predicate, not just a boolean: a node reached by `field` may be absent, and the
// check that says which kind it is is also the check that says it is there.
const is = (node: OxcNode | undefined, type: string): node is OxcNode => node?.type === type;
// `?? undefined`, and it is not decoration: Oxc writes an ABSENT field as `null`, not as a
// missing key — `export { load }` is an `ExportNamedDeclaration` whose `declaration` is
// `null` — and a reader that only guarded for `undefined` passed that `null` straight into
// the next `field(...)` and threw. `is()` already treated the two alike; this makes the
// accessor do the same, once, for every reader.
const field = (node: OxcNode, key: string): OxcNode | undefined =>
  (node[key] as OxcNode | null | undefined) ?? undefined;
const fieldArray = (node: OxcNode, key: string): OxcNode[] => (node[key] as OxcNode[] | undefined) ?? [];
const name = (node: OxcNode): string => String(node['name']);

type MapOffset = (bufferOffset: number) => number;

/**
 * A file whose `@code` this extraction reads — the four roles that have one.
 *
 * A layout joined the list in SDD-40, and it joined it for ONE answer: its props. Its markup
 * is still static (SDD-39 §7), so it has no client half to split a `@code` for, and what
 * `layout.ts` takes out of here is `props` and `diagnostics` and nothing else — everything
 * the extraction would also report about a `@server` or a `@client` region of a layout is a
 * region that has no business existing, and `FUD0700` is the one voice that says so.
 *
 * One vocabulary, four roles: a layout declares props with the same `props<T>()` a component
 * and a route use, so it reads them with the same code (SDD-40 §5).
 */
export type CodeDocument = ComponentDocument | RouteDocument | LayoutDocument;

/**
 * The JS fragments of a document's TEMPLATE, whichever role it takes.
 *
 * The three differ only in where their markup hangs: a component's inside the `<template>`
 * its host wrapper opens, a route's at the top level plus one list per `@section`, a layout's
 * inside its `<body>`. A section is registered like any other run of markup — it is another
 * position of the same walk, not a second kind of tree (SDD-39 §4.4).
 */
/** The markup a document's template is made of, sections included; a layout's is its body. */
export function templateRootsOf(doc: CodeDocument): readonly HtmlContent[] {
  if (doc.type === 'route-document') return [...doc.markup, ...doc.sections.flatMap((s) => s.children)];
  if (doc.type === 'layout-document') return doc.body.children;
  return doc.template?.children ?? [];
}

function collectDocumentJs(doc: CodeDocument, register: JsFragmentVisitor): void {
  if (doc.type === 'route-document') {
    // Its `<head>` too: the server paints it from the same `@code`, so what it reads is in the cut.
    if (doc.head !== undefined) collectTemplateJs(doc.head.children, register);
    collectTemplateJs(doc.markup, register);
    for (const section of doc.sections) collectTemplateJs(section.children, register);
    return;
  }
  if (doc.type === 'layout-document') {
    // The `<html>` tag's OWN attributes FIRST, which is source order and is the whole point
    // for a layout: since SDD-40 they are emitted through the attribute machinery like any
    // other element's, so `<html lang="@culture">` needs a fragment to parse (§4.4). Its
    // attributes only — descending would walk the document twice.
    collectAttributeJs(doc.html, register);
    // The `<body>`'s own attributes too: the emit writes them from the source, but the rule of
    // what a body may hold (`FUD0704`) reads them by their AST, and a fragment nobody
    // registered is one it could not tell a prop read from any other expression (BUG-44).
    collectAttributeJs(doc.body, register);
    collectTemplateJs(doc.body.children, register);
    return;
  }
  // The host wrapper's own attributes FIRST, which is source order — it opens the file's
  // markup. Its attributes only: descending would walk the `<template>` a second time, and
  // registering a span twice is two Oxc fragments for one piece of source.
  if (doc.host !== undefined) collectAttributeJs(doc.host, register);
  // Then the `<template>`'s own attributes: an event there is a listener on the shadow root,
  // and its handler needs an AST exactly like the host's does.
  if (doc.template !== undefined) collectAttributeJs(doc.template, register);
  collectTemplateJs(doc.template?.children ?? [], register);
}

/**
 * Extract, in ONE Oxc invocation for the whole file, everything the two emit branches need
 * out of `@code`: the `props<T>()` pattern (with its defaults), the `signal()` initials the
 * server branch renders inert, and the `@client` region split into imports and body.
 *
 * The batch's diagnostics come out with them. A parse that failed is not a component
 * without code, and the caller is the only one that can still tell the difference.
 */
export function extractCode(source: string, doc: CodeDocument): ExtractedCode {
  const props: Prop[] = [];
  const signals: Reactive[] = [];
  const client: ClientCode = { imports: [], body: [] };
  const own: Diagnostic[] = [];

  const batch = new JsBatch(source);
  const parts = doc.code?.parts ?? [];
  const ids = parts.map((p) => batch.add('module-statements', p.js));
  // The template's fragments go into the SAME batch, after `@code`: registration order is
  // only the order of the synthetic buffer, and the spans are what anyone looks them up by.
  const fragments = new Map<string, number>();
  const register = (kind: JsFragmentKind, at: Span): void => {
    if (isEmptySpan(at)) return; // a degraded header has its own diagnostic already
    fragments.set(spanKey(at), batch.add(kind, at));
  };
  collectDocumentJs(doc, register);

  const result = batch.parse();
  const map = result.value.mapOffset;

  // The named types of `@code`, collected BEFORE anything is read: `props<Props>()` may be
  // written above its own `type Props = { … }`, and a hoisted declaration is visible either way.
  const named = new Map<string, OxcNode>();
  ids.forEach((id) => {
    const root = result.value.ast(id);
    const stmts = Array.isArray(root) ? (root as OxcNode[]) : [root as OxcNode];
    for (const stmt of stmts) collectNamedType(stmt, named);
  });

  const clientStatements: OxcNode[] = [];
  const neutralStatements: OxcNode[] = [];
  // Every top-level statement of `@code`. Imports are read off THIS and not off
  // `clientStatements`, because a module the TEMPLATE reads sits in the cut: the template is
  // painted on both sides, and the cut is where its names have to be.
  const allStatements: OxcNode[] = [];
  // The cut as the two modules carry it, held as AST until the DI calls are known: its text
  // is spliced (`inject(` → `injectFrom($ioc, `), so it cannot be sliced before the pass that
  // finds those calls has run.
  const neutralKept: { readonly stmt: OxcNode; readonly remaining?: readonly OxcNode[] }[] = [];
  /** The lines both sides have: see `NeutralStatement.half`. */
  const halves = new Set<OxcNode>();
  // The `@code` is browser code, all of it (SDD-60 §4.8): what the markup reads goes to the
  // cut, which both sides evaluate; everything else to the client's. A layout has no cut: its
  // `@code` only declares props, and whatever else it holds is `FUD0700`'s to say.
  const sliced = doc.type !== 'layout-document' && parts.length > 0;
  const written = ids.flatMap((id) => {
    const root = result.value.ast(id);
    return Array.isArray(root) ? (root as OxcNode[]) : [root as OxcNode];
  });
  const filling = sliced ? formFills(written) : new Map<OxcNode, FormFill>();
  const fills = [...filling].map(([stmt, { local, name, partial, value }]): FillStatement => ({
    local,
    name,
    partial,
    text: source.slice(map(value.start), map(value.end)),
    at: map(stmt.start),
  }));
  const cut = sliced ? cutOf(written, [...filling.values()].flatMap((f) => [f.form, f.value]), fragments, doc, result.value.ast) : undefined;
  for (const id of ids) {
    const root = result.value.ast(id);
    const stmts = Array.isArray(root) ? (root as OxcNode[]) : [root as OxcNode];
    for (const stmt of stmts) {
      // The declarators are read on BOTH sides, and what comes back is what the emit does NOT
      // write in a shape of its own, which is exactly what the cut still has to carry.
      const reactives = signals.length;
      const remaining = readDeclarators(stmt, source, map, props, signals, named);
      let zone: CodeZone = cut === undefined || cut.has(stmt) ? 'neutral' : 'client';
      // A hook is the browser's alone, in every role: the server and the Service Worker never
      // see it, and a layout's travels in its route's chunk.
      if (isHookStatement(stmt)) zone = 'client';
      // A reactive the markup reads is still the browser's own declaration: the server renders
      // it inert from what was just read, and the chunk declares it — and hands it to a child
      // as a cell (SDD-60 §4.8).
      if (sliced && zone === 'neutral' && signals.length > reactives && remaining?.length === 0) zone = 'client';
      allStatements.push(stmt);
      // A page's is the server's alone: the browser finds the form filled. Run again when the page
      // comes up, long after its fields did, it would undo what the user has typed in them.
      if (doc.type === 'route-document' && filling.has(stmt)) continue;
      if (zone === 'client') {
        clientStatements.push(stmt);
        continue;
      }
      if (sliced && signals.length > reactives) {
        halves.add(stmt);
        clientStatements.push(stmt);
      }
      neutralStatements.push(stmt);
      neutralKept.push(remaining === undefined ? { stmt } : { stmt, remaining });
    }
  }

  const template: TemplateJs = {
    ast: (at) => {
      const id = fragments.get(spanKey(at));
      return id === undefined ? [] : result.value.ast(id);
    },
    offset: map,
  };
  // The whole `@code`: every name of it is the browser's (FUD0290). The
  // import of `@fudic/i18n` aside: the expansion of translations writes `$message` and
  // `$href` into it, and calls them wherever a `t()` was. Any other `$` name is the author's.
  checkReservedPrefix(
    sliced ? allStatements.filter((s) => !isI18nImport(s)) : clientStatements,
    new Set(allStatements.filter(isI18nImport).flatMap((s) => topImports(s))),
    map,
    own,
  );

  // `form:=` that cannot send, said HERE and not by the client chunk: a route whose only
  // client-side thing is a broken `form:=` has no chunk at all, and the error would vanish.
  // A file that links a `.fudapi` sends to ITS functions, which only the graph knows: that
  // check is `apiDiagnostics`'s (SDD-60 §3.14). One that links none has none to send to.
  if (!('serverLinks' in doc && doc.serverLinks !== undefined)) {
    own.push(...formSendDiagnostics(source, templateRootsOf(doc), new Set()));
  }

  const lifecycle = scanHooks(allStatements, result.value.mapSpan);
  const hookEdits = lifecycle.uses.flatMap((use) => (use.topLevel ? hookRewrite(use, source) : []));

  const binding = emitBinding(clientStatements);
  const emitCalls: EmitCall[] = [];
  if (binding !== undefined) collectEmitCalls(clientStatements, binding, map, emitCalls, 0);
  // The body is read AFTER the calls are known: each statement is copied with the host
  // spliced into every `emit(...)` it holds (§4.4).
  // The callbacks this component received as cells: reading one is CALLING it (§4.6, step 4),
  // and the names are its own props, so no graph is needed to know them.
  const callbacks = new Set(props.flatMap((p) => (p.channel === 'fn' ? [p.name] : [])));
  const cellReads: number[] = [];
  if (callbacks.size > 0) collectCellReads(clientStatements, callbacks, map, cellReads);

  // The DI calls of both zones, in one pass over the bindings `@fudic/di` was imported under.
  // The names are gathered across the whole `@code` because the zones are parts of one
  // module: an `import { inject }` in the cut is the binding a client handler is calling.
  const di: DiCall[] = [];
  const bindings = diBindings(allStatements);
  const rewritten = new Set(bindings.keys());
  if (bindings.size > 0) {
    const imports = importSources(allStatements);
    const scan = { bindings, imports, source, map, out: di };
    collectDiCalls(neutralStatements, { ...scan, zone: 'neutral' });
    collectDiCalls(clientStatements.filter((stmt) => !halves.has(stmt)), { ...scan, zone: 'client' });
    checkDuplicateProviders(di, own);
  }
  const diEdits = di.map(rewriteOf);

  // The neutral zone, now that the splices are known. A statement that REGISTERS is marked
  // rather than dropped: the server runs it where it stands, and the browser gets it from
  // the route's IoC module instead — the owner may be level 1 and have no chunk at all.
  const neutral = neutralKept.flatMap((entry) => {
    const one = neutralStatement(entry.stmt, entry.remaining, source, map, diEdits, rewritten);
    return one === undefined
      ? []
      : [{ ...one, provides: holdsDi(entry.stmt, map, di, 'neutral', 'provide'), ...(halves.has(entry.stmt) ? { half: true as const } : {}) }];
  });

  const propsEdits = clientStatements.flatMap((stmt) => withoutProps(stmt, map));
  for (const stmt of clientStatements) {
    // A `provide` the cut did not take (under another name, inside an `if`) is not part of
    // the chunk: it belongs to the IoC module like every other registration, and `$own` — the container it registers into —
    // does not exist on this side at all.
    if (holdsDi(stmt, map, di, 'client', 'provide')) continue;
    readClientStatement(stmt, source, map, client, emitCalls, cellReads, [...diEdits, ...hookEdits, ...propsEdits]);
  }

  return {
    props,
    signals,
    client,
    neutral,
    fills,
    template,
    // A reassigned binding the markup reads sits in the cut, not in the client's
    // statements, and it is the browser's all the same (SDD-60 §4.8).
    mutable: changeableBindings(sliced ? allStatements : clientStatements),
    clientNames: topLevelBindings(clientStatements),
    clientFunctions: topLevelFunctions(sliced ? allStatements : clientStatements),
    setCalls: setCalls(clientStatements),
    clientImports: importedBindings(allStatements),
    clientImportSources: importedSources(allStatements),
    tasks: topLevelTasks(sliced ? allStatements : clientStatements),
    clientEffects: clientStatements.some((stmt) => effectCalls(stmt).length > 0),
    declared: topLevelBindings(allStatements),
    hooks: lifecycle.uses,
    hookShadows: lifecycle.shadows,
    hookReads: freeReferenceNodes(allStatements.filter(isHookStatement)).map((node) => ({
      name: String(node['name']),
      span: result.value.mapSpan(node.start, node.end),
    })),
    clientRuns: clientStatements.some((stmt) => stmt.type === 'ExpressionStatement'),
    // The template's reads too: a reactive route repaints it in the browser, and a
    // `@foreach (const p of data.users)` there iterates what `fud-data` brought — or nothing.
    // And the neutral zone's, which runs on both ends (finding 82): a `task(…, { initial:
    // data.products })` there found `undefined` in the browser when the view never named `data`.
    dataAccess: withAwaited(
      readDataAccess(
        [
          ...neutralStatements,
          ...clientStatements,
          ...[...fragments.values()].flatMap((id) => result.value.ast(id)),
        ],
        map,
      ),
      awaitedReads(templateRootsOf(doc), source),
    ),
    emitCalls,
    di,
    providers: mergeZones(
      zoneCode(
        neutralStatements,
        source,
        map,
        diEdits,
        (stmt) => holdsDi(stmt, map, di, 'neutral', 'provide'),
        rewritten,
      ),
      zoneCode(
        clientStatements,
        source,
        map,
        diEdits,
        (stmt) => holdsDi(stmt, map, di, 'client', 'provide'),
        rewritten,
      ),
    ),
    icons: iconFacts(allStatements, props, (node) => source.slice(map(node.start), map(node.end))),
    diagnostics: [...result.diagnostics, ...own],
  };
}

/**
 * `extractCode` of one resolved component, memoized ON the component itself.
 *
 * The golden rule is one Oxc invocation per FILE, and by now four readers want the same
 * answers about the same `@code`: the server module, the client chunk, the parent that
 * composes its child's positional array (`childProps`), and the effective level of the page
 * (`level.ts`, which asks about every component of the graph). The graph resolves each file
 * to a single `ResolvedComponent`, so a `WeakMap` keyed by it is what keeps that rule intact
 * without any reader having to know about the others.
 */
const codeCache = new WeakMap<ResolvedComponent, ExtractedCode>();

export function codeOf(comp: ResolvedComponent): ExtractedCode {
  const cached = codeCache.get(comp);
  if (cached !== undefined) return cached;
  const code = extractCode(comp.source, comp.doc);
  codeCache.set(comp, code);
  return code;
}

/**
 * The same, for a document held DIRECTLY rather than through a `ResolvedComponent` — which
 * is how a route and a page reach the emit (SDD-39 §4.1).
 *
 * Memoized on the document for the reason `codeOf` is memoized on the component: the golden
 * rule is one Oxc invocation per FILE, and by now four readers want the same answers about
 * the same route — the render module, the client chunk, and the two predicates the build
 * asks (`isReactiveRoute`, `routeHydration`). The resolver parses each file once, so the
 * document object is as good a key as the component was.
 */
const documentCodeCache = new WeakMap<CodeDocument, ExtractedCode>();

export function codeOfDocument(source: string, doc: CodeDocument): ExtractedCode {
  const cached = documentCodeCache.get(doc);
  if (cached !== undefined) return cached;
  const code = extractCode(source, doc);
  documentCodeCache.set(doc, code);
  return code;
}

/** The name a route's `load()` result travels under, on both sides (SDD-39 §4.8). */
const DATA_BINDING = 'data';

/**
 * What a region reads out of `data`, by walking its AST (SDD-39 §4.8).
 *
 * By offset and never by text, like every other question this file answers: a `data.` inside
 * a string or a comment is prose, and `datalist` is a different word altogether.
 *
 * Three shapes and one of them ends the walk. `data.user` is a root. `data[campo]` is not
 * knowable, and neither is a `data` that reaches anything BUT a static member access —
 * handed to a function, spread, destructured. Both answer `all`.
 */
function readDataAccess(statements: readonly OxcNode[], map: MapOffset): DataAccess {
  const roots = new Set<string>();
  let all = false;
  let at: Span | undefined;

  const seen = (node: OxcNode): void => {
    at ??= { start: map(node.start), end: map(node.end) };
  };

  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }
    if (node === null || typeof node !== 'object') return;
    const current = node as OxcNode;
    const object = field(current, 'object');
    if (is(object, 'Identifier') && name(object) === DATA_BINDING) {
      const property = field(current, 'property');
      seen(object);
      // A static member access names its root; anything else — `data[k]`, `data?.[k]` — does
      // not, and there is no smaller answer than the whole object.
      if (current['computed'] === true || !is(property, 'Identifier')) all = true;
      else roots.add(name(property));
      // Into the property and not into the object: descending back into `data` would read it
      // as a bare reference and widen every access there is to `all`.
      walk(property);
      return;
    }
    if (is(current, 'Identifier') && name(current) === DATA_BINDING) {
      seen(current);
      all = true;
      return;
    }
    for (const value of Object.values(current)) walk(value);
  };

  walk(statements);
  if (at === undefined) return { kind: 'none' };
  return all ? { kind: 'all', at } : { kind: 'roots', roots: [...roots], at };
}

/**
 * What the template reads out of `data`, its `@await`s included (SDD-70 §4.4).
 *
 * In the browser an `@await` picks its block by the settled field, so it reads `data` as surely
 * as an interpolation does: a route whose client half reads nothing else still needs its fields
 * to travel, or its chunk could not tell which block the server painted. The field itself is
 * never in `fud-data` — the block leaves `later` fields out — so what this adds is the read,
 * and with it the `fields` of every part.
 */
function withAwaited(access: DataAccess, awaited: readonly AwaitedRead[]): DataAccess {
  const first = awaited[0];
  if (first === undefined || access.kind === 'all') return access;
  const fields = awaited.map((a) => a.field);
  if (access.kind === 'none') return { kind: 'roots', roots: [...new Set(fields)], at: first.at };
  return { ...access, roots: [...new Set([...access.roots, ...fields])] };
}

/**
 * `effect(...)` at the top level of the `@code`: this file cannot wait for a gesture (SDD-39
 * §4.6). Without regions an effect goes anywhere, and it is never in the cut (SDD-60 §4.8).
 */
function effectCalls(stmt: OxcNode): readonly OxcNode[] {
  // The two shapes an `effect(...)` takes: called for its side effect, or bound to keep its
  // teardown. Anything else lands as `undefined` here and falls out on the first check.
  const calls = is(stmt, 'VariableDeclaration')
    ? fieldArray(stmt, 'declarations').map((decl) => field(decl, 'init'))
    : [field(stmt, 'expression')];
  return calls.filter((call): call is OxcNode => {
    if (!is(call, 'CallExpression')) return false;
    const callee = field(call, 'callee');
    return is(callee, 'Identifier') && name(callee) === 'effect';
  });
}

/**
 * A user identifier prefixed with `$` inside `@code { @client }` → `FUD0290` (SDD-15 §4.7).
 *
 * The body of `@client` is copied VERBATIM into the factory closure, where it shares one
 * lexical scope with everything the emit introduces — `$dom`, `$shadow`, `$props`, `$n1`,
 * `$m`, `$s`, `$a`, `$host`. The reservation is what keeps those two vocabularies apart, and
 * it binds the emit too: every name the emit puts in that closure starts with `$`, with no
 * exceptions to remember (BUG-12 §2.5).
 *
 * Prohibited as a PREFIX, not anywhere: `foo$` and `obs$` are the author's, because the emit
 * only ever writes the `$` first. And it is a fact about BINDINGS, which is why it is decided
 * on the AST: `obj.$bar` reaches into somebody else's object and introduces nothing here,
 * a `"$dom"` inside a string is text, and a lexer over the source could tell neither.
 *
 * The emit does not throw: the diagnostic is reported and the region is still copied. What
 * the author gets is the error with its span, in the batch compiler and in the language
 * server alike, instead of a `SyntaxError` from a bundler about a name they never saw.
 */
function checkReservedPrefix(
  statements: readonly OxcNode[],
  ours: ReadonlySet<string>,
  map: MapOffset,
  out: Diagnostic[],
): void {
  for (const id of reservedIdentifiers(statements)) {
    if (ours.has(name(id))) continue;
    out.push(FUD0290({ span: { start: map(id.start), end: map(id.end) }, name: name(id) }));
  }
}

/** The names an import brings to the file. */
function topImports(statement: OxcNode): readonly string[] {
  return fieldArray(statement, 'specifiers').map((one) => name(field(one, 'local') as OxcNode));
}

/** Whether a statement is the `import … from '@fudic/i18n'` the expansion of translations writes. */
function isI18nImport(statement: OxcNode): boolean {
  return statement.type === 'ImportDeclaration' && (statement['source'] as OxcNode)['value'] === '@fudic/i18n';
}

/** The package `emit` comes from. Anything else of that name is the author's own. */
const DOM_PACKAGE = '@fudic/dom';

/** The framework's own scope: nothing imported from it is a component's reactive state. */
const FRAMEWORK_SCOPE = '@fudic/';

/**
 * The local names `@client` imports from modules that are not the framework's own.
 *
 * A default import and a namespace import count: `import store from './s.js'` and
 * `import * as store from './s.js'` both bind a name the template can read, and neither can
 * be proved non-reactive here. What does not count is a type — `import type { … }` and the
 * per-specifier `import { type X }` — because those are erased before the chunk runs, and
 * subscribing an erased binding is a `ReferenceError` on the first hookup.
 */
function importedBindings(statements: readonly OxcNode[]): readonly string[] {
  const out: string[] = [];
  for (const stmt of valueImports(statements)) {
    for (const spec of fieldArray(stmt, 'specifiers')) {
      if (spec['importKind'] === 'type') continue;
      out.push(name(field(spec, 'local')!));
    }
  }
  return out;
}

/** One imported value: its local name, the module as written and the name that module exports. */
export interface ImportedBinding {
  readonly local: string;
  readonly from: string;
  readonly imported: string;
}

/** The sources of `importedBindings`, in the same order. */
function importedSources(statements: readonly OxcNode[]): readonly ImportedBinding[] {
  const out: ImportedBinding[] = [];
  for (const stmt of valueImports(statements)) {
    const from = field(stmt, 'source')!['value'] as string;
    for (const spec of fieldArray(stmt, 'specifiers')) {
      if (spec['importKind'] === 'type') continue;
      const imported = field(spec, 'imported');
      const kind = spec.type === 'ImportDefaultSpecifier' ? 'default' : spec.type === 'ImportNamespaceSpecifier' ? '*' : undefined;
      out.push({ local: name(field(spec, 'local')!), from, imported: kind ?? moduleName(imported!) });
    }
  }
  return out;
}

/** An import or export name: an identifier, or a string literal (`import { "a-b" as c }`). */
function moduleName(node: OxcNode): string {
  return is(node, 'Literal') ? String(node['value']) : name(node);
}

/** The imports of values from the author's own modules: neither type-only nor the framework's. */
function valueImports(statements: readonly OxcNode[]): readonly OxcNode[] {
  return statements.filter((stmt) => {
    if (!is(stmt, 'ImportDeclaration') || stmt['importKind'] === 'type') return false;
    const from = field(stmt, 'source')!['value'];
    return !(typeof from === 'string' && from.startsWith(FRAMEWORK_SCOPE));
  });
}

/**
 * The local name `emit` was imported under, or `undefined` when it was not imported.
 *
 * `import { emit as fire }` is legal JS, and then the name to rewrite is `fire`. Reading it
 * off the `ImportDeclaration` is what makes the rewrite a fact about bindings rather than a
 * search for a word — a component that never imports `emit` has none, whatever it spells.
 */
function emitBinding(statements: readonly OxcNode[]): string | undefined {
  for (const stmt of statements) {
    if (!is(stmt, 'ImportDeclaration') || field(stmt, 'source')!['value'] !== DOM_PACKAGE) continue;
    for (const spec of fieldArray(stmt, 'specifiers')) {
      // A default or namespace specifier imports no NAME: `emit` cannot be reached that way.
      const imported = field(spec, 'imported');
      if (imported !== undefined && name(imported) === 'emit') return name(field(spec, 'local')!);
    }
  }
  return undefined;
}

/**
 * The names `statements` emit, once each and in source order: the literal first argument of each
 * `emit(…)`. `null` when one is not a literal, since it could be any name. It is what the editor
 * registers for a component's tag, so a `@name` on that tag is typed like a `bus:` (finding 10).
 */
export function emittedNamesIn(statements: readonly OxcNode[]): readonly string[] | null {
  const binding = emitBinding(statements);
  if (binding === undefined) return [];
  const calls: EmitCall[] = [];
  collectEmitCalls(statements, binding, (offset) => offset, calls, 0);
  const names: string[] = [];
  for (const call of calls) {
    if (call.name === undefined) return null;
    if (!names.includes(call.name)) names.push(call.name);
  }
  return names;
}

/** The ESTree node types a JSDoc is written before: every statement and every declaration. */
const STATEMENT = /(?:Statement|Declaration)$/u;

/**
 * Every call of `binding`, however deep — a handler nested three functions down emits just
 * as much as a statement at the top of the region. The walk is generic on purpose: what it
 * must never do is match text, and a node it does not know about cannot hide a call.
 */
function collectEmitCalls(
  node: unknown,
  binding: string,
  map: MapOffset,
  out: EmitCall[],
  statement: number,
): void {
  if (Array.isArray(node)) {
    for (const child of node) collectEmitCalls(child, binding, map, out, statement);
    return;
  }
  if (node === null || typeof node !== 'object') return;
  const current = node as OxcNode;
  // The innermost statement around the call is the one its JSDoc is written before.
  const around = STATEMENT.test(current.type) ? map(current.start) : statement;
  const callee = is(current, 'CallExpression') ? field(current, 'callee') : undefined;
  if (is(callee, 'Identifier') && name(callee!) === binding) {
    const [first, second] = fieldArray(current, 'arguments');
    // A string literal is the whole of v1's resolution. Anything else — an identifier, a
    // template literal, a member expression — leaves the name absent, which is the
    // permissive posture and not a hole to fill by default.
    const literal = is(first, 'Literal') ? first['value'] : undefined;
    out.push({
      calleeEnd: map(callee!.end),
      // With no arguments there is nothing to insert BEFORE, so `$host` goes where the
      // call closes: a `CallExpression` always ends at its `)`.
      hostAt: first === undefined ? map(current.end - 1) : map(first.start),
      hasArgs: first !== undefined,
      statement: around,
      ...(second === undefined ? {} : { detail: span(map(second.start), map(second.end)) }),
      ...(typeof literal === 'string' ? { name: literal } : {}),
    });
  }
  for (const value of Object.values(current)) collectEmitCalls(value, binding, map, out, around);
}

/**
 * Reserved words: they are spelled like identifiers and name nothing, so a `names` entry for
 * one would tell a debugger that `return` is a binding.
 */
const RESERVED = new Set([
  'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default',
  'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function',
  'if', 'import', 'in', 'instanceof', 'let', 'new', 'null', 'of', 'return', 'super', 'switch',
  'this', 'throw', 'true', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield',
]);

const IDENTIFIER = /[A-Za-z_$][A-Za-z0-9_$]*/gu;

/**
 * Every anchor inside one statement: the start of each LINE, and each IDENTIFIER with the
 * name the author gave it.
 *
 * Two different debugger questions need these. A breakpoint is a LINE, so a statement with a
 * single mapping has exactly one line you can stop on — a `function inc() {` whose body never
 * gets its own anchor cannot be stepped into. And `n()` typed in the console is a NAME: the
 * minifier renamed `n` to `p`, and a map of positions alone has no way to say they are the
 * same binding, so the console resolves `n` against the generated scope and calls whatever
 * the minifier happened to put there.
 *
 * Everything is measured on the ORIGINAL source, which is the only text whose offsets are the
 * author's. The emitted copy has been spliced (`inject(Cart)` → `injectFrom($ioc, Cart)`, a
 * tracked read → a call), so each anchor's position in the copy is its source position plus
 * every splice that landed before it — `splices` carries exactly that, in source coordinates
 * and relative to the statement.
 */
function anchorsOf(
  source: string,
  start: number,
  end: number,
  splices: readonly Splice[],
): readonly Anchor[] {
  const ordered = [...splices].sort((a, b) => a.at - b.at);
  const slice = source.slice(start, end);
  // `at` in the emitted text for a position `rel` in the source slice. Monotonic, and read in
  // increasing order, so the splice cursor only ever moves forward.
  let cursor = 0;
  let delta = 0;
  const emittedAt = (rel: number): number => {
    while (cursor < ordered.length && ordered[cursor]!.at <= rel) {
      delta += ordered[cursor]!.length;
      cursor += 1;
    }
    return rel + delta;
  };

  // Collected in source order — line starts and identifiers interleaved — so that `emittedAt`
  // sees strictly increasing positions.
  const marks: Array<{ rel: number; name?: string }> = [];
  for (let i = 0; i < slice.length; i += 1) {
    if (slice[i] === '\n') marks.push({ rel: i + 1 });
  }
  IDENTIFIER.lastIndex = 0;
  for (let m = IDENTIFIER.exec(slice); m !== null; m = IDENTIFIER.exec(slice)) {
    if (!RESERVED.has(m[0])) marks.push({ rel: m.index, name: m[0] });
  }
  marks.sort((a, b) => a.rel - b.rel);

  return marks.map(({ rel, name }) => {
    const at = emittedAt(rel);
    return name === undefined ? { at, src: start + rel } : { at, src: start + rel, name };
  });
}

const spanKey = (at: Span): string => `${at.start},${at.end}`;

/** Route one top-level statement of `@client` to the module scope or to the closure. */
function readClientStatement(
  stmt: OxcNode,
  source: string,
  map: MapOffset,
  client: ClientCode,
  calls: readonly EmitCall[],
  cellReads: readonly number[],
  di: readonly Edit[],
): void {
  const start = map(stmt.start);
  const end = map(stmt.end);
  const edits = [...hostEdits(calls), ...cellEdits(cellReads), ...di];
  const { text, splices } = applyEdits(source.slice(start, end), start, edits);
  if (is(stmt, 'ImportDeclaration')) client.imports.push(text);
  else client.body.push({ text, at: start, anchors: anchorsOf(source, start, end, splices), splices });
}

/** Takes `{ … } = props<T>()` out of a line that declares more: the emit writes the props itself. */
function withoutProps(stmt: OxcNode, map: MapOffset): readonly Edit[] {
  if (stmt.type !== 'VariableDeclaration') return [];
  const all = stmt['declarations'] as readonly OxcNode[];
  return all.flatMap((decl, i) => {
    if (!calls(decl['init'] as OxcNode | null, 'props')) return [];
    // With the comma that follows it, or the one before when it is the last.
    const next = all[i + 1];
    const from = map(next === undefined && i > 0 ? all[i - 1]!.end : decl.start);
    return [{ at: from, remove: map(next?.start ?? decl.end) - from, text: '' }];
  });
}

/**
 * The statements of a region-less `@code` the server evaluates (SDD-60 §4.8): seeded by the
 * fragments the markup paints with — never a deferred one, and never a bare function name,
 * which crosses as a cell — plus every top-level `provide` and the `props<T>()` the emit writes
 * on both sides.
 */
function cutOf(
  statements: readonly OxcNode[],
  /** What the statements that fill a form read: they run to paint, and no markup names them. */
  filling: readonly OxcNode[],
  fragments: ReadonlyMap<string, number>,
  doc: CodeDocument,
  ast: (id: number) => OxcNode | readonly OxcNode[],
): ReadonlySet<OxcNode> {
  const functions = topLevelFunctions(statements);
  const deferred = deferredSpans(templateRootsOf(doc));
  const seeds: (OxcNode | readonly OxcNode[])[] = [...filling];
  for (const [key, id] of fragments) {
    if (deferred.has(key)) continue;
    const root = ast(id);
    const bare = Array.isArray(root) ? undefined : unwrapParens(root as OxcNode);
    if (bare?.type === 'Identifier' && functions.has(String(bare['name']))) continue;
    seeds.push(root);
  }
  return serverCut({
    statements,
    seeds,
    always: (stmt) => {
      const call = stmt.type === 'ExpressionStatement' ? (stmt['expression'] as OxcNode) : undefined;
      if (calls(call, 'provide')) return true;
      if (stmt.type !== 'VariableDeclaration') return false;
      return (stmt['declarations'] as readonly OxcNode[]).some((d) => calls(d['init'] as OxcNode | null, 'props'));
    },
    effects: (stmt) => effectCalls(stmt).length > 0,
    reads: reactiveArguments,
  });
}

/**
 * The arguments of a declaration whose every declarator is a `signal(…)` or a `computed(…)`:
 * the server writes it inert from them, and the browser's `signal` is never its business.
 */
function reactiveArguments(stmt: OxcNode): readonly OxcNode[] | undefined {
  if (stmt.type !== 'VariableDeclaration') return undefined;
  const inits = (stmt['declarations'] as readonly OxcNode[]).map((d) => d['init'] as OxcNode | null);
  if (!inits.every((init) => calls(init, 'signal') || calls(init, 'computed'))) return undefined;
  return inits.flatMap((init) => init!['arguments'] as readonly OxcNode[]);
}

/** Whether `node` is a call to the bare name `fn`: `provide(…)`, `props<T>()`. */
function calls(node: OxcNode | null | undefined, fn: string): boolean {
  const callee = node?.type === 'CallExpression' ? (node['callee'] as OxcNode) : undefined;
  return callee?.type === 'Identifier' && callee['name'] === fn;
}

/** The package `inject` and `provide` come from. Anything else of that name is the author's. */
const DI_PACKAGE = '@fudic/di';

/**
 * The local names `inject` and `provide` were imported under, mapped back to which one they
 * are. `import { inject as ask }` is legal JS and then the name to rewrite is `ask`.
 */
function diBindings(statements: readonly OxcNode[]): ReadonlyMap<string, DiCall['kind']> {
  const out = new Map<string, DiCall['kind']>();
  for (const stmt of statements) {
    if (!is(stmt, 'ImportDeclaration') || field(stmt, 'source')!['value'] !== DI_PACKAGE) continue;
    for (const spec of fieldArray(stmt, 'specifiers')) {
      const imported = field(spec, 'imported');
      if (imported === undefined) continue; // a default or namespace specifier imports no NAME
      const what = name(imported);
      if (what === 'inject' || what === 'provide') out.set(name(field(spec, 'local')!), what);
    }
  }
  return out;
}

/**
 * Every call of one of those bindings, however deep — a `provide` inside an `@if` header is
 * as much a registration as one at the top of the region. The walk is generic for the same
 * reason `collectEmitCalls`'s is: what it must never do is match text, and a node it does not
 * know about cannot hide a call.
 */
function collectDiCalls(node: unknown, scan: DiScan, binds?: string): void {
  if (Array.isArray(node)) {
    for (const child of node) collectDiCalls(child, scan, binds);
    return;
  }
  if (node === null || typeof node !== 'object') return;
  const current = node as OxcNode;
  const { source, map } = scan;
  const callee = is(current, 'CallExpression') ? field(current, 'callee') : undefined;
  const kind = is(callee, 'Identifier') ? scan.bindings.get(name(callee)) : undefined;
  if (kind !== undefined) {
    const first = fieldArray(current, 'arguments')[0];
    const at = map(callee!.start);
    const providerSpan =
      first === undefined ? span(at, at) : span(map(first.start), map(first.end));
    // The LEADING identifier, because that is the binding an import declares: `services.Cart`
    // is imported as `services`, and what a build can ask about is the module it came from.
    const root = first === undefined ? undefined : rootIdentifier(first);
    const from = root === undefined ? undefined : scan.imports.get(root);
    scan.out.push({
      kind,
      zone: scan.zone,
      // Verbatim, because the provider is an EXPRESSION the route's IoC module has to write
      // back out: `Cart`, `LOCALE`, `services.Cart`. Reading it as a name would lose the
      // second and the third.
      provider: first === undefined ? '' : source.slice(providerSpan.start, providerSpan.end),
      providerSpan,
      ...(from === undefined ? {} : { from }),
      ...(binds === undefined ? {} : { binds }),
      at,
      open: source.indexOf('(', map(callee!.end)),
    });
  }
  // A declarator hands its name DOWN, and only into its initialiser: `const db = inject(Db)`
  // binds `db`, and the arguments of that same call bind nothing. One level and no further,
  // because a call buried inside a lambda runs when the lambda does, not when the region loads.
  const declared = is(current, 'VariableDeclarator') ? declaredName(current) : undefined;
  for (const [key, value] of Object.entries(current)) {
    collectDiCalls(value, scan, key === 'init' ? declared : undefined);
  }
}

/** Everything one zone's walk needs, so the recursion carries a context and not a parameter list. */
interface DiScan {
  readonly bindings: ReadonlyMap<string, DiCall['kind']>;
  readonly imports: ReadonlyMap<string, string>;
  readonly zone: CodeZone;
  readonly source: string;
  readonly map: MapOffset;
  readonly out: DiCall[];
}

/** The name a declarator declares, when it declares a plain one: a pattern destructures. */
function declaredName(declarator: OxcNode): string | undefined {
  const id = field(declarator, 'id');
  return is(id, 'Identifier') ? name(id) : undefined;
}

/**
 * The name at the head of a provider expression: `Cart` in `Cart`, and in `services.Cart`.
 * Anything else — a call, a literal, a template — has no binding to follow, and `undefined`
 * is what says so.
 */
function rootIdentifier(node: OxcNode): string | undefined {
  if (is(node, 'Identifier')) return name(node);
  // A member expression always has an object — that is what makes it one — so the recursion
  // has no missing case to guard against.
  if (is(node, 'MemberExpression')) return rootIdentifier(field(node, 'object')!);
  return undefined;
}

/**
 * The contradiction a single `@code` can hold on its own (SDD-38 §6.25).
 *
 * It is asked HERE and not of the graph, because it is answered by one file: it is about what
 * this `@code` says against itself, and no ancestor can make it true or false. It does not stop
 * the emit — the module is written degraded and the browser gets the
 * runtime error it would have got anyway, which is the whole point of reporting it first.
 *
 * `FUD0684` — the same provider registered twice. The second registration silently replaces
 * the first, so one of the two factories is dead code and the author cannot tell which.
 */
export function checkDuplicateProviders(di: readonly DiCall[], out: Diagnostic[]): void {
  const provided = new Set<string>();
  for (const call of di) {
    if (call.kind !== 'provide' || call.provider === '') continue;
    if (provided.has(call.provider)) out.push(FUD0684({ span: call.providerSpan, provider: call.provider }));
    provided.add(call.provider);
  }
}

/**
 * Every name an `import` of this `@code` binds, mapped to the module it came from.
 *
 * Named, default and namespace specifiers alike: what the caller asks is «where does this
 * name come from», and all three answer it.
 */
function importSources(statements: readonly OxcNode[]): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const stmt of statements) {
    if (!is(stmt, 'ImportDeclaration')) continue;
    // The source of an import is a string literal by grammar: there is no other shape to
    // tell apart, the way `diBindings` reads the very same field.
    const specifier = String(field(stmt, 'source')!['value']);
    for (const spec of fieldArray(stmt, 'specifiers')) {
      out.set(name(field(spec, 'local')!), specifier);
    }
  }
  return out;
}

/**
 * The container each form resolves against, and the name it is written under (SDD-38 §4.6).
 *
 * `$ioc` is the container this component resolves FROM — the one its ancestor handed it, or,
 * when it declares providers of its own, the one it owns. `$own` is that owned container,
 * and only a component that declares a provider has one. Both are inside the `$` reserve of
 * SDD-15 §4.7, so the author cannot collide with either.
 */
const DI_TARGET: Readonly<Record<DiCall['kind'], string>> = {
  inject: 'injectFrom($ioc, ',
  provide: 'provideIn($own, ',
};

/** The prefix splice one DI call turns into: `inject(` → `injectFrom($ioc, `. */
function rewriteOf(call: DiCall): Edit {
  return { at: call.at, remove: call.open + 1 - call.at, text: DI_TARGET[call.kind] };
}

/** Whether a statement of `zone` contains a DI call — by offset, never by text. */
function holdsDi(
  stmt: OxcNode,
  map: MapOffset,
  di: readonly DiCall[],
  zone: CodeZone,
  kind?: DiCall['kind'],
): boolean {
  const start = map(stmt.start);
  const end = map(stmt.end);
  return di.some(
    (c) =>
      c.zone === zone && (kind === undefined || c.kind === kind) && c.at >= start && c.at < end,
  );
}

/** Two zones' worth of the same thing, in source order, with the imports deduplicated. */
function mergeZones(first: ZoneCode, second: ZoneCode): ZoneCode {
  return {
    imports: [...new Set([...first.imports, ...second.imports])],
    body: [...first.body, ...second.body].sort((a, b) => a.at - b.at),
  };
}

/**
 * The helpers a branch has to import from `@fudic/di` for the calls it emits.
 *
 * The author imported `inject` and `provide`; what the rewrite wrote is `injectFrom` and
 * `provideIn`, so the import that covers the emitted text is this one and not theirs — which
 * still travels with its zone, unused and shaken out.
 */
export function diHelpers(
  di: readonly DiCall[],
  keep: (call: DiCall) => boolean,
): readonly string[] {
  const out: string[] = [];
  for (const call of di) {
    if (!keep(call)) continue;
    const helper = call.kind === 'inject' ? 'injectFrom' : 'provideIn';
    if (!out.includes(helper)) out.push(helper);
  }
  return out.sort();
}

/** The local names an `import` declaration binds. Empty for a bare `import 'side-effect.js'`. */
function importBindings(declaration: OxcNode): readonly string[] {
  return fieldArray(declaration, 'specifiers').map((spec) => name(field(spec, 'local')!));
}

/**
 * One zone's top-level statements as text, with the DI calls already rewritten.
 *
 * `keep` decides which non-import statements survive: only the ones that hold a DI call, since
 * this text is the IoC module's and must not start emitting anything else.
 *
 * An import survives when one of the kept statements references it — or when it binds nothing
 * at all, because a bare `import '../services/cart.js'` is imported precisely for the one
 * effect a service module has: enrolling itself in the root registry.
 */
function zoneCode(
  statements: readonly OxcNode[],
  source: string,
  map: MapOffset,
  di: readonly Edit[],
  keep: (stmt: OxcNode) => boolean,
  rewritten: ReadonlySet<string> = new Set(),
): ZoneCode {
  const imports: OxcNode[] = [];
  const own: OxcNode[] = [];
  for (const stmt of statements) {
    if (is(stmt, 'ImportDeclaration')) imports.push(stmt);
    else own.push(stmt);
  }
  const chosen = new Set(own.filter(keep));
  if (chosen.size === 0) return { imports: [], body: [] };
  // What the kept statements name and the zone declares comes with them, in source order
  // (hallazgo 87): `const NOTHING = token(…); provide(NOTHING, …)` registered a token the IoC
  // module never declared, and the browser stopped at `NOTHING is not defined`.
  for (let grew = true; grew; ) {
    grew = false;
    const named = new Set(freeReferences([...chosen]));
    for (const stmt of own) {
      if (!chosen.has(stmt) && topLevelBindings([stmt]).some((name) => named.has(name))) {
        chosen.add(stmt);
        grew = true;
      }
    }
  }
  const kept = own.filter((stmt) => chosen.has(stmt));
  // The names the rewrite consumed do not count as references: `inject(Cart)` became
  // `injectFrom($ioc, Cart)`, so the author's `import { inject }` covers nothing the emitted
  // text says, and the emit writes the import it does need itself.
  const referenced = new Set(freeReferences(kept).filter((name) => !rewritten.has(name)));
  const text = (stmt: OxcNode): ClientStatement => {
    const start = map(stmt.start);
    const end = map(stmt.end);
    const applied = applyEdits(source.slice(start, end), start, di);
    return {
      text: applied.text,
      at: start,
      anchors: anchorsOf(source, start, end, applied.splices),
      splices: applied.splices,
    };
  };
  return {
    imports: imports
      .filter((imp) => {
        const bound = importBindings(imp);
        return bound.length === 0 || bound.some((n) => referenced.has(n));
      })
      .map((imp) => text(imp).text),
    body: kept.map(text),
  };
}

/**
 * Every call to a prop that arrived as a CELL, by the offset where its read goes.
 *
 * The walk is generic for the same reason `collectEmitCalls`'s is: what it must never do is
 * match text, and a node it does not know about cannot hide a call. Only a call — `onSave(x)`
 * — is rewritten. A bare `onSave` handed on somewhere else is the cell itself, which is what
 * a component forwarding the callback to its own child has to pass.
 */
function collectCellReads(node: unknown, names: ReadonlySet<string>, map: MapOffset, out: number[]): void {
  if (Array.isArray(node)) {
    for (const child of node) collectCellReads(child, names, map, out);
    return;
  }
  if (node === null || typeof node !== 'object') return;
  const current = node as OxcNode;
  if (is(current, 'CallExpression')) {
    const callee = field(current, 'callee');
    if (is(callee, 'Identifier') && names.has(name(callee))) out.push(map(callee.end));
  }
  for (const value of Object.values(current)) collectCellReads(value, names, map, out);
}

/**
 * Splice the host into every `emit(...)` of one statement: `emit('x', d)` becomes
 * `emit.call($host, 'x', d)`, so the host arrives as `this` (§4.4).
 *
 * The developer never sees it. Putting it in the signature would leak a compiler concern
 * into user code, which is why the type `@fudic/dom` exports lies by omission on purpose.
 * Nor is the host a delicate choice: `emit` forces `composed: true`, and a composed event
 * is RETARGETED to the host the moment it leaves the shadow — dispatching from any inner
 * node would look the same to the subscriber. The host is simply the node the controller
 * already holds, and the one that does not depend on where the call is written.
 *
 * The edits are applied by OFFSET and back to front, never by regular expression: an
 * `emit` inside a string or a comment is not a call, and a call nested in another one's
 * arguments must not move the offsets of the call around it.
 */
interface Edit {
  /** Where it lands, in SOURCE coordinates. */
  readonly at: number;
  /** How many characters it replaces. `0` for an insertion, which most of them are. */
  readonly remove: number;
  readonly text: string;
}

/**
 * `afterHydrate(fn)` → `$hk.add("afterHydrate", fn)`: the callee replaced, the kind inserted as
 * the first argument. The instance's hook list, `$hk`, is the emit's.
 */
function hookRewrite(use: HookUse, source: string): Edit[] {
  const open = source.indexOf('(', use.callee.end);
  const empty = source.slice(open + 1, use.span.end - 1).trim() === '';
  return [
    { at: use.callee.start, remove: use.callee.end - use.callee.start, text: '$hk.add' },
    { at: open + 1, remove: 0, text: empty ? `"${use.kind}"` : `"${use.kind}", ` },
  ];
}

/** `emit('x', d)` → `emit.call($host, 'x', d)`, as two insertions per call. */
function hostEdits(calls: readonly EmitCall[]): Edit[] {
  return calls.flatMap((call) => [
    { at: call.calleeEnd, remove: 0, text: '.call' },
    { at: call.hostAt, remove: 0, text: call.hasArgs ? '$host, ' : '$host' },
  ]);
}

/**
 * The read of a callback that arrived as a cell (BUG-24 §4.6): `onSave(x)` is written
 * `onSave()(x)`, because what the prop holds is the cell and the function is inside it.
 */
function cellEdits(cellReads: readonly number[]): Edit[] {
  return cellReads.map((at) => ({ at, remove: 0, text: '()' }));
}

/**
 * Apply every edit that falls inside one statement's text, back to front.
 *
 * Back to front and never as a `replace` over the source: an `emit` inside a string or a
 * comment is not a call, and an edit nested in another one's arguments must not move the
 * offsets of the edit around it.
 *
 * The `splices` come back so a LATER pass — the one that knows the graph, and therefore
 * which names occupy a cell (BUG-24 §4.4) — can land on a character rather than on where
 * the author's source used to have one. A splice's length is what the edit GAINED, so a
 * rewrite that replaces more than it writes carries a negative one and moves what follows
 * backwards, which is exactly what it did.
 */
function applyEdits(
  text: string,
  offset: number,
  edits: readonly Edit[],
): { text: string; splices: Splice[] } {
  const inside = edits
    .filter((e) => e.at >= offset && e.at + e.remove <= offset + text.length)
    .map((e) => ({ at: e.at - offset, remove: e.remove, text: e.text }))
    .sort((a, b) => b.at - a.at);
  const out = inside.reduce(
    (acc, e) => acc.slice(0, e.at) + e.text + acc.slice(e.at + e.remove),
    text,
  );
  return { text: out, splices: inside.map((e) => ({ at: e.at, length: e.text.length - e.remove })) };
}

/**
 * Read every declarator of a statement, and answer which of them the emit does NOT write in a
 * shape of its own.
 *
 * `readDeclarator` recognises exactly two forms — the `props<T>()` destructuring and a
 * `signal(...)`/`computed(...)` — and both of those come out of the emit written differently
 * from how they went in: the props pattern carries its defaults, the reactive is inert on the
 * server and cell-spliced on the client. Copying the source beside them would declare the same
 * name twice, so what this returns is the REST — and it is a per-declarator answer rather than
 * a per-statement one, so that a `const a = 1, n = signal(0)` keeps `a` instead of losing it to
 * a rule that could only say yes or no about the whole line.
 *
 * `undefined` for a statement that declares no variables at all: there is nothing to narrow.
 */
function readDeclarators(
  stmt: OxcNode,
  source: string,
  map: MapOffset,
  props: Prop[],
  signals: Reactive[],
  named: ReadonlyMap<string, OxcNode>,
): readonly OxcNode[] | undefined {
  if (!is(stmt, 'VariableDeclaration')) return undefined;
  const remaining: OxcNode[] = [];
  for (const decl of fieldArray(stmt, 'declarations')) {
    if (!readDeclarator(decl, source, map, props, signals, named)) remaining.push(decl);
  }
  return remaining;
}

/** Statement types that declare a TYPE and nothing else: read by the emit, run by nobody. */
const TYPE_ONLY_STATEMENTS: ReadonlySet<string> = new Set([
  'TSTypeAliasDeclaration',
  'TSInterfaceDeclaration',
  'TSModuleDeclaration',
  'TSDeclareFunction',
  'TSImportEqualsDeclaration',
]);

/**
 * One neutral statement as the modules need it, or `undefined` when nothing of it travels —
 * because the emit already writes everything it declared, or because it declares only a type.
 */
function neutralStatement(
  stmt: OxcNode,
  remaining: readonly OxcNode[] | undefined,
  source: string,
  map: MapOffset,
  di: readonly Edit[],
  consumed: ReadonlySet<string>,
): Omit<NeutralStatement, 'provides'> | undefined {
  // Every slice goes through the DI splices, and there is no other way in: `inject(Cart)`
  // becomes `injectFrom($ioc, Cart)` by OFFSET, so a text that skipped this would carry the
  // author's call into a module where the ambient container does not exist.
  const slice = (node: OxcNode): string => {
    const start = map(node.start);
    return applyEdits(source.slice(start, map(node.end)), start, di).text;
  };
  // The statement's own offset in the `.fud`, for the emit's source map. It is the START of
  // the statement even when the text was REBUILT from surviving declarators below: the whole
  // line is what the author sees, and a rebuilt half has no offset of its own to point at.
  const at = map(stmt.start);
  // The neutral zone's only edits are the DI rewrites, and `slice` applies them without
  // handing back the splices — so they are recomputed here against the same list.
  const spliced = applyEdits(source.slice(at, map(stmt.end)), at, di).splices;
  const anchors = anchorsOf(source, at, map(stmt.end), spliced);
  if (remaining !== undefined) {
    if (remaining.length === 0) return undefined; // props / reactives: the emit writes them
    // `remaining` is only defined for a `VariableDeclaration`, and one always has a `kind`.
    const kind = String(stmt['kind']);
    // Rebuilt from the declarators that survived, so a mixed line keeps exactly its own half
    // instead of being lost to a rule that could only say yes or no about the whole thing.
    // REBUILT text is one line by construction, so it anchors at the statement and no further:
    // the line structure of the original is exactly what a rebuild does not preserve.
    return { text: `${kind} ${remaining.map(slice).join(', ')};`, at, anchors: [], hoisted: false };
  }
  if (TYPE_ONLY_STATEMENTS.has(stmt.type)) return undefined;
  if (!is(stmt, 'ImportDeclaration')) return { text: slice(stmt), at, anchors, hoisted: false };
  const value = valueImport(stmt, source, map, consumed);
  // Same as above: `valueImport` returns the verbatim text only when nothing was a type, and
  // a rebuilt import is a single line. Anchoring the statement is right in both cases.
  return value === null
    ? undefined
    : { text: value, at, anchors: [], hoisted: true, from: String((stmt['source'] as OxcNode)['value']) };
}

/**
 * An import with its type specifiers removed: `null` when everything it names is a type, the
 * verbatim text when nothing is, and a rebuilt one when it mixes the two.
 *
 * The mixed form (`import { type Post, userForm } from './user.form.js'`) is what forces a
 * rebuild rather than a slice: the type specifier sits in the middle of the list, and cutting
 * it out textually means also cutting the comma that belongs to its neighbour.
 */
function valueImport(
  stmt: OxcNode,
  source: string,
  map: MapOffset,
  consumed: ReadonlySet<string> = new Set(),
): string | null {
  if (stmt['importKind'] === 'type') return null;
  const specifiers = fieldArray(stmt, 'specifiers');
  // A type specifier names nothing that runs, and a CONSUMED one names nothing that is left:
  // `inject(Cart)` was rewritten to `injectFrom($ioc, Cart)`, so the author's `inject` covers
  // no call the emitted text makes, and the emit writes the import it does need itself. Both
  // are dropped the same way, and an import left with neither survives as nothing.
  const kept = specifiers.filter(
    (s) => s['importKind'] !== 'type' && !consumed.has(name(field(s, 'local')!)),
  );
  // A side-effect import (`import './reset.css'`) names nothing and still has to travel: it is
  // the one shape `specifiers` is empty for, and dropping it would drop the effect.
  if (kept.length === specifiers.length) return source.slice(map(stmt.start), map(stmt.end));
  if (kept.length === 0) return null;

  // Every specifier has a `local` and every import has a `source`: the grammar says so, and a
  // guard for either would be a branch no input can reach.
  const heads: string[] = [];
  const members: string[] = [];
  // A NAMESPACE specifier is not among these: `import * as ns, { a } from '…'` is not
  // grammatical, so an import that has named specifiers to narrow has no `* as` in it. What is
  // left is the default specifier and the named ones.
  for (const specifier of kept) {
    const local = name(field(specifier, 'local')!);
    if (is(specifier, 'ImportDefaultSpecifier')) {
      heads.push(local);
      continue;
    }
    // The imported name is an identifier, or a STRING — `import { "a-b" as ab }`, the
    // arbitrary module namespace name of ES2022. Both have to survive the rebuild.
    const imported = field(specifier, 'imported')!;
    const from = is(imported, 'Identifier') ? name(imported) : JSON.stringify(imported['value']);
    members.push(from === local ? local : `${from} as ${local}`);
  }
  if (members.length > 0) heads.push(`{ ${members.join(', ')} }`);
  const from = field(stmt, 'source')!;
  return `import ${heads.join(', ')} from ${source.slice(map(from.start), map(from.end))};`;
}

/**
 * Index one statement's named type under its name, when it declares members this file can read.
 *
 * `type Props = { … }` and `interface Props { … }`, exported or not. A type that is imported, or
 * built out of another one (`Omit<…>`, a union, a generic), is deliberately NOT here: resolving
 * those is typechecking, and this pass reads an AST.
 */
function collectNamedType(statement: OxcNode, out: Map<string, OxcNode>): void {
  const stmt = is(statement, 'ExportNamedDeclaration')
    ? field(statement, 'declaration')
    : statement;
  if (stmt === undefined) return;
  const id = field(stmt, 'id');
  if (!is(id, 'Identifier')) return;

  if (is(stmt, 'TSTypeAliasDeclaration')) {
    const body = field(stmt, 'typeAnnotation');
    if (is(body, 'TSTypeLiteral')) out.set(name(id), body);
    return;
  }
  // An interface's members live one level deeper, in its `body`, but they are the same
  // `TSPropertySignature` list a type literal holds — so the reader below is the same one.
  if (is(stmt, 'TSInterfaceDeclaration')) {
    const body = field(stmt, 'body');
    if (is(body, 'TSInterfaceBody')) out.set(name(id), body);
  }
}

/**
 * Route a single `const … = call(...)` declarator to props (ObjectPattern) or reactives, and
 * answer whether it was one of the two — that is, whether the EMIT writes it in a shape of its
 * own and the author's line must not be copied beside it.
 */
function readDeclarator(
  decl: OxcNode,
  source: string,
  map: MapOffset,
  props: Prop[],
  signals: Reactive[],
  named: ReadonlyMap<string, OxcNode>,
): boolean {
  const init = field(decl, 'init');
  const id = field(decl, 'id');
  if (!init || !id || !is(init, 'CallExpression')) return false;
  const callee = field(init, 'callee');
  const called = is(callee, 'Identifier') ? name(callee!) : '';

  if (called === 'props' && is(id, 'ObjectPattern')) {
    const declared = declaredMembers(init, named, source, map);
    for (const property of fieldArray(id, 'properties'))
      readProp(property, source, map, props, declared);
    readRest(id, map, props, declared);
    // RECOGNISED, and that is what the answer means — not «it produced something». A
    // `const {} = props<Props>()` declares no prop and is still the emit's to write: copying
    // it into a module would call a `props` that exists nowhere.
    return true;
  }
  if ((called === 'signal' || called === 'computed') && is(id, 'Identifier')) {
    const arg = fieldArray(init, 'arguments')[0];
    // A `computed` with no argument would be a program that cannot run; `undefined` keeps
    // the emit total and lets the author's own tooling say so.
    signals.push({
      name: name(id),
      init: arg ? source.slice(map(arg.start), map(arg.end)) : 'undefined',
      kind: called,
      span: span(map(decl.start), map(decl.end)),
      at: map(init.start),
      ...(arg ? { arg: span(map(arg.start), map(arg.end)) } : {}),
      ...(called === 'signal' && isNowCall(arg) ? { now: source.slice(map(callee!.start), map(callee!.end)) } : {}),
      ...(called === 'signal' && readDataAccess(fieldArray(init, 'arguments'), map).kind !== 'none' ? { seeded: true as const } : {}),
    });
    return true;
  }
  return false;
}

/** `now()`, with no argument: the one initial value SDD-61 §3.12 gives a slot of its own. */
function isNowCall(arg: OxcNode | undefined): boolean {
  if (!is(arg, 'CallExpression') || fieldArray(arg, 'arguments').length > 0) return false;
  const callee = field(arg, 'callee');
  return is(callee, 'Identifier') && name(callee) === 'now';
}


/**
 * What `props<T>()`'s type argument declares about each of its keys: the `?`, and the channel.
 *
 * `T` is read when it is a type literal, and when it is a NAME this file declares as one —
 * `type Props = { … }` or `interface Props { … }` in the same `@code`. That second case is not
 * a concession: it is what most components are actually written as, and the members are right
 * there in the AST.
 *
 * Empty for everything else — no type argument, a type from another file, one built out of
 * others, an index signature, a key that is not a plain identifier. «Not provable», «not
 * required» and «crosses by value» are the same answer here on purpose: it is what keeps the
 * build from reporting a missing prop it cannot demonstrate is missing, and from moving a
 * crossing it cannot demonstrate the child asked for.
 */
/**
 * The node whose members `T` names, or `undefined` when this file cannot say.
 *
 * One hop and no more: a name resolves to the declaration collected above, and a name that
 * resolves to another name does not chase it. A chain of aliases is a typechecker's job.
 */
function resolveTypeMembers(
  argument: OxcNode | undefined,
  named: ReadonlyMap<string, OxcNode>,
): OxcNode | undefined {
  if (is(argument, 'TSTypeLiteral')) return argument;
  if (!is(argument, 'TSTypeReference')) return undefined;
  const typeName = field(argument, 'typeName');
  // A qualified name (`Ns.Props`) is not something this file declared, and a generic
  // instantiation (`Props<T>`) is not the type its members were written for.
  if (!is(typeName, 'Identifier') || field(argument, 'typeArguments') != null) return undefined;
  return named.get(name(typeName));
}

/** The member list of a type literal or of an interface body — the same signatures, one level apart. */
function members(node: OxcNode): readonly OxcNode[] {
  return fieldArray(node, is(node, 'TSTypeLiteral') ? 'members' : 'body');
}

/** What `T` says about ONE key: whether it is required, and whether it asks for a channel. */
interface DeclaredMember {
  readonly required: boolean;
  readonly channel?: 'signal' | 'fn';
  /** The annotation's own source, when the key carries one. See `Prop.type`. */
  readonly type?: string;
  /** Its JSDoc. See `Prop.doc`. */
  readonly doc?: Span;
}

/**
 * The JSDoc of a member of `T`: what only whitespace separates from its start, or else the last
 * thing written in it, before the `;` or the `,` that ends it. Read from the source, because Oxc
 * leaves the comments out of its tree.
 */
function memberDocOf(member: OxcNode, source: string, map: MapOffset): Span | undefined {
  const start = map(member.start);
  const written = source.slice(start, map(member.end)).replace(/[\s;,]+$/u, '').length;
  return docEndingAt(source, source.slice(0, start).trimEnd().length) ?? docEndingAt(source, start + written, start);
}

/** The JSDoc that ends exactly at `end` and opens after `from`, when it says something. */
function docEndingAt(source: string, end: number, from = 0): Span | undefined {
  if (!source.startsWith('*/', end - 2)) return undefined;
  const open = source.lastIndexOf('/*', end - 3);
  if (open < from || !/^\/\*\*[\s*]*[^\s*]/u.test(source.slice(open, end - 2))) return undefined;
  return span(open, end);
}

/** The type `Signal<T>` is written as. By NAME, because this pass reads an AST, not types. */
const SIGNAL_TYPE = 'Signal';

/**
 * The channel a member's TYPE asks for (props-spec decision 153), or `undefined` for a plain
 * value.
 *
 * Two shapes and no more. `Signal<T>` — by the name, which is the same commitment
 * `reactiveNames` makes about `signal(…)`: what a component declares is read off what it
 * wrote, not off a resolved type, because resolving one is a typechecker's job and this pass
 * has an AST. And a function SIGNATURE, `(x: T) => void`, which is the only way to declare a
 * callback in a type literal — a `Function` or a named alias resolves to nothing here, and
 * nothing is what it marks.
 */
/**
 * The source of a member's type annotation — `string`, `Signal<number>`, `(n: number) => void`
 * — or `undefined` for a key that declares none.
 *
 * Verbatim, and never a resolved type: this pass reads an AST. Two readers want it and both
 * want the TEXT. `FUD0703` compares what two layouts of one chain wrote under the same name,
 * and the editor's repair writes a value OF the type, which it can only do by reading it.
 */
function typeSourceOf(member: OxcNode, source: string, map: MapOffset): string | undefined {
  const annotation = field(member, 'typeAnnotation');
  if (!is(annotation, 'TSTypeAnnotation')) return undefined;
  // A `TSTypeAnnotation` with no type inside it is not a node Oxc builds: the `:` is what
  // makes the annotation, and what follows it is what makes the `:` parse.
  const type = field(annotation, 'typeAnnotation')!;
  return source.slice(map(type.start), map(type.end));
}

function channelOf(member: OxcNode): 'signal' | 'fn' | undefined {
  // `{ value }` — a member with no type at all — parses, and its annotation comes back as
  // `null`. The `is` check is what makes this total: a key that declares nothing declares no
  // channel either, and the emit does not throw over a `T` the author is halfway through.
  const annotation = field(member, 'typeAnnotation');
  if (!is(annotation, 'TSTypeAnnotation')) return undefined;
  const type = field(annotation, 'typeAnnotation');
  if (is(type, 'TSFunctionType')) return 'fn';
  if (!is(type, 'TSTypeReference')) return undefined;
  const typeName = field(type, 'typeName');
  return is(typeName, 'Identifier') && name(typeName) === SIGNAL_TYPE ? 'signal' : undefined;
}

function declaredMembers(
  call: OxcNode,
  named: ReadonlyMap<string, OxcNode>,
  source: string,
  map: MapOffset,
): ReadonlyMap<string, DeclaredMember> {
  const args = field(call, 'typeArguments');
  const argument = args ? fieldArray(args, 'params')[0] : undefined;
  const literal = resolveTypeMembers(argument, named);
  const out = new Map<string, DeclaredMember>();
  if (literal === undefined) return out;
  for (const member of members(literal)) {
    const key = field(member, 'key');
    if (!is(member, 'TSPropertySignature') || !is(key, 'Identifier')) continue;
    const channel = channelOf(member);
    const type = typeSourceOf(member, source, map);
    const doc = memberDocOf(member, source, map);
    out.set(name(key), {
      required: member['optional'] !== true,
      ...(doc === undefined ? {} : { doc }),
      ...(type === undefined ? {} : { type }),
      ...(channel === undefined ? {} : { channel }),
    });
  }
  return out;
}

/**
 * `const { label, ...resto } = props<T>()`: one `Prop` per key of `T` the pattern did not name,
 * in `T`'s order, each marked with the rest binding that gathers it. Appended AFTER the named
 * ones, which is where the payload puts them too. A rest whose `T` this file cannot read
 * gathers nothing it can prove, so it adds nothing.
 */
function readRest(
  pattern: OxcNode,
  map: MapOffset,
  out: Prop[],
  declared: ReadonlyMap<string, DeclaredMember>,
): void {
  const rest = fieldArray(pattern, 'properties').find((p) => is(p, 'RestElement'));
  const argument = rest === undefined ? undefined : field(rest, 'argument');
  if (rest === undefined || !is(argument, 'Identifier')) return;
  const named = new Set(out.map((p) => p.name));
  const at = span(map(rest.start), map(rest.end));
  for (const [key, member] of declared) {
    if (named.has(key)) continue;
    out.push({
      name: key,
      optional: !member.required,
      at,
      rest: name(argument),
      ...(member.type === undefined ? {} : { type: member.type }),
      ...(member.channel === undefined ? {} : { channel: member.channel }),
      ...(member.doc === undefined ? {} : { doc: member.doc }),
    });
  }
}

/** Flatten one `{ a, b = expr }` property, taking the default's source verbatim. */
function readProp(
  property: OxcNode,
  source: string,
  map: MapOffset,
  out: Prop[],
  declared: ReadonlyMap<string, DeclaredMember>,
): void {
  const key = field(property, 'key');
  if (!is(property, 'Property') || !is(key, 'Identifier')) return;
  const propName = name(key);
  const member = declared.get(propName);
  const optional = member === undefined || !member.required;
  const channel = member?.channel === undefined ? {} : { channel: member.channel };
  const type = member?.type === undefined ? {} : { type: member.type };
  const doc = member?.doc === undefined ? {} : { doc: member.doc };
  const value = field(property, 'value');
  const at = span(map(property.start), map(property.end));
  if (value && is(value, 'AssignmentPattern')) {
    const right = field(value, 'right')!;
    const def = source.slice(map(right.start), map(right.end));
    out.push({ name: propName, def, optional, at, ...type, ...channel, ...doc });
  } else {
    out.push({ name: propName, optional, at, ...type, ...channel, ...doc });
  }
}
