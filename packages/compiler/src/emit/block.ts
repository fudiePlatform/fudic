/**
 * Block render (SDD-30): the five control constructs, and `@await` (SDD-70), emitted as
 * FUNCTIONS.
 *
 * Flattened in line — the way SDD-15 left them — a construct has no identity: the node
 * variables of a `@foreach` are the component's, reassigned every turn, so only the last row
 * survives the loop, `r()` releases one reference for N rows, and a write inside the body
 * has nothing stable to be re-applied to. None of that is an oversight; all three follow
 * from a block not being anything.
 *
 * Here each block is `($parent, $anchor, …deps) => ({ key, c, h, m, s, u, move, r })`,
 * declared inside the factory closure so it reads `$dom` and the `@code { @client }` through
 * lexical scope and takes by parameter only what an update can bring it again. With that,
 * the three defects are gone by construction rather than by care.
 *
 * Two things are deliberately NOT in the DOM: a marker for where a block ends, and an index.
 * The anchor is the variable of the next node of the level, which the walk already knows
 * (§3.4), and identity is the author's `key` (§3.5).
 */

import type { AwaitNode, ControlConstruct } from '../control/index.js';
import { keyExpression } from '../control/index.js';
import type { Span } from '../types/index.js';
import { loopHeaderNames } from '../oxc/index.js';
import { CodeWriter, here, type MappedPart, type MergedPaths } from './writer.js';
import type { AssetLinker } from './assets.js';
import {
  awaitBranches,
  awaitedField,
  branchesOf,
  collectTemplateJs,
  isLoop,
  loopHead,
  refTargets,
  type Branch,
  type LoopNode,
} from './constructs.js';
import { assignedNames, freeReferences, type FragmentAst } from './scope.js';
import { newRebinding, type HookupContext } from './events.js';
import type { Templates } from './template-html.js';
import type { SnippetRegion } from '../expand/index.js';
import {
  ClientMarkupEmitter,
  type BlockSink,
  type BlockSite,
  type ClientBodies,
  type ClientScope,
  type CoreUsage,
  type NodeIds,
  type RootItem,
  renderPass,
} from './markup-client.js';

/** Everything a block needs that belongs to the FILE rather than to one construct. */
export interface BlockContext {
  readonly source: string;
  /** Where each `@render` of the file landed: its markup is one piece of a template. */
  readonly regions: readonly SnippetRegion[];
  readonly scope: ClientScope;
  readonly linker: AssetLinker;
  readonly ids: NodeIds;
  /** What the module ends up importing from `@fudic/core` — one record for the file. */
  readonly usage: CoreUsage;
  /**
   * The template's JS by span (§3.3), where a diagnostic of the emit lands, and whether
   * `$host` is read — the three facts every walk of this file shares, block or component.
   */
  readonly hookup: HookupContext;
  /**
   * The names the file imports (and the forms of its linked `.fudapi`): what a block watches a
   * member of, as the root does (`watchImports`), because the name itself is no source.
   */
  readonly imported: readonly string[];
  /** The module's templates: each block body adds its own (SDD-85 §4.1). */
  readonly templates: Templates;
  nextBlock(): number;
  nextConstruct(): number;
}

/** A fresh set of the bodies one closure — a factory or a block — fills. */
export function newBodies(): ClientBodies {
  return {
    create: new CodeWriter(),
    adopt: new CodeWriter(),
    texts: new CodeWriter(),
    made: new CodeWriter(),
    mount: new CodeWriter(),
    apply: new CodeWriter(),
    recording: new CodeWriter(),
    hook: new CodeWriter(),
    update: new CodeWriter(),
    decls: new CodeWriter(),
    registries: [],
  };
}

export function blockContext(
  source: string,
  scope: ClientScope,
  linker: AssetLinker,
  ids: NodeIds,
  usage: CoreUsage,
  hookup: HookupContext,
  imported: readonly string[],
  templates: Templates,
  regions: readonly SnippetRegion[],
): BlockContext {
  let blocks = 0;
  let constructs = 0;
  return {
    source,
    regions,
    scope,
    linker,
    ids,
    usage,
    hookup,
    imported,
    templates,
    nextBlock: () => blocks++,
    nextConstruct: () => constructs++,
  };
}

/** What one block instance is called and what it takes. */
interface BuiltBlock {
  /** `$bN` — the function declared in the enclosing closure. */
  readonly name: string;
  /** The dependency parameters, in order: the header's bindings first (§3.3). */
  readonly params: readonly string[];
  /**
   * What the PARENT passes for them, in the same order. The names themselves, except where the
   * construct makes the value a block declares: an `@await` hands its body the `data` it paints
   * with and its `@catch` the `Problem`, both under a name of the construct's own.
   */
  readonly args: readonly string[];
}

/**
 * The sink the markup walk hands every control construct to.
 *
 * One instance per SCOPE, not per file: a block's body is emitted by a sink of its own,
 * carrying the names its header declares, so a `@foreach` inside a `@foreach` knows that
 * the outer variable is something it must receive and the inner one something it declares.
 */
export class BlockEmitter implements BlockSink {
  readonly #ctx: BlockContext;
  /** Names in scope here whose value can change: props, mutable `@client`, and ancestors'. */
  readonly #changeable: ReadonlySet<string>;

  constructor(ctx: BlockContext, changeable: ReadonlySet<string>) {
    this.#ctx = ctx;
    this.#changeable = changeable;
  }

  /** Emit one construct; returns the name of its live-instance registry (§3.6). */
  construct(node: ControlConstruct, at: BlockSite): string {
    const id = this.#ctx.nextConstruct();
    const registry = `$k${id}`;
    const own = this.#headerBindings(node);
    const branches = node.type === 'await' ? awaitBranches(node) : branchesOf(node);
    // An `@empty` renders outside the loop: it sees none of what the header declares.
    const blocks = branches.map((branch) =>
      node.type === 'await'
        ? this.#build(node, branch, [this.#awaitBinding(node, branch)], [awaitArg(id)])
        : this.#build(node, branch, branch.kind === 'empty' ? [] : own),
    );

    at.bodies.registries.push(registry);
    at.bodies.decls.line(`let ${registry} = [];`);
    if (!isLoop(node)) at.bodies.decls.line(`let $x${id} = -1;`);
    for (const [i, branch] of branches.entries()) this.#declare(blocks[i]!, branch, node, at);

    const parent = at.level.dom;
    if (isLoop(node)) this.#loop(node, blocks[0]!, blocks[1], id, registry, parent, at);
    else this.#branching(node, branches, blocks, id, registry, parent, at);
    at.bodies.update.line(`$u${id}();`);
    return registry;
  }

  // ------------------------------------------------------------------
  // Dependencies (§3.3)
  // ------------------------------------------------------------------

  /**
   * What the header of a loop DECLARES, in the order the pattern writes it.
   *
   * `@while` declares nothing and that is legal (§3.5): its key comes from what the body
   * mutates. A `@foreach`/`@for` that declares nothing has no iteration to name, so its key
   * can only be a constant and its rows can never be told apart — `FUD0543`, which the semantic
   * pass reports for every loop; the emit only reads the names.
   */
  #headerBindings(node: ControlConstruct): readonly string[] {
    if (!isLoop(node)) return [];
    if (node.type === 'while') return [];
    const header = this.#ctx.hookup.template.ast(node.header.inner);
    return loopHeaderNames(Array.isArray(header) ? undefined : header, node.type);
  }

  /**
   * The parameters of one branch: what its body consumes, minus what it declares itself and
   * minus everything that cannot change value.
   *
   * The filter is what keeps the signature honest in both directions. It cannot fall short —
   * every name of the component that an update can bring again is kept — and it cannot
   * overreach into a name that does not exist here, which would make the CALL a
   * `ReferenceError` rather than a harmless extra argument.
   */
  #dependencies(branch: Branch, node: ControlConstruct, own: readonly string[]): readonly string[] {
    const spans: Span[] = [];
    // The block's own key belongs to the block: it is read in the scope of the body, and
    // the instance computes it from the very parameters this list decides.
    const key = isLoop(node) && branch.kind === 'loop' ? keyExpression(node) : undefined;
    if (key !== undefined) spans.push(key);
    collectTemplateJs(branch.body, (_kind, span) => spans.push(span));

    const asts: FragmentAst[] = spans.map((span) => this.#ctx.hookup.template.ast(span));
    const owned = new Set(own);
    // A name the body WRITES is not a dependency: it is shared state, and a parameter would
    // swallow the write. See `assignedNames` — it is what lets a `@{ … }` in the body of a
    // `@while` advance the cursor its own header reads.
    const written = new Set([...assignedNames(asts), ...refTargets(branch.body, this.#ctx.source)]);
    return freeReferences(asts).filter(
      (name) => !owned.has(name) && !written.has(name) && this.#changeable.has(name),
    );
  }

  // ------------------------------------------------------------------
  // The block function (§3.1, §3.2)
  // ------------------------------------------------------------------

  #build(node: ControlConstruct, branch: Branch, own: readonly string[], values = own): BuiltBlock {
    const deps = this.#dependencies(branch, node, own);
    return { name: `$b${this.#ctx.nextBlock()}`, params: [...own, ...deps], args: [...values, ...deps] };
  }

  /**
   * The one name a block of an `@await` declares (SDD-70 §4.4): `data` in its body, where the
   * field is already its value, and the `@catch`'s own name in the `@catch`, for the `Problem`.
   * The server binds the same two names around the same markup.
   */
  #awaitBinding(node: AwaitNode, branch: Branch): string {
    return branch.kind === 'await' ? 'data' : this.#slice(node.catch!.header.inner);
  }

  /** Write `const $bN = ($parent, $anchor, …) => {…};` into the enclosing closure. */
  #declare(block: BuiltBlock, branch: Branch, node: ControlConstruct, at: BlockSite): void {
    const bodies = newBodies();
    const inner = new BlockEmitter(this.#ctx, new Set([...this.#changeable, ...block.params]));
    const rebinding = newRebinding();
    const em = new ClientMarkupEmitter({
      source: this.#ctx.source,
      regions: this.#ctx.regions,
      bodies,
      scope: this.#ctx.scope,
      linker: this.#ctx.linker,
      sink: inner,
      ids: this.#ctx.ids,
      usage: this.#ctx.usage,
      hookup: this.#ctx.hookup,
      // The body inherits the level's context — a block is not a level of the DOM — with
      // its edges already narrowed to where the construct sits (BUG-21 §4.2.b).
      at: at.at,
      trackRoots: true,
      rebinding,
      // What the block's `u` reassigns moves with the row: a child fed from it is fed again
      // when the row really changed.
      params: new Set(block.params),
      // The body's roots are the hole's roots when the construct sits in one (SDD-48 §4.5).
      ...(at.slot === undefined ? {} : { slot: at.slot }),
      // Its template is parsed in the namespace of the level it sits in (SDD-85 §3.1).
      ns: at.ns,
    });
    em.planInPlace(branch.body);
    em.emitBlockBody(branch.body, '$c', at.tail, node.span.start, at.follow);
    // What `c` clones into its fragment: the walk decided before writing it whether there is one.
    const template = this.#ctx.templates.add(em.template, node.span.start);
    // What the body reads through an imported name — `@if (userForm.alias.pending())` in a row —
    // is watched by the instance itself, in its `$s`, and repaints it with the row it holds now:
    // the parent only repaints a block when a value of its own moves. A name the row declares,
    // or an ancestor's, is a local and not the import.
    const scoped = new Set([...this.#changeable, ...block.params]);
    const imports = this.#ctx.imported.filter((name) => !scoped.has(name));
    const watches = em.watchImports(imports, bodies.hook, '$rp');
    if (watches) this.#ctx.usage.subscribes = true;

    // The control of a prop may come after the block is up, or never: it is bound when it comes, and
    // again if it is another. The owner calls `u` on every pass, so what has not moved stays bound.
    const rebinds = !rebinding.calls.empty;
    if (rebinds) bodies.hook.line('$cb();').line('$d.push(() => $cd.forEach((d) => d()));');

    const w = at.bodies.decls;
    w.line(`const ${block.name} = (${['$parent', '$anchor', ...block.params].join(', ')}) => {`);
    w.indent();
    w.listLine('let ', { list: em.nodes, sep: ', ' }, ';');
    w.line('const $r = [];');
    w.line('const $d = []; // teardowns');
    if (em.writes > 0) w.line('const $w = []; // last applied, per value write');
    if (em.writes > 0 && em.inPlace) w.line('const $x = []; // values, evaluated in place');
    w.appendWriter(bodies.decls);
    // Neither is written when it would be empty: a body of static markup has no value to apply.
    if (!bodies.apply.empty) writeClosure(w, '$a', bodies.apply, 'let $v;');
    if (rebinds) {
      w.line('const $cd = []; // the control bindings, remade when the node moves');
      w.line('let $cn;');
      w.line('const $cb = () => {').indent();
      w.line(`const $x = [${[...rebinding.names].join(', ')}];`);
      w.line('if ($cn?.every(($v, $i) => $v === $x[$i])) return;');
      w.line('$cn = $x;');
      w.line('for (const $c of $cd) $c();');
      w.line('$cd.length = 0;');
      w.appendWriter(rebinding.calls);
      w.dedent().line('};');
    }
    if (!bodies.hook.empty) writeClosure(w, '$s', bodies.hook);
    const applies = !bodies.apply.empty;
    const pass = `${blockPass(applies, em.inPlace, updateCalls(bodies.update))}${rebinds ? ' $cb();' : ''}`;
    // The pass `u` runs, with the parameters as they stand: what a watched read calls.
    if (watches) w.line(`const $rp = () => { ${pass} };`);
    // The walk and the texts of the body, written once when both paths can share them.
    const paths = writeBlockPaths(w, bodies, em.fragment);
    w.line('return {');
    w.indent();
    // The block of an `@empty` has no row to be: no key, and the mark the reconciliation finds it by.
    if (branch.kind === 'empty') w.line('key: undefined,').line('z: true,');
    else w.line(`key: ${this.#keyOf(node)},`);
    // Clone, adopt the clone with every block closed — creating them as it reaches them — and
    // write every value once (SDD-85 §4.2). The nodes stay in the fragment until `m` places them.
    w.line('c: () => {');
    w.indent();
    if (em.fragment) w.mappedLine(here(node.span.start), `const $f = ${template!}();`);
    paths.create(here(node.span.start));
    if (applies) w.mappedLine(here(node.span.start), '$a();');
    w.dedent();
    w.line('},');
    // `h` never calls `$a()`: the server already painted those values, and rewriting them
    // inside the gesture INP measures is work that changes nothing (§4.5, BUG-12 §4.3).
    // The texts at the root of the body are `t`'s, found once the level it sits in is adopted:
    // backwards from the node that follows the block there, which is only known then (`marker.ts`).
    paths.adopt();
    // `m` can be handed the anchor again, because a block whose level is mounted LATER
    // cannot have read it while `c` ran: the variable of the node it inserts before is
    // assigned further down the same walk, and is still `undefined` at that point. The
    // argument is written back into `$anchor` rather than used locally, so a nested block
    // deferred to this very `m` lands in the right place too.
    w.line('m: ($ref = $anchor) => {');
    w.indent()
      .line('$anchor = $ref;')
      // In source order: `$r` holds the same nodes, but the texts join it as they are found.
      .line(`$dom.mount($parent, $r, $anchor, [${rootNodes(em.rootItems)}]);`)
      .appendWriter(bodies.mount)
      .dedent();
    w.line('},');
    w.line(bodies.hook.empty ? 's: () => {},' : 's: $s,');
    // `$moved` before the reassignment, and only when a child reads it: whether any parameter
    // really changed, by identity — the owner calls `u` on every pass, row moved or not.
    const params = block.params.join(', ');
    const moved = em.rowMoves ? `const $moved = [${params}].some(($x, $i) => $x !== $p[$i]); ` : '';
    w.line(
      block.params.length === 0
        ? `u: () => { ${pass} },`
        : `u: (...$p) => { ${moved}[${params}] = $p; ${pass} },`,
    );
    // Back to front, each root before the one that follows it: what every step needs as a
    // reference is where the piece it just placed BEGINS, which is what `move` returns.
    w.line(`move: ($ref) => $dom.move($parent, $r, $ref, [${em.rootItems.map((item) => (item.kind === 'node' ? item.name : item.registry)).join(', ')}]),`);
    w.line(`r: () => $dom.drop($r, $d, [${bodies.registries.join(', ')}]),`);
    w.dedent();
    w.line('};');
    w.dedent();
    w.line('};');
  }

  /**
   * The key expression of a loop, evaluated once per instance: it IS the identity (§3.5).
   *
   * A loop with no key —or with one the author has not finished writing, which carries
   * `FUD0541`— identifies every instance as `undefined`. That is a broken reconciliation and
   * it is meant to be: the diagnostic is the answer, and the chunk still has to be JS.
   */
  #keyOf(node: ControlConstruct): string {
    const expr = isLoop(node) ? keyExpression(node) : undefined;
    return expr === undefined ? 'undefined' : this.#slice(expr);
  }

  // ------------------------------------------------------------------
  // The parent side (§4.3)
  // ------------------------------------------------------------------

  #loop(
    node: LoopNode,
    block: BuiltBlock,
    empty: BuiltBlock | undefined,
    id: number,
    registry: string,
    parent: string,
    at: BlockSite,
  ): void {
    const head = loopHead(node, this.#ctx.source);
    const args = block.params.join(', ');
    // Always built with a `null` anchor: on the adopt path nothing is inserted, and on the
    // create path the anchor is either irrelevant (the block mounts in its turn) or not yet
    // assigned — which is why the deferred mount hands it over instead.
    const call = `const $i = ${block.name}(${parent}, null${args === '' ? '' : `, ${args}`});`;
    // The `@empty` block is one more instance in the SAME registry, alone when the loop did not
    // turn (SDD-61 §4.4.3): whoever moves or releases the construct's instances moves and
    // releases it too, as it does the live arm of an `@if`.
    const none = empty === undefined ? undefined : `if (${registry}.length === 0) { ${callOf(empty, parent, 'null')}`;

    // Created in its place — its header reads what the `@{ }`s before it left (SDD-51 §3.8) — and
    // mounted once the level around it is adopted, before the node it goes in front of.
    const create = at.bodies.create;
    create.mappedLine(here(node.span.start), `${head} {`).indent();
    create.mappedLine(here(node.span.start), call);
    create.mappedLine(here(node.span.start), '$i.c();');
    create.mappedLine(here(node.span.start), '$i.s();');
    create.mappedLine(here(node.span.start), `${registry}.push($i);`);
    create.dedent().mappedLine(here(node.span.start), '}');
    if (none !== undefined) create.mappedLine(here(node.span.start), `${none} $i.c(); $i.s(); ${registry}.push($i); }`);
    at.mount.mappedLine(here(node.span.start), `for (const $i of ${registry}) $i.m(${anchorOf(at)});`);

    const adopt = at.bodies.adopt;
    adopt.line(`${head} {`).indent();
    adopt.line(call);
    adopt.line(this.#adoptStep(at));
    adopt.line('$i.s();');
    adopt.line(`${registry}.push($i);`);
    adopt.dedent().line('}');
    if (none !== undefined) adopt.line(`${none} ${this.#adoptStep(at)} $i.s(); ${registry}.push($i); }`);

    this.#reconcile(node, block, empty, id, registry, parent, at);
  }

  /**
   * `$uN` — the three cases of §4.4, and no heuristic anywhere: the key says whether the row
   * is the same one. A hit is updated in place, a miss is built, and everything the new list
   * did not claim is retired.
   *
   * **Why the index is built by hand and not with `new Map(entries)`.** A duplicate key is
   * not a compile error — it depends on the data — so the behaviour is fixed instead: the
   * FIRST occurrence wins. Built from a list of pairs, a `Map` keeps the last, which is the
   * opposite rule; and, worse, the instance that loses the slot is then reachable from
   * nowhere, so nothing ever calls its `r()`. Its nodes and its disposers would stay behind
   * — the very leak §1 exists to close. The ones that lose the slot go straight to the
   * retire list, where the leftovers of the index join them.
   *
   * The reorder walks BACKWARDS, each block before the one that follows it, so the reference
   * every step needs is the node the previous step just placed. That is why `move` gives
   * back the FIRST node of a block, and why no marker has to exist in the DOM to find it.
   */
  #reconcile(
    node: LoopNode,
    block: BuiltBlock,
    empty: BuiltBlock | undefined,
    id: number,
    registry: string,
    parent: string,
    at: BlockSite,
  ): void {
    const args = block.params.join(', ');
    // Rows are built against the static anchor, a node of the level that never goes: it becomes
    // their `$anchor`, the end of their own level. Where they finally sit is the live one's.
    const anchor = anchorOf(at);
    const w = at.bodies.decls;
    w.line(`const $u${id} = () => {`);
    w.indent();
    w.line('const $prev = new Map();');
    w.line('const $gone = [];');
    if (empty !== undefined) w.line('let $z = null;');
    w.line(
      `for (const $i of ${registry}) { ${empty === undefined ? '' : 'if ($i.z) $z = $i; else '}if ($prev.has($i.key)) $gone.push($i); else $prev.set($i.key, $i); }`,
    );
    w.line('const $next = [];');
    w.line(`${loopHead(node, this.#ctx.source)} {`);
    w.indent();
    w.line(`const $ky = ${this.#keyOf(node)};`);
    w.line('const $hit = $prev.get($ky);');
    w.line(`if ($hit !== undefined) { $prev.delete($ky); $hit.u(${args}); $next.push($hit); }`);
    w.line(
      `else { const $i = ${block.name}(${parent}, ${anchor}${args === '' ? '' : `, ${args}`}); $i.c(); $i.m(); $i.s(); $next.push($i); }`,
    );
    w.dedent();
    w.line('}');
    w.line('for (const $i of $prev.values()) $gone.push($i);');
    if (empty !== undefined) {
      // Zero rows keep the `@empty` that is alive, updated in place, or build it; any row
      // retires it. Never both, and never a rebuild of the same block: no flicker.
      const eargs = empty.params.join(', ');
      w.line(
        `if ($next.length === 0) { if ($z !== null) { $z.u(${eargs}); $next.push($z); } else { ${callOf(empty, parent, anchor)} $i.c(); $i.m(); $i.s(); $next.push($i); } } else if ($z !== null) $gone.push($z);`,
      );
    }
    w.line('for (const $i of $gone) $i.r();');
    w.line(
      `for (let $j = $next.length - 1, $ref = ${liveAnchorOf(at)}; $j >= 0; $j -= 1) $ref = $next[$j].move($ref);`,
    );
    w.line(`${registry} = $next;`);
    w.dedent();
    w.line('};');
  }

  #branching(
    node: ControlConstruct,
    branches: readonly Branch[],
    blocks: readonly BuiltBlock[],
    id: number,
    registry: string,
    parent: string,
    at: BlockSite,
  ): void {
    const pick = `$q${id}`;
    const make = `$f${id}`;
    const w = at.bodies.decls;
    for (const line of this.#selector(node, branches, pick, id)) w.line(line);
    const arms = blocks.map(
      (block, i) =>
        `$x === ${i} ? ${block.name}(${parent}, $an${block.args.length === 0 ? '' : `, ${block.args.join(', ')}`})`,
    );
    w.line(`const ${make} = ($x, $an) => ${arms.join(' : ')} : null;`);

    const create = at.bodies.create;
    create.mappedLine(here(node.span.start), '{').indent();
    create.mappedLine(here(node.span.start), `const $q = ${pick}();`);
    create.mappedLine(here(node.span.start), `const $i = ${make}($q, null);`);
    this.#bornBranch(create, node, '$i.c();', registry);
    create.mappedLine(here(node.span.start), `$x${id} = $q;`);
    create.dedent().mappedLine(here(node.span.start), '}');
    at.mount.mappedLine(here(node.span.start), `for (const $i of ${registry}) $i.m(${anchorOf(at)});`);

    const adopt = at.bodies.adopt;
    adopt.line('{').indent();
    adopt.line(`const $q = ${pick}();`);
    adopt.line(`const $i = ${make}($q, null);`);
    this.#bornBranch(adopt, node, this.#adoptStep(at), registry);
    adopt.line(`$x${id} = $q;`);
    adopt.dedent().line('}');

    // Staying on a branch is an UPDATE of the instance that is alive; changing branch is a
    // teardown and a build. Two arms share neither nodes nor signature (§4.1), so which
    // arguments an update carries is a question of which arm is live — hence `$gN`.
    const feed = blocks.every((b) => b.args.length === 0)
      ? '($x, $i) => $i.u()'
      : `($x, $i) => { ${blocks
          .map((b, i) => `${i === 0 ? 'if' : 'else if'} ($x === ${i}) $i.u(${b.args.join(', ')});`)
          .join(' ')} }`;
    w.line(`const $g${id} = ${feed};`);
    w.line(`const $u${id} = () => {`);
    w.indent();
    w.line(`const $q = ${pick}();`);
    w.line(`if ($q === $x${id}) { for (const $i of ${registry}) $g${id}($q, $i); return; }`);
    w.line(`for (const $i of ${registry}) $i.r();`);
    w.line(`${registry} = [];`);
    w.line(`$x${id} = $q;`);
    w.line(`const $i = ${make}($q, ${anchorOf(at)});`);
    // Built against the static anchor (its `$anchor` outlives any block), placed by the live one.
    const place = at.liveAnchor === undefined ? '' : ` $i.move(${at.liveAnchor});`;
    w.line(`if ($i !== null) { $i.c(); $i.m();${place} $i.s(); ${registry}.push($i); }`);
    w.dedent();
    w.line('};');
  }

  /** The branch that is live, brought to life: the one step that differs between creating and adopting is alone in its line. */
  #bornBranch(out: CodeWriter, node: ControlConstruct, step: string, registry: string): void {
    const at = here(node.span.start);
    out.mappedLine(at, 'if ($i !== null) {').indent();
    out.mappedLine(at, step).mappedLine(at, '$i.s();').mappedLine(at, `${registry}.push($i);`);
    out.dedent().mappedLine(at, '}');
  }

  /**
   * Which branch is live now, as a closure the three bodies share. Writing the conditions
   * once is not brevity: `c`, `h` and `u` must agree on the branch, and three copies of an
   * expression are three chances to disagree.
   */
  #selector(node: ControlConstruct, branches: readonly Branch[], name: string, id: number): readonly string[] {
    if (node.type === 'await') return this.#awaitSelector(node, name, id);
    if (node.type === 'switch') {
      const cases = branches.map((branch, i) =>
        branch.test === undefined
          ? `default: return ${i};`
          : `case ${this.#slice(branch.test)}: return ${i};`,
      );
      return [
        `const ${name} = () => { switch (${this.#slice(node.header.inner)}) { ${cases.join(' ')} } return -1; };`,
      ];
    }
    const elseIndex = branches.findIndex((branch) => branch.kind === 'else');
    let expression = String(elseIndex);
    for (let i = branches.length - 1; i >= 0; i -= 1) {
      const branch = branches[i]!;
      if (branch.test === undefined) continue;
      expression = `${this.#slice(branch.test)} ? ${i} : ${expression}`;
    }
    return [`const ${name} = () => (${expression});`];
  }

  /**
   * Which block of an `@await` is live (SDD-70 §4.4): the body when the field came to `{ ok }`,
   * the `@catch` when it came to `{ error }`, and nothing when it has no value — or when the
   * failure has no `@catch` to paint, which is what the server painted for it too.
   *
   * The settled field arrived with the HTML, in the `fields` of its part, and the chunk took it
   * into its `data`: on hydration this picks the very block the server painted, and `h` adopts
   * it. A field that is a PROMISE is a new `data` still on its way: the live block stays as it
   * is, updated like any other, until the promise settles — then the construct runs its update
   * again and repaints. The promise resolves the way the server's does, to `{ ok }` or
   * `{ error }`, and never rejects. What it came to is kept by promise, so a pass that finds the
   * same one again neither waits twice nor subscribes twice.
   *
   * What the live block is handed is made once per settled value and per `data`, not per pass:
   * a fresh object on every pass would be a row that always moved, and every child fed from it
   * would be fed again.
   */
  #awaitSelector(node: AwaitNode, name: string, id: number): readonly string[] {
    const field = awaitedField(node, this.#ctx.source);
    // Not a `later` field (`FUD1320`): the server painted nothing, and neither does this.
    if (field === undefined) return [`const ${name} = () => -1;`];
    const [arg, seen, against, settled] = [awaitArg(id), `$as${id}`, `$ad${id}`, `$ap${id}`];
    const failed = node.catch === undefined ? -1 : 1;
    return [
      `let ${arg}, ${seen}, ${against};`,
      `const ${settled} = new WeakMap();`,
      `const ${name} = () => {`,
      `  let $s = data.${field};`,
      `  if (typeof $s?.then === 'function') {`,
      '    const $p = $s;',
      `    if (!${settled}.has($p)) { ${settled}.set($p, undefined); $p.then(($v) => { ${settled}.set($p, $v); $u${id}(); }); }`,
      `    $s = ${settled}.get($p);`,
      `    if ($s === undefined) return $x${id};`,
      '  }',
      '  if ($s === undefined) return -1;',
      `  if ($s !== ${seen} || data !== ${against}) { ${seen} = $s; ${against} = data; ${arg} = 'ok' in $s ? { ...data, ${field}: $s.ok } : $s.error; }`,
      `  return 'ok' in $s ? 0 : ${failed};`,
      '};',
    ];
  }

  /**
   * How the adopt path chains the cursor through a block (§4.3): the block takes the
   * level's cursor and gives back the advanced one. A level with no element at all has no
   * cursor variable, so the block is handed `null` — and every read inside it is guarded.
   */
  #adoptStep(at: BlockSite): string {
    const cursor = at.level.cursor;
    return cursor === null ? '$i.h(null);' : `${cursor} = $i.h(${cursor});`;
  }

  #slice(span: Span): string {
    return this.#ctx.source.slice(span.start, span.end);
  }
}

/** `const $i = $bN($parent, anchor, …params);` — one instance of `block`. */
function callOf(block: BuiltBlock, parent: string, anchor: string): string {
  return `const $i = ${block.name}(${[parent, anchor, ...block.args].join(', ')});`;
}

/** What the live block of `@await` number `id` is handed: `data` with the field, or the `Problem`. */
const awaitArg = (id: number): string => `$aw${id}`;

/** The anchor a block inserts before: the next node of its level, or the level's end (§3.4). */
function anchorOf(at: BlockSite): string {
  return at.anchor ?? at.level.end ?? 'null';
}

/** What an update inserts before: the live anchor when constructs follow, else the static one. */
function liveAnchorOf(at: BlockSite): string {
  return at.liveAnchor ?? anchorOf(at);
}

/** `$dom.remove` reaches this closure's own nodes; a nested block retires its own. */
export function releaseCalls(registries: readonly string[]): string {
  return registries.map((r) => `${r}.forEach(($i) => $i.r()); `).join('');
}

function updateCalls(update: CodeWriter): string {
  return update.empty ? '' : ` ${update.toString().trim().split('\n').join(' ')}`;
}

/** The block's own roots, in source order: what `m` places. */
function rootNodes(items: readonly RootItem[]): string {
  return items.flatMap((item) => (item.kind === 'node' ? [item.name] : [])).join(', ');
}

/** One pass over a block: its values and its constructs, in the order `renderPass` puts them. */
function blockPass(applies: boolean, inPlace: boolean, reconcile: string): string {
  return applies ? renderPass(inPlace, reconcile) : reconcile.trim();
}

/** How the two ways a block comes to life find its nodes: written by `c`, and by `h` and `t`. */
interface BlockPaths {
  create(at: MappedPart): void;
  adopt(): void;
}

/**
 * The walk of a body (`h`) and its texts (`t`). `c` clones the template and then does what both do,
 * over the clone, so each is one function of the block that `c` calls — unless the two cannot be
 * told apart line by line, and then `c` keeps a walk of its own.
 */
function writeBlockPaths(w: CodeWriter, bodies: ClientBodies, fragment: boolean): BlockPaths {
  const walk = fragment ? bodies.create.mergedWith(bodies.adopt, '$new') : null;
  const texts = fragment ? bodies.made.mergedWith(bodies.texts, '$new') : null;
  // A body with no text and no comment at its root finds nothing: it only says where it begins.
  const finds = bodies.made.toString().includes('$dom.');
  if (fragment && (finds || bodies.texts.toString().includes('$in'))) w.line('let $in = $parent;');
  const shared = (name: string, cursor: string, merged: MergedPaths): void => {
    w.line(`const ${name} = (${cursor}${merged.split ? ', $new' : ''}) => {`);
    w.indent().appendWriter(merged.writer).line(`return ${cursor};`).dedent();
    w.line('};');
  };
  if (walk !== null) shared('$go', '$c', walk);
  if (texts !== null) shared('$te', '$e', texts);
  const own = (name: string, cursor: string, body: CodeWriter): void => {
    w.line(`${name}: (${cursor}) => {`);
    w.indent().appendWriter(body).line(`return ${cursor};`).dedent();
    w.line('},');
  };
  return {
    create: (at) => {
      if (!fragment) {
        w.appendWriter(bodies.create);
        return;
      }
      if (finds) w.mappedLine(at, '$in = $f;');
      if (walk !== null) w.mappedLine(at, `$go($dom.firstElementChild($f)${walk.split ? ', true' : ''});`);
      else w.mappedLine(at, 'let $c = $dom.firstElementChild($f);').appendWriter(bodies.create);
      if (!finds) return;
      if (texts !== null) w.mappedLine(at, `$te(null${texts.split ? ', true' : ''});`);
      else w.mappedLine(at, 'let $e = null;').appendWriter(bodies.made);
    },
    adopt: () => {
      if (walk !== null) w.line('h: $go,');
      else own('h', '$c', bodies.adopt);
      if (texts !== null) w.line('t: $te,');
      else own('t', '$e', bodies.texts);
    },
  };
}

/** One private closure of a block. An empty body is `() => {}` and not three lines. */
function writeClosure(w: CodeWriter, name: string, body: CodeWriter, head?: string): void {
  if (body.empty) {
    w.line(`const ${name} = () => {};`);
    return;
  }
  w.line(`const ${name} = () => {`);
  w.indent();
  if (head !== undefined) w.line(head);
  w.appendWriter(body);
  w.dedent();
  w.line('};');
}

