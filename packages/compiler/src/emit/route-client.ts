/**
 * The client chunk of a ROUTE (SDD-39 §3.4, §4.2, §4.3) — the half of a page that until now
 * did not exist.
 *
 * It is the component chunk with three differences and no fourth:
 *
 * - **no `c`.** A component can be born hot because its parent mounts it; a route always
 *   comes from the server, so there is no fabricate path and no `$m` to mount one.
 * - **`$root` is the `<body>`**, where a component receives its `shadowRoot`. There is no
 *   element of a route's own to adopt: fabricating one would be a custom element spending
 *   most of its life in `:not(:defined)`, and the only node the layout is obliged to write
 *   is the body (§4.2).
 * - **`$data`** takes a fixed slot ahead of the cells: what `load()` returned, trimmed to
 *   what this half actually reads (§4.8).
 *
 * Everything else is shared with the component branch, which is the point: the same markup
 * walk, the same blocks, the same hookup, the same cells. A route behaves like a component.
 */

import type { HtmlContent } from '../html/index.js';
import type { CspNeed } from '@fudic/config';
import { TRUSTED_TYPES_NEEDS } from '@fudic/dom';
import { CodeWriter } from './writer.js';
import { ClientMarkupEmitter, coreUsage, nodeIds, NOTHING_AHEAD, renderPass, type Tail } from './markup-client.js';
import { BlockEmitter, blockContext, newBodies, releaseCalls } from './block.js';
import { Templates, writeTemplates } from './template-html.js';
import { snippetRegions } from '../expand/index.js';
import { AssetLinker } from './assets.js';
import { codeOf, type ExtractedCode } from './oxc-code.js';
import { codeScope, hookupContext, templateDelegationJs } from './events.js';
import { planDelegation } from '../semantic/delegation.js';
import { graphValue } from './component-value.js';
import { planControls } from './controls.js';
import { NO_BOXES, rootContext } from './display.js';
import { childEmits, childTargets, entryCellSlots, entryReactiveScope, type CellSlot } from './state.js';
import { entryHalf, entryMoving, formAssociatedTags, isReactiveRoute, memberSources, refreshesData, viewLocals } from './level.js';
import { mayStayTags } from './page-level.js';
import {
  authorCode,
  cellNameAt,
  closeOwned,
  connectHooks,
  disposeHooks,
  hooksUsed,
  lines,
  openHooks,
  openOwned,
  ownedTeardown,
  ownsCode,
  repaintIfWritten,
  runHooks,
  watchTasks,
  writeAdopt,
  withCells,
  writeClosure,
} from './client.js';
import { layoutHooksOf } from './layout-code.js';
import { composePage, holeContent, holeSlot, type ComposeItem } from './compose.js';
import { inParts, LAYOUT_ANCHOR } from './markup.js';
import { styledTags, type EmitOptions, type EmitOutput } from './module.js';
import { projectAdoptOf } from './project-styles.js';
import { stampOption } from './source-locations.js';
import type { DocumentGraph } from './resolve.js';
import type { RouteDocument } from '../document/index.js';
import type { DataShape, Diagnostic } from '../types/index.js';
import { apiFields, apiForms, apiImports, dataShapeOf, loadImport } from './api-links.js';

/**
 * The three leading slots of a route's array: `$dom`, `$root` and `$data`. One more than a
 * component's, which is the whole of what `$data` costs anybody.
 */
const ROUTE_BASE = 3;

/** The name a cell arrives under, inside the `$` reserve of SDD-15 §4.7. */
const cellName = (cell: CellSlot): string => cellNameAt(cell, ROUTE_BASE);

/**
 * The cursor of one LAYOUT level, and the node one `enter` step held.
 *
 * Inside the `$` reserve of SDD-15 §4.7, and clear of every name the rest of the emit hands
 * out inside this same closure — `$k` is a construct's live-instance registry, `$q` its
 * branch selector, `$n` a node of the route's own walk.
 */
const layoutCursor = (depth: number): string => `$lc${depth}`;
const layoutNode = (id: number): string => `$lp${id}`;

/**
 * Walk one level of the composed page, writing the cursor steps into the adopt body and
 * handing every hole to the markup emitter (§4.3).
 *
 * The cursor is the level's, shared by the layout's steps and the route's own nodes: the
 * route's elements are siblings of the layout's, so a hole has to leave the cursor standing
 * where the route stopped. Crossing the layout is `nextElementSibling` and nothing else — not
 * one slice of its source reaches the output, which is what keeps the chunk's map at one
 * `sources` entry (§6.6).
 */
class ComposeWalker {
  readonly #adopt: CodeWriter;
  readonly #em: ClientMarkupEmitter;
  readonly #route: RouteDocument;
  readonly #graph: DocumentGraph;
  /**
   * The layout nodes `enter` held, declared at CLOSURE scope by the caller and only assigned
   * here. A construct placed straight in a hole has that node as its parent, and its branch
   * selector lives beside the blocks, outside `h`: a `const` scoped to the adopt body is a
   * name the selector cannot see.
   */
  readonly nodes: string[] = [];

  constructor(adopt: CodeWriter, em: ClientMarkupEmitter, graph: DocumentGraph) {
    this.#adopt = adopt;
    this.#em = em;
    this.#graph = graph;
    this.#route = graph.entry as RouteDocument;
  }

  level(items: readonly ComposeItem[], parent: string, depth: number): void {
    const cursor = layoutCursor(depth);
    // Always a cursor, and never a guard for an empty level: a level exists because it holds
    // a hole — that is what `enter` means — and the hole walks the route's elements with it.
    this.#adopt.line(`let ${cursor} = $dom.firstElementChild(${parent});`);
    items.forEach((item, i) => {
      // What the LAYOUT still has ahead of this point, which is what locates a trailing text
      // run of the route: with something after it the run is the cursor's previous sibling,
      // and only with nothing after it is it the last child of the parent.
      const ahead: Tail = i + 1 < items.length ? { element: true, any: true } : NOTHING_AHEAD;
      switch (item.kind) {
        case 'skip':
          this.#adopt.line(`${cursor} = $dom.nextElementSibling(${cursor});`);
          break;
        case 'anchor':
          // A construct of the layout wrote elements nobody counted (SDD-48): the cursor lands
          // on the first element after the anchor it left behind, found by its order among
          // the anchors of this level.
          this.#adopt.line(`${cursor} = null;`);
          this.#adopt.line(
            `for (let $a = $dom.firstChild(${parent}), $k = ${item.index}; $a !== null; $a = $dom.nextSibling($a)) {`,
          );
          this.#adopt.indent();
          this.#adopt.line(
            `if ($a.nodeType === 8 && $a.data === ${JSON.stringify(LAYOUT_ANCHOR)} && $k-- === 0) { ${cursor} = $dom.nextElementSibling($a); break; }`,
          );
          this.#adopt.dedent().line('}');
          break;
        case 'enter': {
          const node = layoutNode(this.nodes.length);
          this.nodes.push(node);
          this.#adopt.line(`${node} = ${cursor};`);
          this.#adopt.line(`${cursor} = $dom.nextElementSibling(${cursor});`);
          // Braces so the inner cursor is scoped, exactly as a component's own descent does.
          this.#adopt.line('{').indent();
          this.level(item.items, node, depth + 1);
          this.#adopt.dedent().line('}');
          break;
        }
        default:
          this.#em.emitHole(
            this.#content(item.hole),
            parent,
            cursor,
            ahead,
            holeSlot(this.#graph, item.hole),
          );
          break;
      }
    });
  }

  #content(hole: Parameters<typeof holeContent>[1]): readonly HtmlContent[] {
    return holeContent(this.#route, hole);
  }
}

function buildRouteClientModule(
  graph: DocumentGraph,
  options: EmitOptions,
): { writer: CodeWriter; linker: AssetLinker; diagnostics: readonly Diagnostic[]; needs: readonly CspNeed[] } | null {
  if (!isReactiveRoute(graph)) return null;
  const source = graph.entrySource;
  const half = entryHalf(graph)!;
  const { code, roots } = half;
  const linker = new AssetLinker(
    options.linkAssets ?? false,
    options.assetExists,
    options.assetUrl,
  );
  const cells = entryCellSlots(graph, half);
  // A call can refresh this route's `data` (SDD-68 §4.8): it is a name that moves, and the
  // chunk listens for the notice.
  const refreshes = refreshesData(graph);
  // The shape the page wrote `fud-data` with, when it wrote one: a chunk that never names `data`
  // was handed no block, and has nothing to read back (BUG-60 §3.2).
  const shape = code.dataAccess.kind === 'none' ? undefined : dataShapeOf(graph);
  // A route with `@await` is also handed the `later` fields its parts carried (SDD-70 §4.4).
  const awaits = inParts(graph.entry);

  const bodies = newBodies();
  const emitDiagnostics: Diagnostic[] = [];
  // Everything below is the component branch's, read from the entry instead of from a
  // `ResolvedComponent`. Where the two could answer differently, they do not: the same
  // functions, over the same graph.
  const scope = {
    childProps: (tag: string) => {
      const child = graph.components.get(tag);
      return child === undefined ? undefined : codeOf(child).props;
    },
    declared: childTargets(graph),
    emits: childEmits(graph),
    cellOf: (name: string): string | undefined => {
      const cell = cells.find((c) => c.name === name && c.kind === 'fn');
      return cell === undefined ? undefined : cellName(cell);
    },
    signals: entryReactiveScope(half),
    moving: entryMoving(code, refreshes),
    through: memberSources(code, source, roots, apiForms(graph)),
    mayStay: mayStayTags(graph, 'entry'),
    styled: styledTags(graph),
    projectAdopt: projectAdoptOf(options.projectStyles, options.styleChains),
    ...stampOption(options, graph.entryPath, graph.entryMap),
  };
  const delegation = planDelegation(
    source,
    roots,
    templateDelegationJs(code.template, codeScope(source, graph.entry.code)),
    graphValue(graph),
  );
  emitDiagnostics.push(...delegation.diagnostics);
  const hookup = hookupContext(
    code.template,
    emitDiagnostics,
    new Set<string>(), // a route has no props, so it receives no callback by cell
    planControls(source, roots, {
      isComponent: (t) => graph.components.has(t),
      isFormAssociated: (t) => formAssociatedTags(graph).has(t),
      field: apiFields(graph),
    }),
    new Set<string>(), // and no `control` node can have crossed into it
    delegation,
  );
  for (const table of delegation.tables) bodies.decls.line(`const ${table} = new WeakMap();`);
  const ids = nodeIds();
  const usage = coreUsage();
  const imported = [...new Set([...code.clientImports, ...apiForms(graph), ...viewLocals(code, source, roots)])];
  const watched = [...new Set([...imported, ...scope.through])];
  // A route has no `c` of its own, and no root template: only its blocks have one (SDD-85 §4.1).
  const templates = new Templates();
  const regions = snippetRegions(graph.entry);
  const ctx = blockContext(source, scope, linker, ids, usage, hookup, watched, templates, regions);
  // The same defaults the SERVER branch of a route starts from (`buildRouteModule` builds its
  // `MarkupEmitter` with no space, no container and no boxes): the two walks have to drop the
  // same whitespace nodes, or `h` adopts a tree that is one node out of step.
  const em = new ClientMarkupEmitter({
    source,
    regions,
    bodies,
    scope,
    linker,
    sink: new BlockEmitter(ctx, scope.moving),
    ids,
    usage,
    hookup,
    at: rootContext('collapse', 'unknown', NO_BOXES),
    records: true,
  });
  for (const cell of cells) {
    if (cell.kind === 'fn') bodies.hook.line(`${cellName(cell)}?.set(${cell.name});`);
  }
  em.planInPlace(roots);
  const walker = new ComposeWalker(bodies.adopt, em, graph);
  walker.level(composePage(graph), '$root', 0);
  const nodes = [...walker.nodes, ...em.nodes];

  const reactive = code.signals.flatMap((s) => (s.kind === 'signal' ? [s.name] : []));
  // With the forms of a linked `.fudapi`, which the `@code` used to import (SDD-60 §3.14).
  const renews =
    (reactive.length > 0 || watched.length > 0 || code.tasks.length > 0) && (em.writes > 0 || !bodies.update.empty);
  const reconcile = bodies.update.empty ? '' : ` ${lines(bodies.update)}`;
  if (renews) {
    // `||=`: a block of the walk may already have subscribed what it reads through an import.
    usage.subscribes ||= reactive.length > 0;
    usage.guarded = imported.length > 0;
    for (const name of reactive) bodies.hook.line(`$d.push($sub(${name}, $u));`);
    for (const name of imported) bodies.hook.line(`$d.push($subIf(${name}, $u));`);
    // And what is read THROUGH an imported name — `userForm.$valid()` (BUG-42 §4.3).
    if (em.watchImports(watched, bodies.hook)) usage.subscribes = true;
    watchTasks(code.tasks, bodies.hook, usage);
    // A write before these subscriptions reached nobody: one repaint (see the component's).
    repaintIfWritten(bodies.hook, reactive, imported, em.recorded);
  }
  // The new `data` replaces the old one and the pass re-applies every write that reads it, the
  // `@foreach` included, which reconciles by key. Torn down with the route.
  //
  // A signal sown from `data` is sown again first, from its own initial value read against the
  // new one (BUG-55 §2): the server wins over what the page added since the last `data`.
  const pass = renews ? '$u();' : renderPass(em.inPlace, reconcile);
  const resow = code.signals.flatMap((s) => (s.seeded === true ? [`${s.name}.set(${s.init}); `] : [])).join('');
  if (refreshes) bodies.hook.line(`$d.push($stale($load, ($next) => { data = $next; ${resow}${pass} }, $root));`);

  // The layout's hooks run in this chunk, before the route's: it hydrates the page they share.
  const layout = layoutHooksOf(graph.layouts, graph.entryPath);
  const used = new Set([...layout.kinds, ...hooksUsed(code.hooks)]);
  const owns = ownsCode(code.neutral, code.client.body) || layout.body.length > 0;
  const w = new CodeWriter();
  const channels = [
    ...(usage.subscribes ? ['subscribe as $sub'] : []),
    ...(usage.guarded ? ['subscribeIf as $subIf'] : []),
    ...(renews && reactive.length > 0 ? ['written as $written'] : []),
    ...(renews && imported.length > 0 ? ['writtenIf as $writtenIf'] : []),
    ...(bodies.registries.length > 0 ? ['painted as $painted'] : []),
    ...(usage.creates ? ['live as $live'] : []),
    ...(owns ? ['owned as $owned'] : []),
    ...(used.size > 0 ? ['hooks as $hooks'] : []),
    ...(refreshes ? ['onStaleData as $stale'] : []),
    ...(shape !== undefined ? ['unpackData as $unpackData'] : []),
  ];
  if (channels.length > 0) w.line(`import { ${channels.join(', ')} } from '@fudic/core';`);
  if (hookup.binds.size > 0) {
    w.line(`import { ${[...hookup.binds].sort().join(', ')} } from '@fudic/forms/dom';`);
  }
  writeImports(w, code, layout.imports);
  for (const line of linker.imports()) w.line(line);
  // The functions and forms of the `.fudapi` it links, from their modules, at module scope: the
  // `@code` and the template's handlers below both reach them by name (SDD-60 §3.14).
  for (const line of apiImports(graph)) w.line(line);
  if (refreshes) w.line(loadImport(graph)!);
  if (usage.selects) templates.createsSelect();
  if (usage.starts) templates.startsField();
  writeTemplates(w, templates);
  w.line('');
  // A default export and NOT a custom element: a route is not defined, not instantiated and
  // never fabricated hot. What the runtime holds is this function and the three entry points
  // it returns.
  //
  // A route with `@await` takes a second argument: the `later` fields, settled, as the blocks of
  // its parts carried them. Every other route is called the same way and never looks.
  w.line(`export default (${awaits ? '$props, $fields = {}' : '$props'}) => {`);
  w.indent();
  openOwned(w, owns);
  w.listLine('let ', { list: nodes, sep: ', ' }, ';');
  w.line('const $d = []; // teardowns');
  if (em.writes > 0) w.line('const $w = []; // last applied, per value write');
  if (em.writes > 0 && em.inPlace) w.line('const $x = []; // values, evaluated in place');
  w.line(declaration(cells));
  openHooks(w, used, '$root');
  // The host a `bus:` subscribes through and an `emit` dispatches from, materialized where
  // something reads it, as a component's is. A route has no host element: its `<body>` is the
  // node it holds, and what both ask of a host — its document, and a node that bubbles to
  // it — the `<body>` answers the same.
  if (code.emitCalls.length > 0 || hookup.hostUsed) w.line('const $host = $root;');
  writeBody(w, code, cells, refreshes, shape, awaits, layout.body);
  w.line('');
  w.appendWriter(bodies.decls);
  writeClosure(w, '$s', bodies.hook);
  const records = em.recorded.length > 0;
  writeClosure(w, '$a', records ? bodies.recording : bodies.apply, 'let $v;', records ? '$h' : '');
  if (renews) w.line(`const $u = () => { ${renderPass(em.inPlace, reconcile)} };`);
  w.line('');
  w.line('return {');
  w.indent();
  // Adopt → hook up, exactly as a component's `h`: the structure came from the server and
  // the payload stays the authority on state, so nothing is applied and nothing is mounted.
  w.line('h: () => {');
  w.indent();
  runHooks(w, used, 'beforeHydrate');
  writeAdopt(w, bodies, () => w.appendWriter(bodies.adopt));
  if (records) w.line('$a(true);');
  w.line('$s();');
  runHooks(w, used, 'afterHydrate');
  w.dedent();
  w.line('},');
  // A route declares no props, so `u` carries nothing positional: it is the pass itself, for
  // whoever holds a cell of this route and writes to it.
  //
  // And there is no `$cb` either, for a reason that is structural rather than an omission: a
  // rebind exists for a `control` whose NODE arrived as a prop (SDD-34 §4.6), and nobody
  // hands a route props. Every `control` a route writes is one it already holds.
  w.line(`u: () => { ${pass} },`);
  w.mappedLine(
    `r: () => { ${disposeHooks(used)}${releaseCalls(bodies.registries)}`,
    { list: [...nodes, '$root'], sep: ' = ' },
    ` = null; $d.forEach((d) => d());${ownedTeardown(owns)} },`,
  );
  // `onDispose` too: `off` is what tells the runtime to follow the page's `pagehide`.
  connectHooks(w, used, ['onConnect', 'onDisconnect', 'onDispose']);
  w.dedent();
  w.line('};');
  closeOwned(w, owns);
  w.dedent();
  w.line('};');
  return {
    writer: w.settle(),
    linker,
    diagnostics: [...code.diagnostics, ...emitDiagnostics],
    // What the walk painted through the `fudic` Trusted Types policy needs from the CSP (SDD-84 §4.6).
    needs: hookup.paintsHtml || !templates.empty ? TRUSTED_TYPES_NEEDS : [],
  };
}

/**
 * The positional intake: `$dom`, the `<body>`, the trimmed `data`, then one slot per cell.
 *
 * `let` and not `const`, for the reason a component's is: `r()` releases `$root` along with
 * the nodes, and handing over is delivering the whole state.
 */
function declaration(cells: readonly CellSlot[]): string {
  const slots = cells.map((c) => cellName(c));
  return `let [$dom, $root, $data${slots.map((n) => `, ${n}`).join('')}] = $props;`;
}

/**
 * The hoisted imports of both zones — an `import` is only legal at module scope — and then the
 * layout's, minus any the route already wrote word for word.
 */
function writeImports(w: CodeWriter, code: ExtractedCode, layout: readonly string[]): void {
  const written = new Set<string>();
  for (const statement of code.neutral) {
    if (statement.hoisted) {
      w.mappedLine({ text: statement.text, src: statement.at, anchors: statement.anchors });
      written.add(statement.text);
    }
  }
  for (const line of [...code.client.imports, ...layout]) {
    if (written.has(line)) continue;
    written.add(line);
    w.line(line);
  }
}

/**
 * The author's own code, in the order it was written: the neutral zone, which runs on both
 * sides, and `@client`, which runs only here — merged by offset (`authorCode`).
 *
 * `mappedLine` for both, because this is where a breakpoint set in the `.fud` has to land —
 * `withCells` splices within a line and never adds one, so line k still means line k.
 */
function writeBody(
  w: CodeWriter,
  code: ExtractedCode,
  cells: readonly CellSlot[],
  refreshes: boolean,
  shape: DataShape | undefined,
  awaits: boolean,
  layout: readonly string[],
): void {
  // `data`, under the name the author writes it by — the same one the render module's
  // `page(data, io)` binds, so a `@client` handler reads it by the name it was written with.
  // `let` when a call can refresh it: a handler reads the same variable, so it sees the new one.
  // Read back by its shape when the page wrote it by one (BUG-60 §3.2).
  const read = shape === undefined ? '$data' : `$unpackData(${JSON.stringify(shape)}, $data)`;
  // With `@await`, the `later` fields join it as they settled — `{ ok }` or `{ error }` — which is
  // what the server's `data` holds them as once awaited, and what each `@await` picks its block by.
  const intake = awaits ? `{ ...${read}, ...$fields }` : read;
  w.line(`${refreshes ? 'let' : 'const'} data = ${intake};`);
  // The layout's hooks, registered before the route's. Another file: no source map into this one.
  for (const line of layout) w.line(line);
  for (const part of authorCode(code.neutral, code.client.body, (s) => withCells(s, code.signals, cells, ROUTE_BASE))) {
    w.mappedLine(part);
  }
}

/** The client chunk of a route: its `@client` half, adopting the composed page from `<body>`. */
export function emitRouteClientModule(
  graph: DocumentGraph,
  options: EmitOptions = {},
): string | null {
  return buildRouteClientModule(graph, options)?.writer.toString() ?? null;
}

/** As `emitRouteClientModule`, plus the output↔source mappings and missing assets. */
export function emitRouteClientModuleMapped(
  graph: DocumentGraph,
  options: EmitOptions = {},
): EmitOutput | null {
  const built = buildRouteClientModule(graph, options);
  if (built === null) return null;
  return {
    code: built.writer.toString(),
    mappings: built.writer.mappings(),
    missingAssets: built.linker.missing(),
    needs: built.needs,
    diagnostics: built.diagnostics,
  };
}
