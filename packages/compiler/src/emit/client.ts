/**
 * Client module emit (SDD-15 §3.7, §4.2, §4.6): one ES module per component, carrying its
 * `static c($props)` factory and the `customElements.define`, and NOTHING else. The
 * instance scaffolding — `h(props)`, `c(props)`, `disconnectedCallback`, the controller
 * field — lives in `FudicElement` (`@fudic/core`), inherited: emitting it would repeat the
 * same bytes in every chunk, and the chunk budget that keeps INP flat on a cache miss is
 * what pays for that.
 *
 * **Every component gets one, with no level filter.** A component has no level of its own:
 * one that is N1 in isolation becomes N3 the moment an ancestor hands it a reactive prop,
 * and a component's `.fud` cannot see the page it is used in. Deciding here would mean
 * inferring the effective level before the page exists. Who hydrates is page knowledge
 * (`data-fud-id`, `fud-tree`), and a chunk nobody asks for costs nothing.
 *
 * The `@code { @client }` body is copied VERBATIM (§4.7), TypeScript included: this module
 * is bundler input, and stripping types is the bundler's job.
 */

import type { ComponentGraph, ResolvedComponent } from './resolve.js';
import type { CspNeed } from '@fudic/config';
import { TRUSTED_TYPES_NEEDS } from '@fudic/dom';
import { spaceModeOf } from './space.js';
import { CodeWriter, here, type MappedPart } from './writer.js';
import { ClientMarkupEmitter, coreUsage, nodeIds, renderPass } from './markup-client.js';
import { BlockEmitter, blockContext, newBodies, releaseCalls } from './block.js';
import { Templates, writeTemplates } from './template-html.js';
import { snippetRegions } from '../expand/index.js';
import { AssetLinker } from './assets.js';
import { codeOf, splicedOffset, type ClientStatement, type ExtractedCode, type NeutralStatement, type Prop, type Reactive } from './oxc-code.js';
import { arrivesUndefined, localOf, missingProps, propDefaults, restAssignments, restGroups } from './rest.js';
import { codeScope, hookupContext, newRebinding, templateDelegationJs } from './events.js';
import { planDelegation } from '../semantic/delegation.js';
import { graphValue } from './component-value.js';
import { messageOfField, planControls, type ControlPlan } from './controls.js';
import { isFormAssociated, sendsForm, shadowOptionsOf } from '../binding/index.js';
import { formAssociatedTags, memberSources, movingNames, readsAny, templateOf, viewLocals } from './level.js';
import { mayStayTags } from './page-level.js';
import { rootContext } from './display.js';
import { cellSlots, childEmits, childTargets, reactiveScope, type CellSlot } from './state.js';
import { projectAdoptOf } from './project-styles.js';
import { stampOption } from './source-locations.js';
import {
  componentBoxes,
  componentContainer,
  componentStyleNode,
  styledTags,
  sheetUrlsOf,
  type EmitOptions,
  type EmitOutput,
} from './module.js';
import type { Diagnostic } from '../types/index.js';
import type { HookKind, HookUse } from '../oxc/index.js';
import { apiFields, apiForms, apiImports } from './api-links.js';

/**
 * The positional destructuring of `$props` (§4.2) — the exact mirror of the `Object.values`
 * the server does. `$props` is always `[$dom, $shadow, ...values]`, and the compiler knows
 * the order of the props from the AST, so the payload carries no schema: only values.
 *
 * The INTAKE, and only the intake: `let`, not `const`, because `r()` releases `$shadow` on
 * teardown and `u` reassigns the props. Handing over is delivering the whole state, so a
 * pattern — which assigns everything it names — is exactly the right shape here.
 */
function declaration(
  props: readonly Prop[],
  cells: readonly CellSlot[],
  injects: boolean,
): string {
  const names = props.map(localOf);
  // The cells come out under their POSITIONAL names and not under the author's, because the
  // author's is about to be declared by their own `const count = …` a few lines down. What
  // arrives here is the slot; `$pK ?? signal(init)` is where the two meet (BUG-24 §4.4).
  const slots = cells.map((c) => cellName(c));
  // The container's node goes in the LAST hole of the slice, behind the props and the cells
  // (SDD-38 §4.5). At the end and not at the front, because a partial `u` indexes by
  // position and one hole in front would shift every prop by one (BUG-18 §3.1) — which is
  // exactly what `updateGuards` below must not have to know about.
  const ioc = injects ? [iocName(props, cells)] : [];
  // And the rest object, assembled from the locals its keys just arrived in.
  // Its defaults first, absent being `null` too (SDD-61 §4.4): a key a rest gathers has none.
  const after = [propDefaults(props), missingProps(props), restAssignments(props, true)].filter((part) => part !== '');
  return `let [$dom, $shadow${[...names, ...slots, ...ioc].map((n) => `, ${n}`).join('')}] = $props;${after.map((part) => ` ${part}`).join('')}`;
}

/**
 * The names the component's code reads its props by: each named prop, and each rest object
 * once — never the keys a rest gathered, which are nobody's name in the author's code.
 */
const propNames = (props: readonly Prop[]): readonly string[] => [
  ...props.flatMap((p) => (p.rest === undefined ? [p.name] : [])),
  ...restGroups(props).keys(),
];

/** The positional name of the container node: behind every prop and every cell. */
const iocName = (props: readonly Prop[], cells: readonly CellSlot[]): string =>
  `$p${props.length + cells.length + 2}`;

/**
 * The name a cell arrives under: its index in `$props`, which is its slot plus the two
 * leading slots `$dom` and `$shadow` occupy.
 *
 * Inside the `$` reserve of SDD-15 §4.7, so it cannot collide with anything the author wrote
 * — the `@client` body is copied verbatim into this same scope.
 */
export const cellNameAt = (cell: CellSlot, base: number): string => `$p${cell.slot + base}`;

/** The two leading slots of a COMPONENT's array: `$dom` and `$shadow`. */
export const COMPONENT_BASE = 2;

const cellName = (cell: CellSlot): string => cellNameAt(cell, COMPONENT_BASE);

/**
 * The UPDATE, over the same list and in the same order — but not with the same shape
 * (BUG-18 §3.1). A destructuring pattern assigns everything it names, and that is what
 * forced the parent to recompose the child's whole tuple on every notification: a hole and
 * a present `undefined` are indistinguishable to a pattern, so a partial array would send
 * the props the parent did not name back to their defaults (BUG-12 §3.4, whose reasoning
 * was correct FOR THAT SHAPE).
 *
 * One guard per prop, asking for PRESENCE, tells the two apart:
 *
 *     if (2 in $p) label = $p[2];
 *     if (3 in $p) variant = $p[3] === undefined ? 'default' : $p[3];
 *
 * An absent hole leaves the prop as it stands; a present `undefined` applies the default,
 * which is the rule of BUG-12 §3.3 — an update may perfectly well bring `undefined` back —
 * carried over intact. The offset is `+2` because the two leading slots are `$dom` and
 * `$shadow`: an update carries state, not plumbing.
 */
/**
 * `if (2 in $p) $cb();` — the update that re-makes the control bindings, and only it.
 *
 * PRESENCE and not equality, exactly like `updateGuards`: the payload is sparse, so what the
 * parent named is what moved. A parent that sends the same node again rebinds to the same
 * node, which is a teardown and a hookup that change nothing — and a parent that sends a
 * different one is precisely the case this exists for.
 */
function rebindGuard(props: readonly Prop[], rebound: ReadonlySet<string>): string {
  const slots = props.flatMap((p, i) => (rebound.has(p.name) ? [i + 2] : []));
  return `if (${slots.map((s) => `${s} in $p`).join(' || ')}) $cb();`;
}

function updateGuards(props: readonly Prop[]): string {
  const guards = props
    .map((p, i) => {
      const cell = `$p[${i + 2}]`;
      const value = p.def !== undefined ? `${cell} ?? (${p.def})` : arrivesUndefined(p) ? `${cell} ?? undefined` : cell;
      return `if (${i + 2} in $p) ${localOf(p)} = ${value};`;
    })
    .join(' ');
  // A rest object is rebuilt whole after the guards: one of its keys may have moved, and the
  // ones that did not keep the local they had.
  const rest = restAssignments(props, false);
  return rest === '' ? guards : `${guards} ${rest}`;
}

/**
 * One statement of `@client`, with the cell spliced in front of every reactive it declares
 * that a child asked for by reference (BUG-24 §4.4):
 *
 *     const n = signal(start);        →     const n = $p3 ?? signal(start);
 *
 * **One expression, not two branches**, and that is the answer to the objection SDD-31 §7
 * raised against a lazy upgrade. `$p3` comes filled by `h` — an instance the server rendered,
 * whose slice carries the cell the runtime materialised — and empty by `c`, an instance the
 * parent created at runtime, which has no payload at all; there the author's own
 * initialiser runs, exactly as it always did. There is no second mode a chunk can be in, and
 * therefore no window in which the first update could arrive in the other one's shape.
 *
 * By OFFSET and never by text: the region is copied verbatim, so a `signal` inside a string
 * or a comment is not a declaration. The offsets are the author's, and `splicedOffset` carries
 * them across whatever `extractCode` already inserted into this same statement.
 */
export function withCells(
  statement: ClientStatement,
  signals: readonly { readonly name: string; readonly at: number; readonly now?: string }[],
  cells: readonly CellSlot[],
  base: number = COMPONENT_BASE,
): string {
  const named = new Map(cells.map((c) => [c.name, c]));
  const edits: { at: number; text: string }[] = [];
  for (const reactive of signals) {
    const cell = named.get(reactive.name);
    if (cell === undefined) continue;
    const at = splicedOffset(statement, reactive.at);
    if (at < 0 || at > statement.text.length) continue; // declared in another statement
    const slot = cellNameAt(cell, base);
    // A `signal(now())` holds its slot whether or not a child asked for it (SDD-61 §4.4.4), so
    // the slot arrives in one of THREE shapes, not two. The cell, when a child did ask: the
    // runtime materialised it and it is used as is. The instant alone, when nobody did: no
    // marker points at the slot, so the runtime hands the plain `Date` over, and it becomes
    // this instance's own signal. Nothing, on the `c` path: the author's `now()` runs.
    const prefix = reactive.now === undefined ? '' : `${slot} instanceof Date ? ${reactive.now}(${slot}) : `;
    edits.push({ at, text: `${prefix}${slot} ?? ` });
  }
  edits.sort((a, b) => b.at - a.at);
  return edits.reduce((out, e) => out.slice(0, e.at) + e.text + out.slice(e.at), statement.text);
}

/**
 * The `computed`s of a component that may read what its parent hands it by value: a prop, or a name
 * of its `@code` that may read one.
 *
 * Such a prop is a `let` that `u` reassigns, and a `computed` only compares the sources it read: it
 * would keep the first answer for ever. Those follow `$in`, a signal that `u` moves. By name and not
 * by analysis, because following one too many only costs running it again.
 */
function derivedFromProps({ props, signals, declared }: ExtractedCode): readonly Reactive[] {
  const byValue = props.filter((p) => p.channel === undefined);
  if (byValue.length === 0) return [];
  const sources = new Set(signals.map((s) => s.name));
  const names = [...propNames(byValue), ...declared.filter((name) => !sources.has(name))];
  return signals.filter((s) => s.kind === 'computed' && readsAny(s.init, names));
}

/** A statement of the `@code` with those `computed`s reading `$in` before anything else. */
function withProps(statement: ClientStatement, derived: readonly Reactive[]): ClientStatement {
  const end = statement.at + statement.text.length - statement.splices.reduce((sum, s) => sum + s.length, 0);
  return derived.reduce((out, { arg }) => {
    if (arg === undefined || arg.start < statement.at || arg.end > end) return out; // declared in another statement
    const [from, to] = [splicedOffset(out, arg.start), splicedOffset(out, arg.end)];
    const [open, close] = ['() => ($in(), (', ')())'];
    return {
      ...out,
      text: out.text.slice(0, from) + open + out.text.slice(from, to) + close + out.text.slice(to),
      splices: [...out.splices, { at: arg.start - statement.at, length: open.length }, { at: arg.end - statement.at, length: close.length }],
    };
  }, statement);
}

function buildComponentClientModule(
  graph: ComponentGraph,
  comp: ResolvedComponent,
  options: EmitOptions,
): { writer: CodeWriter; linker: AssetLinker; diagnostics: readonly Diagnostic[]; needs: readonly CspNeed[] } {
  const linker = new AssetLinker(
    options.linkAssets ?? false,
    options.assetExists,
    options.assetUrl,
  );
  const { props, signals, client, neutral, template, mutable, emitCalls, clientImports, tasks, diagnostics, di, hooks } =
    codeOf(comp);
  const derived = derivedFromProps(codeOf(comp));
  const used = hooksUsed(hooks);
  // What runs in a browser: the whole `@code` (SDD-60 §4.8). A `provide` is not in the
  // list at all — the owning ancestor may be N1 and have no chunk, so its factory lives in
  // the route's IoC module rather than inside it (SDD-38 §4.5).
  const injects = di.some((d) => d.kind === 'inject');
  // An owner whose providers run in the browser: an instance of it the browser creates opens its
  // own container for its view, with them in it (SDD-85, `core/hydrate/scope.ts`).
  const provides = codeOf(comp).providers.body.length > 0;
  const space = spaceModeOf(comp.tag, componentStyleNode(comp.doc));
  // The same three facts the server branch starts from, read from the same graph and the
  // same `<style>`: what the two branches drop has to be the same set, node for node (§4.5).
  const at = rootContext(space, componentContainer(comp), componentBoxes(graph, comp));
  // The cells this component publishes: what a child asked to be handed by reference, in the
  // slots `state.ts` lays out. It is the same list the server serialises with — one source
  // for both, or the payload stops lining up (BUG-24 §4.2).
  const cells = cellSlots(comp, graph);

  const bodies = newBodies();
  // What a block may be handed: the props (an update reassigns every one of them) and the
  // `@client` bindings the author can move. Everything else reaches it through the closure.
  const changeable = new Set([...propNames(props), ...mutable]);
  const fileSheets = sheetUrlsOf(graph, options, linker);
  const scope = {
    // What this view creates resolves its services through this component (SDD-85).
    creator: '$shadow',
    childProps: (tag: string): readonly Prop[] | undefined => {
      const child = graph.components.get(tag);
      return child === undefined ? undefined : codeOf(child).props;
    },
    declared: childTargets(graph),
    emits: childEmits(graph),
    // The cell of a callback, looked up by the author's name. Only a `fn` cell answers: a
    // signal's cell and its declaration are the same object after `withCells`, so asking for
    // it would hand back a name the walk already had.
    cellOf: (name: string): string | undefined => {
      const cell = cells.find((c) => c.name === name && c.kind === 'fn');
      return cell === undefined ? undefined : cellName(cell);
    },
    // A prop that arrived by reference is a reactive name like any other (BUG-24 §4.5): it
    // reads `value()`, it crosses on to a grandchild as the object, and it repaints this
    // component. No new rule anywhere — one more name in the set every existing rule reads.
    signals: reactiveScope(comp),
    // The same set `level.ts` decides hydratability with, and from the same function: what
    // the emit hands over again and what the page marks hydratable cannot disagree.
    moving: movingNames(comp),
    // And what moves through a store or a form it binds, from the same function as well.
    through: memberSources(codeOf(comp), comp.source, templateOf(comp)),
    mayStay: mayStayTags(graph, comp),
    // And the same set the server branch writes `data-fud-adopt` from (BUG-31 §T4): the two
    // create the same host, so they have to answer this identically.
    styled: styledTags(graph),
    // Same reason, one level up: the project's guide is in front of the component's own on
    // both sides, or a host hydrates adopting a different list than it rendered with.
    projectAdopt: projectAdoptOf(options.projectStyles, options.styleChains),
    // The same `data-fud-src` the server writes, in what this branch clones.
    ...stampOption(options, comp.path, comp.path === graph.entryPath ? graph.entryMap : undefined),
    // And the same files, with `css: "link"` (SDD-73 §3.5) — and how many `<link>`s its own
    // root opens with, for the adopt path to step over.
    ...(fileSheets === undefined
      ? {}
      : { sheets: fileSheets, leading: fileSheets(comp.tag).split(' ').filter((u) => u !== '').length }),
  };
  // One channel for everything the emit has to SAY about this file, and one for what every
  // walk of it shares: a block three levels down reports through the same two.
  const emitDiagnostics: Diagnostic[] = [];
  // Who hands what to whom (SDD-37 §3.2), paired ONCE for the whole file — the two halves of a
  // delegation are written by two different walks, so no walk could pair them on its own. Its
  // diagnostics join the emit's: the semantic pass is the editor's channel, and the build has
  // no other.
  const delegation = planDelegation(
    comp.source,
    comp.doc.template!.children,
    templateDelegationJs(template, codeScope(comp.source, comp.doc.code)),
    graphValue(graph),
  );
  emitDiagnostics.push(...delegation.diagnostics);
  const hookup = hookupContext(
    template,
    emitDiagnostics,
    new Set(props.flatMap((p) => (p.channel === 'fn' ? [p.name] : []))),
    // The same plan the server branch built, from the same function: the two branches write
    // the same nodes with the same ids, or `h` adopts a tree it does not recognise (SDD-34).
    planControls(comp.source, comp.doc.template!.children, {
      isComponent: (t) => graph.components.has(t),
      isFormAssociated: (t) => formAssociatedTags(graph).has(t),
      field: apiFields(graph),
      template: comp.doc.template!,
      typeOf: (name) => props.find((p) => localOf(p) === name)?.type,
    }),
    // What tells a `control` whose node CROSSED from the parent (decision 112) from one this
    // component already holds. The two are hooked up at different moments, and only the first
    // has to be able to happen again.
    new Set(propNames(props)),
    delegation,
  );
  // The tables, in the closure the listeners live in (§4.1). A `WeakMap` needs no teardown —
  // an entry leaves with the node that keyed it — which is why a row's registration costs one
  // `set` and its removal costs nothing at all (§4.3).
  for (const table of delegation.tables) bodies.decls.line(`const ${table} = new WeakMap();`);
  const ids = nodeIds();
  const usage = coreUsage();
  // The forms of a linked `.fudapi` are such modules too (SDD-60 §3.14): before, the `@code` imported them.
  // And the names of its own `@code` that hold a source it cannot see, a service's (finding 84).
  const imported = [
    ...new Set([...clientImports, ...apiForms(graph), ...viewLocals(codeOf(comp), comp.source, comp.doc.template!.children)]),
  ];
  // What a walk watches a member of: those, and the forms it binds (`ClientScope.through`).
  const watched = [...new Set([...imported, ...scope.through])];
  const templates = new Templates();
  const regions = snippetRegions(comp.doc);
  const ctx = blockContext(comp.source, scope, linker, ids, usage, hookup, watched, templates, regions);
  const rebinding = newRebinding();
  const em = new ClientMarkupEmitter({
    source: comp.source,
    regions,
    bodies,
    scope,
    linker,
    sink: new BlockEmitter(ctx, changeable),
    ids,
    usage,
    hookup,
    at,
    // The factory's own walk, and the only one that can defer a crossed `control` to `$cb`:
    // `$cb`, `u` and the top-level node variables all live in this closure.
    rebinding,
    records: true,
  });
  // A callback has no initialiser to fall back on, so its cell cannot be `??`-ed into the
  // author's declaration: the owner FILLS it as it hooks up (§4.6, step 3), and first, before
  // any child of this instance is handed anything. `?.` and not a guard: an instance the
  // parent created at runtime has no cell, and there the function crosses directly — which is
  // the same single path seen from the other side.
  for (const cell of cells) {
    if (cell.kind === 'fn') bodies.hook.line(`${cellName(cell)}?.set(${cell.name});`);
  }
  // The host's own bindings before the template's, so `hostUsed` is already set when the
  // preamble below decides whether to materialize `$host` (BUG-32 T2).
  em.planInPlace(comp.doc.template!.children);
  if (comp.doc.host !== undefined) em.emitHost(comp.doc.host);
  em.emitShadow(comp.doc.template!);
  em.emitRoots(comp.doc.template!.children, comp.doc.template!.openSpan.start);
  // The root's template, after its blocks': what an instance created in the browser clones.
  const root = templates.add(em.template, comp.doc.template!.openSpan.start);

  // The component's OWN reactivity, and the only consumer a signal has: the emitted code
  // (SDD-31 §1). `$a()` re-applies the value writes and the constructs reconcile after it,
  // but until now nothing ever called them again — `u` is the parent's channel, so a
  // component whose template reads a signal it declares itself painted once and went deaf.
  //
  // Every declared `signal` is subscribed, not the subset the template appears to read: a
  // read can travel through a helper of `@client`, and a name-by-name scan of the write
  // sites would miss exactly that and miss it SILENTLY. Over-subscribing costs a pass of
  // `$a` that writes nothing — `$w` filters per write (BUG-12 §3.3) — and missing one costs
  // a view that does not move. A `computed` is NOT subscribed: it has no value of its own,
  // and the leaves underneath it are already in this list.
  //
  // A prop that arrived by reference is in this list too, and that is §4.5 in one line: the
  // child subscribes to it exactly as to a signal of its own, so it repaints on ITS OWN
  // writes and on the owner's alike — and the parent no longer forwards anything to it.
  const reactive = [
    ...signals.flatMap((s) => (s.kind === 'signal' ? [s.name] : [])),
    // A gathered key is subscribed through the hidden local it arrived in: the template reads
    // it as `resto.v()`, which is the same signal object.
    ...props.flatMap((p) => (p.channel === 'signal' && !mayBeMissing(p) ? [localOf(p)] : [])),
  ];
  // And the names that come from ANOTHER module — a store. The same argument as above ends
  // in a different instruction: a declaration this file can read is subscribed outright, and
  // one it cannot is handed to `$subIf`, which asks the VALUE at run time and does nothing
  // when the answer is no. The alternative was to prove it here, and a per-file emit cannot:
  // `count` may be a signal, a derived value or a helper, and `subscribe` on the last one
  // would CALL it.
  //
  // Framework imports are already out (`clientImports`), so what is left is the author's own
  // modules — where a store is the whole reason to have one.
  // A signal prop nobody has to give is asked the same way: without it there is nothing to follow.
  const asked = [...imported, ...props.flatMap((p) => (p.channel === 'signal' && mayBeMissing(p) ? [localOf(p)] : []))];
  // Nothing to renew: a component with signals but no value write and no construct has no
  // rendering that a `set` could change.
  // A `control` whose node crossed as a prop is bound from `$cb` and not from `$s`, because
  // the node is not there yet when `$s` runs: the cascade hooks a child up in post-order,
  // BEFORE the parent's own hookup composes its payload, so the value the child was given at
  // that moment is empty and stays empty until `u` brings it (SDD-34 §4.6, BUG-12 §4.2).
  // `$cb` is therefore called from both ends — once on hookup, and again whenever one of the
  // props it reads moves — and it undoes what it made before, so calling it twice binds once.
  const rebinds = !rebinding.calls.empty;
  if (rebinds) bodies.hook.line('$cb();');
  const renews =
    (reactive.length > 0 || asked.length > 0 || watched.length > 0 || tasks.length > 0) && (em.writes > 0 || !bodies.update.empty);
  const reconcile = bodies.update.empty ? '' : ` ${lines(bodies.update)}`;
  if (renews) {
    // `||=`: a block of the walk may already have subscribed what it reads through an import.
    usage.subscribes ||= reactive.length > 0;
    usage.guarded = asked.length > 0;
    // Into `$s`, which is where create and hydrate converge — and `$sub` does NOT deliver on
    // subscribe (SDD-31 §4.8), so `h` stays as paint-free as it is today: no text node is
    // rewritten inside the gesture INP measures just for hooking up.
    for (const name of reactive) bodies.hook.line(`$d.push($sub(${name}, $u));`);
    for (const name of asked) bodies.hook.line(`$d.push($subIf(${name}, $u));`);
    // And what is read THROUGH an imported name — `userForm.$valid()` (BUG-42 §4.3).
    if (em.watchImports(watched, bodies.hook)) usage.subscribes = true;
    watchTasks(tasks, bodies.hook, usage);
    // A write that came before these subscriptions — an `effect` that ran with the factory, or
    // another component writing a store — reached nobody, and the markup still says what the
    // server painted: one repaint.
    repaintIfWritten(bodies.hook, reactive, asked, em.recorded);
  }

  const owns = ownsCode(neutral, client.body);
  const w = new CodeWriter();
  // Written after the walk on purpose: `$sub` is imported only if the walk found a value
  // to keep in sync, so a component with no reactive prop carries no dead import (§6.20).
  // A control-component extends `FudicControlElement` instead (decision 111), which brings
  // `static formAssociated = true`, the `ElementInternals` its constructor creates, and a
  // shadow root that delegates focus. `FudicElement` is still imported for nothing it uses,
  // so it is not: the base is one name or the other, never both.
  const formAssociated = isFormAssociated(comp.doc.template!);
  // One whose control nobody has to give answers to a form by itself then, and that is a class of
  // its own (`FudicFieldElement`): with a control that is always there, nobody downloads it.
  const fieldAlone = formAssociated && mayLackControl(hookup.controls, props);
  // And one that sends its form is another.
  const [base, module] = !formAssociated
    ? ['FudicElement', '']
    : sendsForm(comp.doc.template!)
      ? ['FudicSubmitElement', 'submit-element']
      : fieldAlone
        ? ['FudicFieldElement', 'field-element']
        : ['FudicControlElement', 'element'];
  // Each channel brings only its own name: a component with a signal of its own carries
  // `subscribe`, one that only reads a store carries `subscribeIf`, and one that does both
  // carries the two. Nothing pays for the channel it does not use (§6.20).
  const channels = [
    ...(usage.subscribes ? ['subscribe as $sub'] : []),
    ...(usage.guarded ? ['subscribeIf as $subIf'] : []),
    ...(renews && reactive.length > 0 ? ['written as $written'] : []),
    ...(renews && asked.length > 0 ? ['writtenIf as $writtenIf'] : []),
    ...(bodies.registries.length > 0 ? ['painted as $painted'] : []),
    // Only a file that creates a component host pays for it: a template with no child
    // component of its own never names `live`, and never downloads that branch.
    ...(usage.creates ? ['live as $live'] : []),
    // Only a factory that runs code of its author has anything of its own to tear down.
    ...(owns ? ['owned as $owned'] : []),
    // Only one that derives something from what it is given by value.
    ...(derived.length > 0 ? ['signal as $signal'] : []),
    // Only a `@code` that registers a lifecycle hook.
    ...(used.size > 0 ? ['hooks as $hooks'] : []),
    // Where an instance with no node of the page's tree resolves its services from.
    ...(provides ? ['ownScope as $ownScope'] : injects ? ['scopeOf as $scopeOf'] : []),
  ];
  const core = [...(formAssociated ? [] : ['FudicElement']), ...channels].join(', ');
  if (!formAssociated || channels.length > 0) w.line(`import { ${core} } from '@fudic/core';`);
  if (formAssociated) w.line(`import { ${base} } from '@fudic/forms/${module}';`);
  if (injects || provides) {
    // The two halves of resolving on this side: the helper the rewrite named, and the page's
    // tree, which turns the node the payload carried into the container it stands for.
    const di = [...(injects ? ['injectFrom'] : []), ...(provides ? ['createChild as $createChild'] : [])];
    w.line(`import { ${di.join(', ')} } from '@fudic/di';`);
    w.line(`import { containerOf as $container } from '@fudic/di/page';`);
  }
  // And an owner's providers, from the IoC module beside it (SDD-38 §4.5): the same `register`
  // the page runs for a painted instance, run by an instance the browser created.
  if (provides) w.line(`import { register as $register } from './${comp.path.replace(/^.*[\\/]/u, '')}?ioc';`);
  // The bind functions this walk actually called, and no others. It is §6.7 made structural:
  // the chunk of a component with one text field names `bindText` and does not mention the
  // other five — not their names, not their modules. Sorted so the line is stable.
  if (hookup.binds.size > 0) {
    w.line(`import { ${[...hookup.binds].sort().join(', ')} } from '@fudic/forms/dom';`);
  }
  // The neutral zone's imports first, then `@client`'s — both hoisted, because an `import`
  // is only legal at module scope (decision 33.c). Verbatim, TypeScript included: this
  // module is bundler input and stripping types is the bundler's job.
  for (const statement of neutral) {
    if (statement.hoisted)
      w.mappedLine({ text: statement.text, src: statement.at, anchors: statement.anchors });
  }
  for (const line of client.imports) w.line(line); // hoisted: only legal at module scope
  for (const line of linker.imports()) w.line(line);
  // The functions and forms of the `.fudapi` it links, from their modules, at module scope where
  // `c` and its handlers reach them (SDD-60 §3.14).
  for (const line of apiImports(graph)) w.line(line);
  if (usage.selects) templates.createsSelect();
  if (usage.starts) templates.startsField();
  writeTemplates(w, templates);
  w.line('');
  w.line(`customElements.define(${JSON.stringify(comp.tag)}, class extends ${base} {`);
  w.indent();
  // The bridge its author wrote (decision 132), for any component: an instance created at
  // runtime opens the same one the server wrote, and on a control-component it is also where
  // `FudicControlElement` carries the name and the description.
  const target = hookup.controls.field;
  if (target !== null) w.line(`static referenceTarget = ${JSON.stringify(target)};`);
  // Where that field's `error=` is. Used without a control, the base writes there what the browser
  // says of the field: nobody else would.
  const message = fieldAlone ? messageOfField(hookup.controls) : null;
  if (message !== null) w.line(`static messageTarget = ${JSON.stringify(message)};`);
  // The options its author wrote on the root template (SDD-57 §6.9): an instance created at
  // runtime opens the shadow root the server declared.
  const shadow = shadowOptionsOf(comp.doc.template!);
  if (shadow.delegatesFocus) w.line('static delegatesFocus = true;');
  if (shadow.clonable) w.line('static clonable = true;');
  if (shadow.serializable) w.line('static serializable = true;');
  w.line('static c($props) {');
  w.indent();
  openOwned(w, owns);
  w.listLine('let ', { list: em.nodes, sep: ', ' }, ';');
  w.line('const $d = []; // teardowns');
  // Its own list, because it is the only one that is emptied while the instance lives.
  if (rebinds) w.line('const $cd = []; // the control bindings, remade when the node moves');
  if (em.writes > 0) w.line('const $w = []; // last applied, per value write');
  if (em.writes > 0 && em.inPlace) w.line('const $x = []; // values, evaluated in place');
  w.line(declaration(props, cells, injects));
  openHooks(w, used, '$dom.host($shadow)');
  // Before the neutral zone, because that is where the injections are written and `$ioc` is
  // what they resolve from.
  //
  // An instance with no node — one the browser created — resolves from the scope of the view that
  // created it, and an owner opens its own for its view, as the server's `render` does (SDD-85).
  const host = '$dom.host($shadow)';
  if (provides) {
    const open = `$ownScope(${host}, ($o) => { const $c = $createChild($container($o), ${JSON.stringify(comp.tag)}); $register($c); return $c; })`;
    w.line(injects ? `const $ioc = $container(${open});` : `${open};`);
  } else if (injects) {
    w.line(`const $ioc = $container(${iocName(props, cells)} ?? $scopeOf(${host}));`);
  }
  // The host, materialized ONLY where something reads it (§4.4). A component with no bus
  // subscription and no `emit` does not pay a line of chunk for a reference nobody looks
  // at, and the chunk budget that keeps INP flat on a cache miss is what pays for that.
  // `let`, not `const`: `r()` releases it along with the nodes and the shadow root.
  const needsHost = emitCalls.length > 0 || hookup.hostUsed;
  if (needsHost) w.line('let $host = $dom.host($shadow);');
  // The neutral zone runs on BOTH sides, so it runs here too — before `@client`, which is
  // the order it was written in and the order the server evaluates it in. No cell splicing:
  // a cell is a `@client` top-level binding by construction (`cellSlots` reads
  // `clientNames`), so nothing declared here can be one.
  //
  // Except what REGISTERS. A `provide` is the one neutral line that does not run here: its
  // owner may be level 1 and have no chunk at all, so the factory travels in the route's IoC
  // module instead, and `$own` — the container it registers into — does not exist on this
  // side (SDD-38 §4.5).
  // `mappedLine` for both zones: this is the author's own code, verbatim, and the hydration
  // chunk is where a breakpoint in a `.fud` has to land. Renders byte-identically to `line`.
  // Anchored to the statement's own offsets even though `withCells` may have rewritten it:
  // what the author reads is the lines they wrote, not the cell plumbing spliced into them.
  // `withCells` splices within a line and never adds one, so line k still means line k.
  if (derived.length > 0) w.line('const $in = $signal({});');
  for (const part of authorCode(neutral, client.body, (s) => withCells(withProps(s, derived), signals, cells))) w.mappedLine(part);
  w.line('');
  // The blocks: one function per construct, plus the registry of what is alive (SDD-30
  // §3.1, §3.6). Declared HERE, so each one reads `$dom`, the props and the `@client` body
  // above through lexical scope instead of through its signature.
  w.appendWriter(bodies.decls);
  // Every name from here down starts with `$`, and that is not cosmetic: the `@client`
  // body above was copied VERBATIM into this same scope, so a private closure called `m`
  // is a private closure the author cannot shadow — it is a `SyntaxError` in their face,
  // with no diagnostic (BUG-12 §2.5). The `$` reserve of SDD-15 §4.7 binds the emit too.
  // `$cb` — the bindings of every `control` whose node crossed as a prop, made again from
  // scratch. It undoes its own previous work first, so the second call replaces the first
  // instead of doubling it: what changes between them is which node the element is bound to.
  if (rebinds) {
    w.line('const $cb = () => {');
    w.indent();
    w.line('for (const $x of $cd) $x();');
    w.line('$cd.length = 0;');
    w.appendWriter(rebinding.calls);
    w.dedent();
    w.line('};');
  }
  // `$s` is where hookup is registered: the single point create and hydrate converge on.
  // It carries the values a child receives and their subscriptions (BUG-12 §3.4); host
  // listeners and the component's own fine-grained subscriptions are still to come
  // (§4.5, §3.8).
  writeClosure(w, '$s', bodies.hook);
  // `$a` — the only place a value reaches a node. `c` calls it after adopting its clone and `u`
  // after reassigning, so create and update converge here and cannot drift apart; that the
  // invariant holds is checkable by looking at the chunk.
  const records = em.recorded.length > 0;
  writeClosure(w, '$a', records ? bodies.recording : bodies.apply, 'let $v;', records ? '$h' : '');
  // `$u` — one rendering pass: the values, then the reconciliation of every construct. It
  // is extracted only when something subscribes to it, because it is the SAME body `u` runs
  // and a component with no signal of its own would pay a closure to say so.
  if (renews) w.line(`const $u = () => { ${renderPass(em.inPlace, reconcile)} };`);
  // `$ad` — the adoption, written once when the clone and the server's markup are walked alike:
  // no block to create on one side and adopt on the other. Where the walk starts may still
  // differ — the `<link>`s of a sheet stand in front of the painted root — so it comes in as
  // the cursor. Then `c` and `h` differ only in the clone and the values, and repeating the
  // walk in each would only be bytes.
  const from = em.start;
  const merged = bodies.create.empty ? null : bodies.create.mergedWith(bodies.adopt, '$new');
  const shared = merged !== null;
  // Its lines are the shadow root's descent: a walk nobody needs goes, with its calls.
  if (shared) {
    w.descentLine(em.top, 'open', `const $ad = (${[...(from === null ? [] : [from.cursor]), ...(merged.split ? ['$new'] : [])].join(', ')}) => {`).indent().appendWriter(merged.writer);
    w.dedent().descentLine(em.top, 'close', '};');
  } else {
    // Walked in `c` and `h` themselves, among lines that are not the walk's.
    em.top.holdsMore();
  }
  const adopted = (at: 'created' | 'painted'): string =>
    `$ad(${[...(from === null ? [] : [from[at]]), ...(merged?.split === true && at === 'created' ? ['true'] : [])].join(', ')});`;
  const opening = (at: 'created' | 'painted'): string | undefined => (from === null ? undefined : `let ${from.cursor} = ${from[at]};`);
  w.line('');
  w.line('return {');
  w.indent();
  // Clone into the shadow root → adopt the clone with every block closed, creating and mounting
  // the blocks as the walk reaches them → write every value once → hook up (SDD-85 §4.2).
  w.line('c: () => {');
  w.indent();
  const start = here(comp.doc.template!.openSpan.start);
  // The hooks around it: the shadow root is open and empty before, hooked up after.
  runHooks(w, used, 'beforeCreate');
  if (root !== null) w.mappedLine(start, `$dom.append($shadow, ${root}());`);
  if (shared) {
    w.descentLine(em.top, 'call', start, adopted('created'));
  } else {
    const head = opening('created');
    if (head !== undefined) w.mappedLine(start, head);
    w.appendWriter(bodies.create);
  }
  w.mappedLine(start, '$a();');
  w.mappedLine(start, '$s();');
  runHooks(w, used, 'afterCreate');
  w.dedent();
  w.line('},');
  // Adopt → hook up. No `$a()`: the server already painted those values, so re-applying them would rewrite every text node
  // of the subtree with the string it already holds, inside the gesture that INP measures,
  // to change nothing. `h` adopts positions; the payload stays the authority on state.
  w.line('h: () => {');
  w.indent();
  // The server's DOM, nothing adopted yet; then adopted and hooked up.
  runHooks(w, used, 'beforeHydrate');
  if (shared) writeAdopt(w, bodies, () => w.descentLine(em.top, 'call', adopted('painted')));
  else {
    writeAdopt(w, bodies, () => {
      const head = opening('painted');
      if (head !== undefined) w.line(head);
      w.appendWriter(bodies.adopt);
    });
  }
  // What each value reads in the browser, so the first update writes only what it moves.
  if (records) w.line('$a(true);');
  w.line('$s();');
  runHooks(w, used, 'afterHydrate');
  w.dedent();
  w.line('},');
  // The update channel: reassign the positional bindings the payload CARRIES and re-apply.
  // No node is created, nothing is mounted and nothing is subscribed again — `u` is of
  // VALUE (BUG-12 §4.2). The payload may be sparse: handing over is delivering the whole
  // state, updating is saying what moved (BUG-18 §4.1).
  //
  // `$a()` is called ONCE, after every guard and not one per prop: with two props moving in
  // the same call there is no intermediate state anyone can observe.
  //
  // The pass itself is `$u` when the component subscribes to its own signals: one body, so
  // a value that moves by prop and a value that moves by signal cannot be applied
  // differently.
  const pass = renews ? '$u();' : renderPass(em.inPlace, reconcile);
  // And, after the pass, the bindings of a crossed node — but only when THAT prop is the one
  // that moved. A rebind tears listeners down and puts them back, so doing it on every
  // update would charge every prop of the component for a node that did not change.
  const moved = derived.length > 0 ? ' $in.set({});' : '';
  const rebound = rebinds ? ` ${rebindGuard(props, rebinding.names)}` : '';
  w.line(
    props.length > 0
      ? `u: ($p) => { ${updateGuards(props)}${moved} ${pass}${rebound} },`
      : `u: () => { ${pass} },`,
  );
  w.mappedLine(
    `r: () => { ${disposeHooks(used)}${releaseCalls(bodies.registries)}`,
    { list: [...em.nodes, '$shadow', ...(needsHost ? ['$host'] : [])], sep: ' = ' },
    ` = null;${rebinds ? ' $cd.forEach((d) => d());' : ''} $d.forEach((d) => d());${ownedTeardown(owns)} },`,
  );
  // Connected and disconnected: only for a `@code` that listens to either.
  connectHooks(w, used, ['onConnect', 'onDisconnect']);
  w.dedent();
  w.line('};');
  closeOwned(w, owns);
  w.dedent();
  w.line('}');
  w.dedent();
  w.line('});');
  // The emit's own diagnostics travel with `@code`'s: a binding that cannot be subscribed
  // (FUD0291) is as much a fact about this
  // file as a `@code` that does not parse, and the emit does not stop for any of them (§5).
  return {
    writer: w.settle(),
    linker,
    diagnostics: [...diagnostics, ...emitDiagnostics],
    // What the walk painted through the `fudic` Trusted Types policy needs from the CSP (SDD-84 §4.6).
    // And a template is parsed through it too (SDD-85 §4.7): a chunk with one needs the same name.
    needs: hookup.paintsHtml || !templates.empty ? TRUSTED_TYPES_NEEDS : [],
  };
}

/**
 * A `task` repaints the view (SDD-68 §3.1): the pass subscribes to what its accessors read —
 * `value()`, `state()`, `error()` and `progress()`. `pending()` moves only when `state()` does
 * and `message()` only when `error()` does; `error()` does not follow `state()`, because a
 * `queue` call that fails behind another stays `pending` and still writes its error, and
 * `progress()` moves on its own while the call is in flight (SDD-81 §3.4). Into `$d`, so the
 * subscription goes with the instance.
 */
export function watchTasks(tasks: readonly string[], hook: CodeWriter, usage: { subscribes: boolean }): void {
  for (const name of tasks) {
    hook.line(`$d.push($sub(() => (${name}.value(), ${name}.state(), ${name}.error(), ${name}.progress()), $u));`);
  }
  if (tasks.length > 0) usage.subscribes = true;
}

/**
 * The author's own statements as the factory runs them: the neutral zone's that run here and
 * `@client`'s, in the ORDER THEY WERE WRITTEN.
 *
 * Merged by offset and not written one zone after the other, because without regions the two
 * zones are one `@code` cut in two — what the markup reads, and the rest — and a cut statement
 * can read a client one while it is being built: `const found = task(search, () => ({ q:
 * texto() }))` is in the cut, `const texto = signal("")` is the browser's declaration, and the
 * task reads its `source` on creation. With regions the neutral zone is written first anyway,
 * so the order comes out as it always did.
 */
export function authorCode(
  neutral: readonly NeutralStatement[],
  body: readonly ClientStatement[],
  clientText: (statement: ClientStatement) => string,
): readonly MappedPart[] {
  const parts = [
    ...neutral
      .filter(runsHere)
      .map((s): MappedPart => ({ text: s.text, src: s.at, anchors: s.anchors })),
    ...body.map((s): MappedPart => ({ text: clientText(s), src: s.at, anchors: s.anchors })),
  ];
  return parts.toSorted((a, b) => a.src - b.src);
}

/** Whether a line of the neutral zone runs in the browser too. */
const runsHere = (s: Pick<NeutralStatement, 'hoisted' | 'provides' | 'half'>): boolean => !s.hoisted && !s.provides && s.half !== true;

/**
 * Whether the factory runs code its author wrote: a neutral line that runs here, or a
 * `@client` statement. Only then can it have created an `effect` or a `task` that has to
 * stop with the component (SDD-68 §4.6) — the rest of the factory creates neither.
 */
export function ownsCode(
  neutral: readonly Pick<NeutralStatement, 'hoisted' | 'provides' | 'half'>[],
  body: readonly unknown[],
): boolean {
  return body.length > 0 || neutral.some(runsHere);
}

/**
 * Open the owner the factory body runs inside (SDD-68 §3.5).
 *
 * The WHOLE body and not just the `@code`: the author's bindings are read by the handlers and
 * the blocks declared after them through lexical scope, so the code cannot be moved into a
 * closure of its own. What runs inside `owned` is only construction — `h`, `u` and `r` run
 * later, outside it — so what lands in the list is exactly what the `@code` created.
 */
export function openOwned(w: CodeWriter, owns: boolean): void {
  if (!owns) return;
  w.line('const [$ctl, $owns] = $owned(() => {');
  w.indent();
}

/** Close it. `r` reaches the list by name: see `ownedTeardown`. */
export function closeOwned(w: CodeWriter, owns: boolean): void {
  if (!owns) return;
  w.dedent();
  w.line('});');
  w.line('return $ctl;');
}

/**
 * What `r` runs AFTER `$d`: the teardown of what the `@code` created (SDD-68 §4.6).
 *
 * After, and that order is the point. `$d` holds the view's own subscriptions, and `r` has
 * already released the nodes by then; a teardown that writes a signal — a `task` cancelling, an
 * `effect` cleanup resetting a value — would otherwise run the pass over nodes that are gone.
 * With the subscriptions torn down first, nobody is listening when it writes.
 */
export function ownedTeardown(owns: boolean): string {
  return owns ? ' $owns.forEach((d) => d());' : '';
}

/**
 * The adoption of `h`. With blocks, inside `$painted`: a block walks the rows or the branch of
 * the values it reads, and the DOM it adopts is the server's, painted with every signal's
 * initial value — a write that came first (an `effect`, a hook, a store) would have it adopt
 * nodes that are not there. The hookup's repaint brings the view up to date afterwards.
 */
export function writeAdopt(
  w: CodeWriter,
  bodies: { readonly registries: readonly string[] },
  walk: () => void,
): void {
  const wrapped = bodies.registries.length > 0;
  if (wrapped) w.line('$painted(() => {').indent();
  walk();
  if (!wrapped) return;
  w.dedent();
  w.line('});');
}

/**
 * One repaint at hookup when what the view reads was written before it subscribed: its own
 * signals (`$written`), or the names it imports (`$writtenIf`, which asks the value). What `h`
 * recorded is what those values were before the write, not what the server painted: forgotten
 * first, so the repaint writes them all (finding 174).
 */
export function repaintIfWritten(
  hook: CodeWriter,
  reactive: readonly string[],
  imported: readonly string[],
  recorded: readonly number[],
): void {
  const asked = [
    ...(reactive.length > 0 ? [`$written(${reactive.join(', ')})`] : []),
    ...(imported.length > 0 ? [`$writtenIf(${imported.join(', ')})`] : []),
  ];
  if (asked.length === 0) return;
  const forget = recorded.length === 0 ? '' : `for (const $i of [${recorded.join(', ')}]) delete $w[$i]; `;
  hook.line(`if (${asked.join(' || ')}) { ${forget}$u(); }`);
}

/** Whether a prop can arrive with nothing in it: written with `?`, and with no default. */
/**
 * Whether nobody has to give the field of a control-component its control: the prop is optional, or
 * there is none. The field is the one its author names as the target of the bridge.
 */
function mayLackControl(plan: ControlPlan, props: readonly Prop[]): boolean {
  if (plan.field === null) return false;
  const nodes = [...plan.sites.values()].filter((site) => site.target.kind !== 'form').map((site) => site.node.trim());
  return nodes.every((node) => props.some((p) => localOf(p) === node && mayBeMissing(p)));
}

const mayBeMissing = (p: Prop): boolean => p.optional && p.def === undefined;

/** The hooks a `@code` registers, by kind: what decides which moments the controller runs. */
export function hooksUsed(hooks: readonly HookUse[]): ReadonlySet<HookKind> {
  return new Set(hooks.flatMap((h) => (h.topLevel ? [h.kind] : [])));
}

/**
 * The hook list of the instance and the host its hooks receive, at the top of the factory and
 * before the author's code, which registers into it. The host is kept apart because `r` releases
 * the names the controller reaches it by.
 */
export function openHooks(w: CodeWriter, used: ReadonlySet<HookKind>, host: string): void {
  if (used.size === 0) return;
  w.line('const $hk = $hooks();');
  w.line(`const $hh = ${host};`);
}

/** One moment of hydrating or creating, when the `@code` asked for it. */
export function runHooks(w: CodeWriter, used: ReadonlySet<HookKind>, kind: HookKind): void {
  if (used.has(kind)) w.line(`$hk.run(${JSON.stringify(kind)}, $hh);`);
}

/** What `r` runs FIRST: `onDispose`, then what `afterHydrate` / `afterCreate` returned. */
export function disposeHooks(used: ReadonlySet<HookKind>): string {
  const disposes = used.has('onDispose') || used.has('afterHydrate') || used.has('afterCreate');
  return disposes ? '$hk.dispose($hh); ' : '';
}

/** `on` / `off`, for a controller whose `@code` listens to `kinds`. */
export function connectHooks(w: CodeWriter, used: ReadonlySet<HookKind>, kinds: readonly HookKind[]): void {
  if (!kinds.some((k) => used.has(k))) return;
  w.line('on: () => $hk.on($hh),');
  w.line('off: () => $hk.off($hh),');
}

/** A writer's body as one line: `u` and `r` are single-line closures. */
export function lines(body: CodeWriter): string {
  return body
    .toString()
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join(' ');
}

/**
 * One private closure of the factory. An empty body is written as `() => {}` and not as a
 * block: a component that hooks up nothing, or has no value to apply, should not pay three
 * lines of chunk to say so.
 */
export function writeClosure(w: CodeWriter, name: string, body: CodeWriter, head?: string, params = ''): void {
  if (body.empty) {
    w.line(`const ${name} = () => {};`);
    return;
  }
  w.line(`const ${name} = (${params}) => {`);
  w.indent();
  if (head !== undefined) w.line(head);
  w.appendWriter(body);
  w.dedent();
  w.line('};');
}

/** The client chunk of one component: `static c($props)` plus its `define`. */
export function emitComponentClientModule(
  graph: ComponentGraph,
  comp: ResolvedComponent,
  options: EmitOptions = {},
): string {
  return buildComponentClientModule(graph, comp, options).writer.toString();
}

/** As `emitComponentClientModule`, plus the output↔source mappings and missing assets. */
export function emitComponentClientModuleMapped(
  graph: ComponentGraph,
  comp: ResolvedComponent,
  options: EmitOptions = {},
): EmitOutput {
  const { writer, linker, diagnostics, needs } = buildComponentClientModule(graph, comp, options);
  return {
    code: writer.toString(),
    mappings: writer.mappings(),
    missingAssets: linker.missing(),
    needs: needs,
    diagnostics,
  };
}
