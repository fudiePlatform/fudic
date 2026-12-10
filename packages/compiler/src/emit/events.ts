/**
 * Event and bus bindings: from the value the author wrote to the expression that gets
 * subscribed (SDD-15 §4.5, rewritten by grammar decisions 96–98).
 *
 * **The rule is one.** What sits to the right of the `=` is an INVOCATION, evaluated at
 * DISPATCH, with `$event` as the native event and whatever data the author writes beside
 * it. The handler is declared FLAT — `function del(ev, id) {…}` — exactly as in Angular and
 * Vue. The *factory* form the previous version of the spec derived from decision 26 — a
 * `CallExpression` invoked at SUBSCRIBE time, whose return was the listener, and which made
 * the author write `const del = (id) => (e) => {…}` — is retired: it saved one frame per
 * dispatch and charged for it in every line the developer writes.
 *
 * The distinction is made on the ROOT node Oxc returns for the value, never on its text:
 *
 * | Root node                     | Emitted                                   | Frames |
 * |-------------------------------|-------------------------------------------|--------|
 * | `Identifier`                  | `$dom.event(n,'click',toggle)`            | 1      |
 * | `CallExpression`              | `$dom.event(n,'click',($event) => del(…))`| 2      |
 * | `Arrow` / `Function`          | `$dom.event(n,'click', e => …)`           | 2      |
 * | anything else                 | **`FUD0291`**                             | —      |
 *
 * The arrow's parameter is literally called `$event`, so substituting it is copying the
 * argument list VERBATIM: the emit never reorders it, and `@del(item.id, $event)` arrives
 * as `(id, ev)`. `$event` falls inside the `$` reserve (§4.7), so no user identifier can
 * collide with it.
 *
 * A `bus:` handler is the same shapes with one difference: it is called with the HOST as
 * its context (§4.4), so the handler reaches the signals of ITS instance. That is why a
 * call is not copied whole there but reassembled as `f.call($host, …)` — wrapping it in an
 * arrow instead would bind nothing, since an arrow ignores the `this` of `.call`.
 */

import type { OxcNode } from '../oxc/index.js';
import { handlerShape, unwrapParens } from '../binding/index.js';
import { span, type Diagnostic, type Span } from '../types/index.js';
import type { FragmentAst } from './scope.js';
import type { TemplateJs } from './oxc-code.js';
import { EMPTY_CONTROLS, type ControlPlan } from './controls.js';
import type { DelegationJs, DelegationPlan, DelegationRead } from '../semantic/delegation.js';
import { CodeWriter } from './writer.js';
import { codeNames, type CodeBlockNode } from '../code/index.js';
import type { ValueReader } from '../binding/control.js';

/**
 * What the hookup needs beyond the markup, shared by every walk of ONE file.
 *
 * It travels as a single object because the three facts belong together: the AST of the
 * template is what the shapes are read off, the diagnostics are where a value that is none
 * of them lands, and `$host` is what a `bus:` makes the factory materialize. A block's walk
 * gets the very same object, so a subscription three levels inside a `@foreach` marks the
 * component's header just as one at the root does.
 */
export interface HookupContext {
  readonly template: TemplateJs;
  /** The emit never throws (§5): an unsuitable handler is reported and its binding skipped. */
  readonly diagnostics: Diagnostic[];
  /** Marked when a binding reads `$host`, so the factory declares it (§4.4). */
  hostUsed: boolean;
  /**
   * Marked when the walk writes HTML through the `fudic` Trusted Types policy — an `@raw(…)`, or a
   * form's summary — so the output records what that policy needs from the page's CSP (SDD-84 §4.6).
   */
  paintsHtml: boolean;
  /**
   * The props this component received as CELLS of a function (BUG-24 §4.6).
   *
   * A handler named by one of them is the cell, not the function: what has to be subscribed
   * is what the cell holds, so `@click=@onSave` becomes `onSave()` and `@click=@onSave(x)`
   * becomes `onSave()(x)`. Reading it at DISPATCH and not here is the point — the owner may
   * still have been cold when this listener was registered.
   */
  readonly callbacks: ReadonlySet<string>;
  /**
   * The `control` bindings of this file (SDD-34), resolved once for both branches.
   *
   * It rides here for the reason this object exists at all: it is a fact about the whole file
   * that every walk of it needs, and a block is a separate walk. A `control` inside an `@if`
   * has to emit its binding into that block's own `s()`, with that block's nodes, and this is
   * what carries the plan down to it without a rule of its own.
   */
  readonly controls: ControlPlan;
  /** The `@fudic/forms/dom` functions the walk actually called, for the import line. */
  readonly binds: Set<string>;
  /**
   * The names of this component's own props — what tells a `control` whose node ARRIVES from
   * the parent (decision 112) from one the component already holds.
   *
   * The two cannot be bound the same way. A node named by a neutral import is there when the
   * factory hooks up; a node that crossed as a prop is not, and never is: the payload the
   * parent composes reaches the child through `u`, and `u` is of value — it reassigns and
   * re-applies, it does not hook up again (BUG-12 §4.2).
   */
  readonly props: ReadonlySet<string>;
  /**
   * The bind calls of the top-level walk whose node can still arrive, and the prop names they
   * depend on. `$cb` is written from the first and `u`'s guard from the second.
   *
   * They ride on the file's context and not on the walk's bodies because the FACTORY is what
   * has to hold them: `u` lives there, and so do the node variables of the top level. A
   * `control` inside an `@if` writes into its block's `s()` as before — that block is made
   * again when the condition turns, and with it its binding.
   */
  readonly rebind: CodeWriter;
  readonly rebound: Set<string>;
  /**
   * The delegation of this file (SDD-37), paired once for both consumers.
   *
   * It rides here for the same reason `controls` does, and more sharply: delegation is the one
   * feature whose two halves are written by two DIFFERENT walks — the `WeakMap.set` inside the
   * block of a row, the listener in the closure of an ancestor above it — so a plan computed
   * per walk could not pair them at all.
   */
  readonly delegation: DelegationPlan;
}

export function hookupContext(
  template: TemplateJs,
  diagnostics: Diagnostic[],
  callbacks: ReadonlySet<string> = new Set(),
  controls: ControlPlan = EMPTY_CONTROLS,
  props: ReadonlySet<string> = new Set(),
  delegation: DelegationPlan = EMPTY_DELEGATION,
): HookupContext {
  return {
    template,
    diagnostics,
    hostUsed: false,
    paintsHtml: false,
    callbacks,
    controls,
    binds: new Set(),
    props,
    rebind: new CodeWriter(),
    rebound: new Set(),
    delegation,
  };
}

/** What a file with no marker and no `$name` delegates: nothing. */
const EMPTY_DELEGATION: DelegationPlan = {
  diagnostics: [],
  marks: new Map(),
  reads: new Map(),
  tables: [],
  values: new Map(),
};

/**
 * The batch, reached the way the EMIT reaches it: by span.
 *
 * The pairing of SDD-37 is one function with two callers, and this is the half that differs —
 * the semantic pass looks a fragment up by node, the emit by the span it registered it under.
 */
export function templateDelegationJs(template: TemplateJs, scope: ReadonlySet<string>): DelegationJs {
  return {
    headerAst: (loop) => rootOf(template.ast(loop.header.inner)),
    valueAst: (expr) => rootOf(template.ast(expr.expr)),
    spanOf: (node) => span(template.offset(node.start), template.offset(node.end)),
    scope,
  };
}

/** What the `@code` of a document imports or declares, the scope a delegated row may clash with. */
export function codeScope(source: string, code: CodeBlockNode | undefined): ReadonlySet<string> {
  return code === undefined ? new Set() : codeNames(source, code);
}

/** A CALL whose callee arrived as a cell, with the read spliced in: `onSave(x)` → `onSave()(x)`. */
function withCellRead(text: string, at: Span, call: OxcNode, ctx: HookupContext): string {
  const callee = call['callee'] as OxcNode;
  if (callee.type !== 'Identifier' || !ctx.callbacks.has(String(callee['name']))) return text;
  const end = ctx.template.offset(callee.end) - at.start;
  return text.slice(0, end) + '()' + text.slice(end);
}

/**
 * The root node of a value, past any parentheses the author wrote. The classification
 * itself is `handlerShape`'s (`binding/handler.ts`), so the editor decides it with the
 * very same function — a rule only one of the two knows reopens BUG-23 §2.4.
 */
function rootOf(ast: FragmentAst): OxcNode | undefined {
  return unwrapParens(Array.isArray(ast) ? undefined : (ast as OxcNode));
}

/**
 * The events fudic dispatches with THE datum in `detail`: what a form's call returned and
 * what it failed with (decision 173). A reference or a lambda bound to one of them receives
 * the datum; a call keeps `$event` as the way out. So does a `@name` on the tag of a child that
 * emits `name` (finding 10), which only the graph knows.
 */
const DATUM_EVENTS: ReadonlySet<string> = new Set(['fudic:result', 'fudic:error']);

/** Whether `event` is one of the `DATUM_EVENTS`. */
export function isDatumEvent(event: string): boolean {
  return DATUM_EVENTS.has(event);
}

/**
 * The listener a plain `@event` binding subscribes, or `undefined` for `FUD0291`.
 *
 * A call whose arguments mention `$value` (decision 178) reads it first, in line, off the element
 * that carries the binding — `$event.currentTarget`, with the reader `control=` binds with:
 * `($event) => { const $value = $event.currentTarget.checked; return f($value); }`. Nothing is
 * added to the runtime.
 *
 * `datum` says the event carries THE datum in `detail` (`isDatumEvent`, or a name the child emits):
 * a reference or a lambda then receives `$event.detail`.
 */
export function eventHandler(
  source: string,
  at: Span,
  ctx: HookupContext,
  datum: boolean,
  value?: ValueReader,
): string | undefined {
  const root = rootOf(ctx.template.ast(at));
  const text = source.slice(at.start, at.end);
  switch (handlerShape(root)) {
    // Invoked at DISPATCH, inside an arrow whose parameter is spelled `$event`: the argument
    // list is copied character for character, so what the author wrote is what runs.
    case 'call': {
      const call = withCellRead(text, at, root!, ctx);
      if (value === undefined) return `($event) => ${call}`;
      return `($event) => { const $value = ${value.read('$event.currentTarget')}; return ${call}; }`;
    }
    // A bare reference to a callback prop has to be read at dispatch too, and the arrow is
    // what defers it: the cell may still be empty when this listener is registered.
    case 'reference':
      if (ctx.callbacks.has(text)) return `($event) => ${text}()(${datum ? '$event.detail' : '$event'})`;
      return datum ? `($event) => ${text}($event.detail)` : text;
    case 'lambda':
      return datum ? `($event) => (${text})($event.detail)` : text;
    case 'unsuitable':
      return undefined;
  }
}

/**
 * The listener of a DELEGATED `@event` binding (SDD-37 §4.1): the author's call, wrapped in
 * one pass over `composedPath()`.
 *
 * ```js
 * ($event) => { let $z0; for (const $y of $event.composedPath()) { $z0 ??= $t0.get($y); }
 *               if ($z0 === undefined) return; return fn($event, $z0()); }
 * ```
 *
 * One pass and not one per name: the path is the same list for all of them, and walking it
 * twice would double the only cost delegation has. The guard is what makes `day` a `Day` and
 * never a `Day | undefined` (§3.3) — a click born outside every row calls nothing.
 *
 * `composedPath()` and not `closest()`, because a selector needs an attribute in the DOM and
 * §3.4 does not write one. It crosses shadow roots too, which is what makes a
 * `<app-card delegate:day>` work from inside the child's own shadow.
 *
 * The call text is the author's, spliced: each mention of a row — `day`, the `p` of `p.id` — is
 * replaced by its getter call, in reverse source order so an earlier splice cannot move a later
 * offset.
 */
export function delegatedHandler(
  source: string,
  at: Span,
  ctx: HookupContext,
  reads: readonly DelegationRead[],
  value?: ValueReader,
): string | undefined {
  const root = rootOf(ctx.template.ast(at));
  // A read is only ever collected from the argument list of a call, so a value of any other
  // shape reaches here with no reads at all and never reaches here.
  if (handlerShape(root) !== 'call') return undefined;

  // One getter per TABLE and not per mention: `@borrar(p.id, p.name)` reads one row twice, and
  // looking it up twice would walk the path for nothing.
  const tables = [...new Set(reads.map((read) => read.table))];
  const getters = tables.map((_, i) => `$z${i}`);
  const getterOf = (table: string): string => getters[tables.indexOf(table)]!;
  // The row's reads first, on the text as written: their offsets are the source's. The cell read
  // of a prop callee goes in afterwards — it inserts `()` after the callee, which comes before
  // every argument, so doing it first shifted each read by two (finding 7: `onPick($z0()on)`).
  let call = source.slice(at.start, at.end);
  const spliced = [...reads].sort((a, b) => b.at.start - a.at.start);
  for (const read of spliced) {
    const start = read.at.start - at.start;
    // `{ p }` keeps its key: the value is what changes, and a bare `{ $z0() }` is not an object.
    const value = `${read.shorthand ? `${read.name}: ` : ''}${getterOf(read.table)}()`;
    call = call.slice(0, start) + value + call.slice(read.at.end - at.start);
  }
  call = withCellRead(call, at, root!, ctx);

  const guard = getters.map((g) => `${g} === undefined`).join(' || ');
  if (value === undefined) {
    const lookups = tables.map((table, i) => `${getters[i]!} ??= ${table}.get($y);`).join(' ');
    return (
      `($event) => { let ${getters.join(', ')}; ` +
      `for (const $y of $event.composedPath()) { ${lookups} } ` +
      `if (${guard}) return; return ${call}; }`
    );
  }
  // `$value` reads the MARKED element the path went through (decision 178, SDD-80 §8.1.9), not
  // the `target`, which could be a child of it: the first one found, the innermost.
  const lookups = tables
    .map((table, i) => `if (${getters[i]!} === undefined && ${table}.has($y)) { ${getters[i]!} = ${table}.get($y); $x ??= $y; }`)
    .join(' ');
  return (
    `($event) => { let ${getters.join(', ')}, $x; ` +
    `for (const $y of $event.composedPath()) { ${lookups} } ` +
    `if (${guard}) return; const $value = ${value.read('$x')}; return ${call}; }`
  );
}

/**
 * The listener a `bus:` binding subscribes: the same handler, called with the host as its
 * context. `undefined` for `FUD0291`.
 *
 * A call is taken apart rather than copied because the context has to reach the AUTHOR's
 * function: `f($event, x)` becomes `f.call($host, $event, x)`, with the argument list
 * sliced out of the source verbatim so its order and its `$event` survive untouched.
 */
export function busHandler(source: string, at: Span, ctx: HookupContext): string | undefined {
  const root = rootOf(ctx.template.ast(at));
  const text = source.slice(at.start, at.end);
  switch (handlerShape(root)) {
    case 'call': {
      const call = root as OxcNode;
      const callee = call['callee'] as OxcNode;
      const args = call['arguments'] as readonly OxcNode[];
      const last = args[args.length - 1];
      const written =
        last === undefined
          ? ''
          : `, ${source.slice(ctx.template.offset(args[0]!.start), ctx.template.offset(last.end))}`;
      return `($event) => ${source.slice(at.start, ctx.template.offset(callee.end))}.call($host${written})`;
    }
    // A bare reference takes no parens; a lambda does, or `.call` would parse as part of it.
    // Both receive what was passed to `emit` (decision 173); a call keeps `$event`.
    case 'reference':
      return `($event) => ${text}.call($host, $event.detail)`;
    case 'lambda':
      return `($event) => (${text}).call($host, $event.detail)`;
    case 'unsuitable':
      return undefined;
  }
}
