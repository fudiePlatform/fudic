/**
 * Who hydrates in ONE page, out of everybody who could.
 *
 * `hydratableTags` answers for a file, and a file is compiled alone: it cannot know who will hand
 * its component a prop that moves, so it takes every prop as one that does. That is right for its
 * chunk, which any page may load. It is wrong for a page: a dialog hands its button a label nobody
 * ever changes, and the button came up for it, with the spinner of its `@if (loading)` and the icon
 * of the spinner. Three chunks that had nothing to do.
 *
 * A page sees its whole graph, so here a prop moves only when somebody moves it: an owner that is up
 * hands it something of its own that moves. The rest is what the server painted, for good.
 *
 * The answer errs to the side of coming up. An expression counts as still only when everything it
 * reads is a prop nobody moves; one that calls a helper of the `@code`, or reads anything else the
 * file rule already took as moving, still moves.
 */

import type { ControlConstruct } from '../control/index.js';
import type { ElementNode, HtmlContent } from '../html/index.js';
import type { Span } from '../types/index.js';
import { classifyAttribute, spreadExpr } from '../binding/index.js';
import { apiForms } from './api-links.js';
import { readsMoving, spreadReadsMoving, valueReadsMember } from './attrs.js';
import { blocksOf, headerSpans, isLoop } from './constructs.js';
import {
  entryHalf,
  entryMoving,
  hydratableTags,
  inducedTags,
  isIntrinsicallyHydratable,
  isReactiveRoute,
  memberSources,
  movingNames,
  refreshesData,
  type EntryHalf,
} from './level.js';
import { codeOf, type ExtractedCode } from './oxc-code.js';
import { allComponents, componentOf, type ComponentGraph, type ResolvedComponent } from './resolve.js';
import { freeReferences } from './scope.js';

/** One owner of markup, as the rule reads it: a component that is up, or the route. */
interface Owner {
  readonly source: string;
  readonly roots: readonly HtmlContent[];
  readonly code: ExtractedCode;
  /** What the file rule takes as moving, its props included. */
  readonly moving: ReadonlySet<string>;
  readonly through: ReadonlySet<string>;
  /** Its props that nobody on the page moves. */
  readonly still: ReadonlySet<string>;
  /** Whether the browser may create an instance of it: then it creates what it renders. */
  readonly created: boolean;
}

/** Whether everything these fragments read is a prop that stays as the server painted it. */
const readsOnly = (owner: Owner, spans: readonly Span[]): boolean =>
  freeReferences(spans.map((at) => owner.code.template.ast(at))).every((name) => owner.still.has(name) || name === 'undefined');

/** Whether the browser may build a branch of `node` again: its header reads something that moves. */
const rebuilds = (owner: Owner, node: HtmlContent): boolean => {
  const construct = node as unknown as ControlConstruct;
  if (isLoop(construct) || construct.type === 'await') return true;
  const tests = blocksOf(node).flatMap((branch) => branch.test ?? []);
  return !readsOnly(owner, [...headerSpans(construct), ...tests]);
};

/** Every element of an owner's markup, saying of each whether the browser may create it. */
function hosts(owner: Owner, nodes: readonly HtmlContent[], created: boolean, visit: (el: ElementNode, created: boolean) => void): void {
  for (const node of nodes) {
    if (node.type === 'element') {
      visit(node as ElementNode, created);
      hosts(owner, (node as ElementNode).children, created, visit);
      continue;
    }
    const branches = blocksOf(node);
    if (branches.length === 0) continue;
    const inner = created || rebuilds(owner, node);
    for (const branch of branches) hosts(owner, branch.body, inner, visit);
  }
}

/** What a page knows of each tag while it is being worked out; every set only grows. */
class PageLevel {
  readonly up = new Set<string>();
  readonly #created = new Set<string>();
  /** The props somebody moves, as `tag prop`. */
  readonly #moved = new Set<string>();
  readonly #graph: ComponentGraph;

  constructor(graph: ComponentGraph) {
    this.#graph = graph;
  }

  get size(): number {
    return this.up.size + this.#created.size + this.#moved.size;
  }

  owner(comp: ResolvedComponent): Owner {
    const code = codeOf(comp);
    const roots = comp.doc.template?.children ?? [];
    return {
      source: comp.source,
      roots,
      code,
      moving: movingNames(comp),
      through: memberSources(code, comp.source, roots),
      still: new Set(
        code.props.flatMap((p) =>
          // A signal or a function crosses by reference: whoever holds it is told, with no update.
          p.rest === undefined && p.channel === undefined && !code.mutable.has(p.name) && !this.#moved.has(`${comp.tag} ${p.name}`)
            ? [p.name]
            : [],
        ),
      ),
      created: this.#created.has(comp.tag),
    };
  }

  /** What one owner does to the components it renders. */
  read(owner: Owner): void {
    hosts(owner, owner.roots, owner.created, (el, created) => {
      const child = componentOf(this.#graph, el.name);
      if (child === undefined) return;
      if (created) {
        this.up.add(child.tag);
        this.#created.add(child.tag);
      }
      const move = (names: readonly string[]): void => {
        this.up.add(child.tag);
        for (const name of names) this.#moved.add(`${child.tag} ${name}`);
      };
      const all = codeOf(child).props.map((p) => p.name);
      const ast = owner.code.template.ast;
      const spreads = el.attributes.flatMap((attr) => spreadExpr(attr) ?? []);
      if (spreadReadsMoving(el, ast, owner.moving) && !readsOnly(owner, spreads)) move(all);
      for (const attr of el.attributes) {
        const b = classifyAttribute(attr, owner.source).value;
        // The node a `control` binds is one its owner may change for another.
        if (b.type === 'control') move(all);
        if (b.type !== 'property') continue;
        const spans = b.value.flatMap((part) => (part.type === 'razor-expression' ? [part.expr] : []));
        const moves = readsMoving(b.value, ast, owner.moving) || valueReadsMember(b.value, owner.source, owner.through);
        if (moves && !readsOnly(owner, spans)) move([b.name]);
      }
    });
  }
}

/** The route as an owner: nobody hands it props, so nothing of it is still. */
const entryOwner = (graph: ComponentGraph, entry: EntryHalf): Owner => ({
  source: graph.entrySource,
  roots: entry.roots,
  code: entry.code,
  moving: entryMoving(entry.code, refreshesData(graph)),
  through: memberSources(entry.code, graph.entrySource, entry.roots, apiForms(graph)),
  still: new Set(),
  created: false,
});

/**
 * The tags of the graph of a page that hydrate in it: part of `hydratableTags`, never more.
 *
 * Seed: the ones that hydrate by what they are. Then, until nothing changes, each owner that is up
 * brings up the children it hands something that moves, and the ones the browser may create.
 */
export function pageHydratableTags(graph: ComponentGraph): ReadonlySet<string> {
  const could = hydratableTags(graph);
  const components = allComponents(graph);
  const page = new PageLevel(graph);
  for (const comp of components) if (isIntrinsicallyHydratable(comp)) page.up.add(comp.tag);
  const entry = isReactiveRoute(graph) ? entryHalf(graph) : undefined;
  let before = -1;
  while (page.size !== before) {
    before = page.size;
    if (entry !== undefined) {
      page.read(entryOwner(graph, entry));
    }
    for (const comp of components) if (page.up.has(comp.tag)) page.read(page.owner(comp));
  }
  return new Set([...could].filter((tag) => page.up.has(tag)));
}

/**
 * The components `owner` renders that a page may leave as they are painted: the ones it does not
 * bring up by itself, with nobody moving a prop of its own. What it hands them, it hands with care.
 */
export function mayStayTags(graph: ComponentGraph, owner: ResolvedComponent | 'entry'): ReadonlySet<string> {
  const page = new PageLevel(graph);
  page.read(owner === 'entry' ? entryOwner(graph, entryHalf(graph)!) : page.owner(owner));
  return new Set([...inducedTags(graph)].filter((tag) => !page.up.has(tag)));
}

/** The tags that could hydrate and in this page do not: what the server is told before it paints. */
export function stillTags(graph: ComponentGraph): readonly string[] {
  const up = pageHydratableTags(graph);
  return [...hydratableTags(graph)].filter((tag) => !up.has(tag)).toSorted();
}
