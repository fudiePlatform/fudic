/**
 * WHO HYDRATES — the effective level of a component, as one predicate over the graph
 * (SDD-15 §3.1, §3.2).
 *
 * The rule used to be «it declares a signal», and it was short by both ends. By the top,
 * because `computed(...)` is as reactive as `signal(...)` and lives in the same list
 * (`ExtractedCode.signals`, SDD-31 §4.7). By the bottom, because a component with a
 * `@click` and no signal at all still has to hydrate — the button does not respond
 * otherwise — and so does one with nothing of its own that receives a reactive prop from
 * its parent.
 *
 * **The error has a direction, and it is deliberate.** This is an OVERAPPROXIMATION: a
 * `@code { @client }` holding nothing but `const x = 5` marks the component hydratable and
 * produces a `data-fud-id` nobody reads. That is accepted. Hydrating too much costs a slot
 * in the payload and a chunk downloaded during an interaction that was going to happen
 * anyway; hydrating too little is a component that does not respond, and there is NO
 * possible diagnostic for it — the compiler cannot know that a `setInterval` inside
 * `@client` moves something. The burden of proof is on NOT hydrating.
 *
 * **What the rule does not attempt.** It does not look at whether the signal is ever read,
 * at whether the handler does anything, or at any type. All of that is flow analysis, and
 * the place for flow analysis is the language server (SDD-24), not the emit.
 */

import { allComponents, componentOf, type ComponentGraph, type DocumentGraph, type ResolvedComponent } from './resolve.js';
import type { ElementNode, HtmlContent } from '../html/index.js';
import { bridgeOf, classifyAttribute, isFormAssociated, sendsForm, shadowOptionsOf, type ShadowOptions } from '../binding/index.js';
import { blocksOf, collectTemplateJs } from './constructs.js';
import { storeImports } from './stores.js';
import { codeOf, codeOfDocument, type ExtractedCode } from './oxc-code.js';
import { readsMoving, spreadReadsMoving, valueReadsMember } from './attrs.js';
import { apiForms } from './api-links.js';

/**
 * Every `ElementNode` a COMPONENT TEMPLATE can render, however deep and through whatever
 * construct. A branch of an `@if` and a body of a `@foreach` hold hosts just like the top
 * level does, and a level rule that only looked at the top level would leave every
 * conditional component un-hydrated.
 *
 * A `@section` is not walked because a component cannot declare one: sections belong to a
 * route, and SDD-10 reports one written here before the emit ever sees it.
 */
export function walkElements(
  nodes: readonly HtmlContent[],
  /** `ancestors`: the elements around `el` in the walk, nearest first. */
  visit: (el: ElementNode, ancestors: readonly ElementNode[]) => void,
  ancestors: readonly ElementNode[] = [],
): void {
  for (const node of nodes) {
    switch (node.type) {
      case 'element': {
        const el = node as ElementNode;
        visit(el, ancestors);
        walkElements(el.children, visit, [el, ...ancestors]);
        break;
      }
      case 'if':
      case 'switch':
      case 'foreach':
      case 'for':
      case 'while':
      case 'await':
        for (const branch of blocksOf(node)) {
          walkElements(branch.body, visit, ancestors);
        }
        break;
      default:
        // Text, comments, interpolations, `@code`, the `Render*` markers, `@section` and
        // the degraded nodes: none of them is or holds an element of this template.
        break;
    }
  }
}

/**
 * The template of a component — the shadow tree it declares, never a light-DOM child. A
 * degraded document has none (FUD0157), and an empty list is the honest reading of that.
 */
export const templateOf = (comp: ResolvedComponent): readonly HtmlContent[] =>
  comp.doc.template?.children ?? [];

/**
 * The two things every rule about a route's client half needs: its `@code`, and ALL the
 * markup it owns (SDD-39 §4.4).
 *
 * One pair and not two lookups, because they are always wanted together and because the
 * absence is the same absence: an entry that is a component or a layout has no client half of
 * this kind, and `undefined` says so once instead of leaving a caller to pair an empty list
 * with a missing extraction.
 *
 * The markup is ONE list — the body and every `@section` — because every rule that reads it
 * asks the same question of both: a `@click` in a section is hookup exactly as one in the body
 * is, and a signal crossing to a component in a section is the same crossing. Where each run
 * ENDS UP in the document is the layout's business, and `compose.ts` is where that is read.
 */
export interface EntryHalf {
  readonly code: ExtractedCode;
  readonly roots: readonly HtmlContent[];
}

export function entryHalf(graph: ComponentGraph): EntryHalf | undefined {
  const entry = graph.entry;
  if (entry.type === 'route-document') {
    return {
      code: codeOfDocument(graph.entrySource, entry),
      roots: [...entry.markup, ...entry.sections.flatMap((s) => s.children)],
    };
  }
  return undefined;
}

/**
 * Whether any binding of a run of markup is hookup — the same three the component rule reads
 * (§4.5), asked of markup that belongs to nobody's template.
 */
export function hasHookupIn(source: string, roots: readonly HtmlContent[]): boolean {
  let found = false;
  walkElements(roots, (el) => {
    for (const attr of el.attributes) {
      const b = classifyAttribute(attr, source).value;
      if (b.type === 'event' || b.type === 'bus' || b.type === 'control') found = true;
    }
  });
  return found;
}

/**
 * Whether a run of markup hands one of `functions` to a child by its bare name
 * (`.onSave=@guarda`): it crosses as a cell, and only the browser fills it (SDD-60 §4.8). Its
 * owner runs there whatever else it declares, as a `@client` function made it run before.
 */
export function passesFunctionIn(source: string, roots: readonly HtmlContent[], functions: ReadonlySet<string>): boolean {
  let found = false;
  walkElements(roots, (el) => {
    for (const attr of el.attributes) {
      const b = classifyAttribute(attr, source).value;
      const only = b.type === 'property' && b.value.length === 1 ? b.value[0] : undefined;
      if (only?.type === 'razor-expression' && functions.has(source.slice(only.expr.start, only.expr.end))) found = true;
    }
  });
  return found;
}

/**
 * Whether a run of markup sets a property of a native element:
 * `<input type="checkbox" .indeterminate=@partial>`. A property exists only in the browser — no
 * HTML says it — so the only way it is ever assigned is that its owner hydrates, and on load: it
 * cannot wait for a gesture (finding 60). A `.prop` on a tag with a hyphen is a component's prop,
 * which the server hands over and the child paints: every such tag is a `.fud` (`FUD0191`).
 */
export function setsElementPropertyIn(source: string, roots: readonly HtmlContent[]): boolean {
  let found = false;
  walkElements(roots, (el) => {
    if (el.name.includes('-')) return;
    for (const attr of el.attributes) {
      if (classifyAttribute(attr, source).value.type === 'property') found = true;
    }
  });
  return found;
}

/** Whether a run of markup carries a `control` binding — what comes up at install (§4.6). */
export function hasControlIn(source: string, roots: readonly HtmlContent[]): boolean {
  let found = false;
  walkElements(roots, (el) => {
    for (const attr of el.attributes) {
      if (classifyAttribute(attr, source).value.type === 'control') found = true;
    }
  });
  return found;
}

/**
 * Whether any binding of this template is hookup: an `@evento`, a `bus:` — or a `control`.
 *
 * A `control` counts for exactly the same reason the other two do (SDD-34 §4.8): the binding,
 * the painting of the error and the focus are BEHAVIOUR, and a component that carries one is
 * level 3 along with everything that composes its form. There is no level-1 form; pretending
 * otherwise works right up to the first error.
 */
function hasHookup(comp: ResolvedComponent): boolean {
  // From the host down, so the host's own events and the `<template>`'s — the shadow root's —
  // count exactly like one on any element inside.
  return hasHookupIn(comp.source, comp.doc.host === undefined ? templateOf(comp) : [comp.doc.host]);
}

/**
 * The INTRINSIC half of the rule: what a component says about itself, decided on the AST
 * and never on text.
 *
 * A reactive declaration (`signal` **or** `computed` — the same list on purpose, because
 * the question that list answers, «can this move?», has one answer for both), a hookup
 * binding in its template, an `inject`, or a top-level statement of `@code` that runs at load.
 *
 * **A `provide` is not in that list, and its absence is the whole of SDD-38 §4.9.** A
 * component may declare providers and stay N1: it hydrates never, downloads no chunk and
 * runs not a line in the browser, and its provider still reaches the page — through the
 * route's IoC module, which is not its chunk. Only `inject` promotes: the whole `@code` runs
 * in a browser (SDD-60 §4.8).
 */
export function isIntrinsicallyHydratable(comp: ResolvedComponent): boolean {
  const code = codeOf(comp);
  return (
    code.signals.length > 0 ||
    code.clientRuns ||
    code.di.some((d) => d.kind === 'inject') ||
    hasHookup(comp) ||
    (comp.doc.template !== undefined && sendsForm(comp.doc.template)) ||
    passesFunctionIn(comp.source, comp.doc.host === undefined ? templateOf(comp) : [comp.doc.host], code.clientFunctions) ||
    setsElementPropertyIn(comp.source, templateOf(comp)) ||
    viewReadsIn(comp.source, templateOf(comp), storeImports(comp))
  );
}

/**
 * Whether an expression of the view reads one of `names` (finding 68). An imported name is a
 * store in practice, which another component may write: a view that shows it has to be able to
 * follow it, so it hydrates. A helper read the same way hydrates too, the cheap side of the doubt.
 */
export function viewReadsIn(source: string, roots: readonly HtmlContent[], names: readonly string[]): boolean {
  if (names.length === 0) return false;
  // Read means called, `count()`, or read through, `cart.items`: a source is read no other way,
  // and a constant shown as it is, `@TITLE`, moves nothing.
  const pattern = new RegExp(
    `(?<![\\w$.])(?:${names.map((n) => n.replace(/\$/gu, '\\$')).join('|')})\\s*(?:\\(|\\??\\.)`,
    'u',
  );
  let reads = false;
  collectTemplateJs(roots, (_kind, at) => {
    reads ||= pattern.test(source.slice(at.start, at.end));
  });
  return reads;
}

/**
 * The names of the `@code` the view reads whose sources the emit cannot see (finding 84): a
 * service from `inject`, an alias of a signal it holds (`const items = cart.items`), a `computed`
 * over one. They are watched as an import is — `$subIf` on the name, and an expression that reads
 * a member of one is followed through whatever it reads — so a view that shows a service's state
 * repaints with it. Signals, props, tasks and functions have their own channel, or need none.
 */
export function viewLocals(code: ExtractedCode, source: string, roots: readonly HtmlContent[]): readonly string[] {
  const own = new Set([
    ...code.signals.flatMap((s) => (s.kind === 'signal' ? [s.name] : [])),
    ...code.props.flatMap((p) => (p.rest === undefined ? [p.name] : [p.name, p.rest])),
    ...code.tasks,
    ...code.clientFunctions,
    ...code.clientImports,
    // A `let` the code reassigns, a `ref` among them: what it holds is not known when `$s` runs.
    ...code.mutable,
  ]);
  const signals = new Set(code.signals.flatMap((s) => (s.kind === 'signal' ? [s.name] : [])));
  // A `computed` over the file's own signals already repaints through them: only one that reads
  // something else of the file, or an import, is a source the emit cannot see.
  // A prop that is a text, a number or a yes or no holds no source, and `u` repaints when it comes.
  const plain = new Set(code.props.flatMap((p) => (p.type !== undefined && PLAIN.test(p.type) ? [p.name] : [])));
  const outside = [...code.declared, ...code.clientImports].filter((name) => !signals.has(name) && !plain.has(name));
  const derived = new Set(
    code.signals.flatMap((s) => (s.kind === 'computed' && !readsAny(s.init, outside) ? [s.name] : [])),
  );
  return code.declared.filter((name) => !own.has(name) && !derived.has(name) && viewReadsIn(source, roots, [name]));
}

/** A type with nothing but primitives and their literals in it. */
const PLAIN = /^(?:\s|\||\b(?:string|number|boolean|null|undefined|true|false)\b|-?\b\d[\d.]*\b|"[^"]*"|'[^']*')+$/u;

/** Whether `text` mentions one of `names` as an identifier of its own. */
export function readsAny(text: string, names: readonly string[]): boolean {
  return names.some((name) => new RegExp(`(?<![\\w$.])${name.replace(/\$/gu, '\\$')}(?![\\w$])`, 'u').test(text));
}

/**
 * Every `ElementNode` of a template, saying of each whether it sits INSIDE a construct.
 *
 * That second fact is what tells a host the server will paint exactly once from one the
 * browser may have to create: a branch of an `@if` and a body of a `@foreach` are re-run
 * when what they read moves, and every host in them is fabricated afresh.
 */
function walkElementsInBlocks(
  nodes: readonly HtmlContent[],
  inBlock: boolean,
  visit: (el: ElementNode, inBlock: boolean) => void,
): void {
  for (const node of nodes) {
    switch (node.type) {
      case 'element': {
        const el = node as ElementNode;
        visit(el, inBlock);
        walkElementsInBlocks(el.children, inBlock, visit);
        break;
      }
      case 'if':
      case 'switch':
      case 'foreach':
      case 'for':
      case 'while':
      case 'await':
        for (const branch of blocksOf(node)) {
          walkElementsInBlocks(branch.body, true, visit);
        }
        break;
      default:
        break;
    }
  }
}

/**
 * The tags of the graph marked `formassociated` (decision 111) — the control-components.
 *
 * Until one is up it adds nothing to a `FormData` and has no validity. Neither is asked of it before
 * its form is sent, so that is when the runtime makes sure it is up (`fud-controls`), and not on load.
 */
export function formAssociatedTags(graph: ComponentGraph): ReadonlySet<string> {
  const marked = new Set<string>();
  for (const comp of allComponents(graph)) {
    const template = comp.doc.template;
    if (template !== undefined && isFormAssociated(template)) marked.add(comp.tag);
  }
  return marked;
}

/**
 * The id each control-component's shadow root forwards references to — its field (decision 132,
 * BUG-42 §3.4). The PARENT opens that shadow root on the server, so it is the parent's markup
 * that needs the child's answer: a fact about the graph, read off each child's own template with
 * the same `bridgeOf` the child's emit and its semantic pass use.
 */
export function bridgeIds(graph: ComponentGraph): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const comp of allComponents(graph)) {
    const template = comp.doc.template;
    const bridge = template === undefined ? null : bridgeOf(template).bridge;
    if (bridge !== null) out.set(comp.tag, bridge.id);
  }
  return out;
}

/**
 * The options each component's author wrote on its root template (SDD-57 §6.9), for the PARENT
 * that opens its shadow root on the server. Only the components that wrote one: a graph with
 * none hands an empty map, and the markup of every page that had none is unchanged.
 */
export function shadowOptions(graph: ComponentGraph): ReadonlyMap<string, ShadowOptions> {
  const out = new Map<string, ShadowOptions>();
  for (const comp of allComponents(graph)) {
    const template = comp.doc.template;
    if (template === undefined) continue;
    const options = shadowOptionsOf(template);
    if (options.delegatesFocus || options.clonable || options.serializable) out.set(comp.tag, options);
  }
  return out;
}

/** The component hosts of a run of markup, as `(host element, child tag)`. */
function componentHosts(
  graph: ComponentGraph,
  roots: readonly HtmlContent[],
  visit: (el: ElementNode, child: ResolvedComponent, inBlock: boolean) => void,
): void {
  walkElementsInBlocks(roots, false, (el, inBlock) => {
    const child = componentOf(graph, el.name);
    if (child !== undefined) visit(el, child, inBlock);
  });
}

/**
 * One pass of the induced rule over the markup of ONE owner, whoever the owner is.
 *
 * It is written against `(source, roots, code, moving)` and not against a component, because
 * since SDD-39 a ROUTE owns markup too and the rule about it is word for word the same: a
 * host it hands a value that can move hydrates, and so does one it renders inside a
 * construct, which the browser may fabricate. Returns whether it added anything, which is
 * what the fixpoint above it turns on.
 */
function induceFrom(
  graph: ComponentGraph,
  source: string,
  roots: readonly HtmlContent[],
  code: ExtractedCode,
  moving: ReadonlySet<string>,
  through: ReadonlySet<string>,
  hydratable: Set<string>,
): boolean {
  let changed = false;
  componentHosts(graph, roots, (el, child, inBlock) => {
    if (hydratable.has(child.tag)) return;
    // A host inside a construct of an owner that hydrates is a host the BROWSER may create:
    // the construct re-runs, and every instance it makes then is one no server painted. Its
    // owner raises it, and it can only be raised if it has a chunk to be defined from — so it
    // hydrates, whatever it says about itself. The overapproximation goes in the direction
    // this file already argues for: a chunk downloaded for an instance that never appeared
    // costs a request during an interaction; the instance appearing with no chunk is an empty
    // element and no diagnostic can catch it.
    if (inBlock) {
      hydratable.add(child.tag);
      changed = true;
      return;
    }
    // A `...object` that reads something moving moves every prop it hands over (decision 148).
    if (spreadReadsMoving(el, code.template.ast, moving)) {
      hydratable.add(child.tag);
      changed = true;
      return;
    }
    for (const attr of el.attributes) {
      const b = classifyAttribute(attr, source).value;
      if (b.type !== 'property') continue;
      if (!readsMoving(b.value, code.template.ast, moving) && !valueReadsMember(b.value, source, through)) continue;
      hydratable.add(child.tag);
      changed = true;
      return;
    }
  });
  return changed;
}

/**
 * The tags of the graph that hydrate — the least set closed under the induced rule.
 *
 * Seed: the intrinsic ones. Then, until it stabilizes: a hydratable component that crosses
 * a REACTIVE value to a child host makes that child hydratable, and the prop it lands on
 * is itself reactive in the child — which is what makes the rule transitive. That is
 * *property drilling*, and without the transitive half a grandchild freezes with nothing
 * saying so.
 *
 * It terminates: the set only grows, and it is bounded by the catalogue. It is
 * deterministic: the iteration order is `allComponents`, which already is.
 *
 * `allComponents` and not `graph.components`, and that is not a detail: the entry of a graph
 * is not in that map, so a component compiled ON ITS OWN — which is exactly how the Vite
 * plugin compiles every `.fud` — would be missing from its own answer, and would then fail
 * to claim the children it renders. The same file has to emit the same text however it was
 * reached.
 */
export function hydratableTags(graph: ComponentGraph): ReadonlySet<string> {
  const components = allComponents(graph);
  const hydratable = new Set<string>();
  for (const comp of components) {
    if (isIntrinsicallyHydratable(comp)) hydratable.add(comp.tag);
  }

  // And the ENTRY, when it is a route with a client half of its own (SDD-39 §4.5). It seeds
  // the induced rule exactly as a hydratable component does: a route that hands a signal to a
  // component makes that component reactive, or the child would be handed a cell nobody could
  // give it. It is not in `components` — it has no tag — so it is asked separately. A route
  // with no client half seeds nothing: composing islands is not being one (§4.5).
  const entry = isReactiveRoute(graph) ? entryHalf(graph) : undefined;

  let changed = true;
  while (changed) {
    changed = false;
    for (const comp of components) {
      if (!hydratable.has(comp.tag)) continue;
      const code = codeOf(comp);
      const roots = templateOf(comp);
      const through = memberSources(code, comp.source, roots);
      if (induceFrom(graph, comp.source, roots, code, movingNames(comp), through, hydratable)) {
        changed = true;
      }
    }
    if (
      entry !== undefined &&
      induceFrom(
        graph,
        graph.entrySource,
        entry.roots,
        entry.code,
        entryMoving(entry.code, refreshesData(graph)),
        memberSources(entry.code, graph.entrySource, entry.roots, apiForms(graph)),
        hydratable,
      )
    ) {
      changed = true;
    }
  }
  return hydratable;
}

/**
 * The names a ROUTE can see move. The same three sources as a component's, minus the one it
 * does not have: nobody hands a route props. Plus `data`, when a call can refresh it.
 */
export function entryMoving(code: ExtractedCode, refreshes = false): ReadonlySet<string> {
  return new Set<string>([
    ...code.signals.map((s) => s.name),
    ...code.mutable,
    ...code.tasks,
    ...(refreshes ? ['data'] : []),
  ]);
}

/**
 * Whether a call can refresh the route's `data` without reloading the document (SDD-68 §4.8):
 * a route with a client half, a `load`, and a client half that reads `data` at all. Then
 * `data` is a name that moves — every read of it in the view is a write the pass re-applies —
 * and the chunk listens for the stub's notice.
 *
 * A client half that never names `data` has nothing a new one could change, so it does not
 * listen: that is the last clause, and it is what keeps a `load` only the server paints from
 * costing the chunk a listener.
 *
 * Here a link the host could not read gives nothing — unlike `loads` — because the listener
 * has to import the `load` it asks, and an unread link names none.
 */
export function refreshesData(graph: ComponentGraph): boolean {
  const apis = 'serverApis' in graph ? (graph as DocumentGraph).serverApis : [];
  if (!isReactiveRoute(graph) || !apis.some((a) => a.api?.load === true)) return false;
  return entryHalf(graph)!.code.dataAccess.kind !== 'none';
}

/**
 * Whether a route has a client half at all — the ONE predicate the build asks (SDD-39 §3.1).
 *
 * Word for word the component rule of `isIntrinsicallyHydratable`, over the markup a route
 * owns instead of a template: a reactive declared in its `@code`, a `@code { @client }` with
 * a body, or a binding that is hookup — an `@evento`, a `bus:`, a `control`.
 *
 * **Composing islands is not being one.** A route that renders three reactive components and
 * declares nothing of its own stays at zero JavaScript: what hydrates there are the
 * components, each on its own gesture, and the page publishes no `fud-route` block.
 *
 * The same overapproximation `isIntrinsicallyHydratable` takes, and for the same reason:
 * hydrating one route too many costs a chunk that was going to be asked for anyway, and
 * hydrating one too few is a page that does not respond — with no diagnostic possible.
 */
export function isReactiveRoute(graph: ComponentGraph): boolean {
  const entry = entryHalf(graph);
  if (entry === undefined) return false;
  // A layout's hooks run in its route's chunk, so they are a reason to have one.
  const layouts = 'layouts' in graph ? (graph as DocumentGraph).layouts : [];
  return (
    entry.code.signals.length > 0 ||
    entry.code.clientRuns ||
    layouts.some((l) => codeOfDocument(l.source, l.doc).client.body.length > 0) ||
    hasHookupIn(graph.entrySource, entry.roots) ||
    passesFunctionIn(graph.entrySource, entry.roots, entry.code.clientFunctions) ||
    setsElementPropertyIn(graph.entrySource, entry.roots)
  );
}

/**
 * How a route comes up: on a gesture, or at install (SDD-39 §4.6).
 *
 * One exception to the gesture: what runs on load. An `effect` is by definition what happens
 * without anybody touching anything, so an effect that waits for a gesture is not an effect — a
 * clock that only starts when you click it is not running late, it is not a clock. A route with a
 * `control` waits like a component with one, and comes up when its form is sent (`fud-controls`).
 */
export function routeHydration(graph: ComponentGraph): 'gesture' | 'eager' {
  const entry = entryHalf(graph);
  if (entry === undefined) return 'gesture';
  // Its layout's hooks run in its chunk: one that runs on load brings the route up on load.
  const layouts = 'layouts' in graph ? (graph as DocumentGraph).layouts : [];
  const eager =
    runsOnLoad(entry.code) ||
    layouts.some((l) => runsOnLoad(codeOfDocument(l.source, l.doc))) ||
    setsElementPropertyIn(graph.entrySource, entry.roots);
  return eager ? 'eager' : 'gesture';
}

/** Whether the route binds a `control` in its own markup: its form is not whole until it is up. */
export function routeHoldsControl(graph: ComponentGraph): boolean {
  const entry = entryHalf(graph);
  return entry !== undefined && hasControlIn(graph.entrySource, entry.roots);
}

/** The hooks whose moment is the page loading: they cannot wait for a gesture. */
const LOAD_HOOKS: ReadonlySet<string> = new Set(['beforeHydrate', 'afterHydrate', 'onConnect']);

/**
 * Whether a `@code` has something to do on load, with nobody touching anything: an `effect`, or a
 * lifecycle hook of hydrating or connecting. Either makes a component or a route hydrate at
 * install instead of on its first gesture — a `ResizeObserver` started in `onConnect` that waits
 * for a click is not observing. `onDisconnect` and `onDispose` wait: nothing leaves before it is up.
 */
export function runsOnLoad(code: ExtractedCode): boolean {
  return code.clientEffects || code.hooks.some((h) => h.topLevel && LOAD_HOOKS.has(h.kind));
}

/**
 * The names whose value a component can see MOVE — the one set that decides both who
 * hydrates and who gets handed a value again.
 *
 * Three sources, and the second is the one that used to be missing. Its signals and derived
 * values, obviously. Its **props**, because a prop is not a constant: it is reassigned by
 * `u`, and a component two levels down a drilling chain holds the root's signal as a prop
 * and nothing else. And the `@client` bindings it reassigns itself.
 *
 * **Per FILE, not per graph, and that is a requirement rather than a simplification.** The
 * Vite plugin compiles every `.fud` on its own, so a rule that asked "did anyone in the
 * graph pass this prop something reactive?" would answer differently depending on how the
 * file was reached, and the same source would emit two different chunks. Every prop counts,
 * which is an OVERAPPROXIMATION in the direction this file already argues for: handing a
 * value over once too often costs a comparison the child's `$w` absorbs, and handing it over
 * once too few is a view that stops moving with no diagnostic possible.
 */
export function movingNames(comp: ResolvedComponent): ReadonlySet<string> {
  const code = codeOf(comp);
  return new Set<string>([
    ...code.signals.map((s) => s.name),
    // A gathered key moves as its rest object: that is the name the template reads.
    ...code.props.map((p) => p.rest ?? p.name),
    ...code.mutable,
    // A `task` is read through accessors that read signals: what it shows moves with it.
    ...code.tasks,
  ]);
}

/**
 * The names whose MEMBERS can move though the name itself is no source: the stores an owner
 * imports in its `@code`, the forms it binds with `control` (the root of `control=@form.field`),
 * and — for the entry, whose `.fudapi` the graph links — the forms that file gives it.
 *
 * A value read through one, `.issues=@personForm.$issues()`, moves: the child it is handed to
 * hydrates and gets it again. Without this the child painted the empty list it was handed at
 * first and never another, and nothing could say so. The emit of the owner asks this same
 * function (`ClientScope.through`), so the two answers cannot disagree: a value handed again to
 * a child that did not hydrate is a host with no `u` to call.
 *
 * Per file, like `movingNames`: a component in a route's graph has no `.fudapi` of its own here,
 * which is why the forms it binds are read off its markup.
 */
export function memberSources(
  code: ExtractedCode,
  source: string,
  roots: readonly HtmlContent[],
  forms: readonly string[] = [],
): ReadonlySet<string> {
  const out = new Set<string>([...code.clientImports, ...forms]);
  walkElements(roots, (el) => {
    for (const attr of el.attributes) {
      const b = classifyAttribute(attr, source).value;
      if (b.type !== 'control') continue;
      const root = /^\s*([A-Za-z_$][\w$]*)/u.exec(source.slice(b.value.expr.start, b.value.expr.end));
      if (root !== null) out.add(root[1]!);
    }
  });
  return out;
}

/**
 * The tags of the graph that hydrate for what somebody hands them, and not for what they are: the
 * ones a page can do without (`page-level.ts`).
 */
export function inducedTags(graph: ComponentGraph): ReadonlySet<string> {
  const own = new Set(allComponents(graph).flatMap((comp) => (isIntrinsicallyHydratable(comp) ? [comp.tag] : [])));
  return new Set([...hydratableTags(graph)].filter((tag) => !own.has(tag)));
}
