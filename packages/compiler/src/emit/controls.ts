/**
 * The `control` bindings of ONE template, and the `error` / `summary` markers that speak for
 * them, resolved once and consumed by BOTH branches (SDD-34 §4.2, §4.3; BUG-41 §4.3; BUG-42 §4.2).
 *
 * It exists for the same reason `attrs.ts` exists: the server paints the markup and the client
 * adopts it, so the two must agree byte for byte about what an element becomes. Here that is
 * about the ATTRIBUTES the compiler adds — the marker's `id`, the `aria-describedby` that points
 * at it, a summary's `aria-live` and `tabindex`, the id of a field a summary links to —
 * and about what the server writes into a marker.
 *
 * **The compiler invents no element** (BUG-41 §5). The element that carries a message is the
 * author's, written with `error="@node"` or `summary="@node"` wherever the layout wants it; the
 * compiler only adds attributes to elements the author wrote.
 *
 * Facts that cannot be decided element by element, which is why this is a PLAN over the whole
 * template rather than a function called at each node:
 *
 * - **A radio group is N elements and one node** (decision 110). One `bindRadio` call carries
 *   the list, and every radio of the group points at the same marker.
 * - **`control` on a `role="radiogroup"` is the one of its radios**, in a loop or not: the group is
 *   bound, and each radio is painted by the server as the one chosen or not.
 * - **Every id the compiler writes has to be the same on both branches.** When the author wrote
 *   none it is derived from the node's own path, not from a counter — a counter would depend on
 *   the two walks visiting in exactly the same order.
 * - **Which element a marker describes is decided by `pairMarkers`**, the same function the
 *   semantic pass reports with, so a pair the analyzer accepted is exactly a pair emitted.
 * - **A summary with `fields` links to fields anywhere in the template**, and each of those
 *   without a marker of its own is described by its entry of the summary.
 */

import { FUD1005, FUD1006 } from '@fudic/diagnostics';
import type { ElementNode, HtmlContent } from '../html/index.js';
import type { Diagnostic } from '../types/index.js';
import {
  bridgeOf,
  classifyAttribute,
  controlTarget,
  FORM_SEND_NAME,
  isRadio,
  isRange,
  pairMarkers,
  staticId,
  targetOfTypes,
  type ControlTarget,
  type MarkerKind,
  type MarkerName,
} from '../binding/index.js';
import { acceptOf, limitsOf, type FieldOf } from './file-fields.js';
import { walkElements } from './level.js';

/** What one element with a `control` binding turns into, on both branches. */
export interface ControlSite {
  /** What the element makes of the binding (decision 109). */
  readonly target: ControlTarget;
  /** The form node, sliced from the source: `f.seo.canonical`. */
  readonly node: string;
  /** A radio of a bound `role="radiogroup"`, or the second of two sliders: what is wrong is not said on it. */
  readonly inGroup?: true;
  /** The group it is in, bound for all of them. */
  readonly around?: ElementNode;
  /** The author's marker for this node in the same block, or `null` when they wrote none. */
  readonly marker: ElementNode | null;
  /**
   * What `aria-describedby` points at — its marker, and the entries of the summaries with
   * `fields` that list it when it has no marker of its own — or `''` for nothing.
   */
  readonly describedBy: string;
  /**
   * Whether the compiler adds `novalidate`: a bound `<form>` whose author wrote none.
   *
   * `bindForm` validates on submit, and the browser's own constraint validation runs BEFORE the
   * submit event: left on, a field whose error is already known stops the submit with a native
   * bubble, and the form's validation never runs. One validator per form, the one the author
   * configured.
   */
  readonly noValidate: boolean;
  /**
   * The `accept` the compiler writes on a file input whose field has the rule `accept` and whose
   * author wrote no attribute (SDD-81 §3.7): the dialog of the system filters as the rule does.
   * Absent everywhere else.
   */
  readonly accept?: string;
  /**
   * On a component: what the rules of its field say to it, by the prop that takes it, as code. Only
   * the ones it declares and whose author did not write are given to it. Absent everywhere else.
   */
  readonly limits?: Readonly<Record<string, string>>;
  /**
   * The `@fudic/forms/dom` function THIS element calls, or `null` when it calls none.
   *
   * The name and the «does it call?» are one field and not two, and that is what keeps the
   * emitter from carrying a branch it can never take: a component tag crosses a reference
   * instead of calling (decision 112), and every radio but the last defers to the one that
   * carries the group.
   */
  readonly bind: string | null;
  /** The whole radio group, in document order, on the element that emits its call. */
  readonly group: readonly ElementNode[];
  /**
   * On a bound `<form>` with `form:="@save"`: the server function its valid submit calls, as
   * written (SDD-56 §3.5). Absent everywhere else.
   */
  readonly send?: string;
  /**
   * On a bound `<form>`: the map path → id of every field under it that has an id — the
   * author's static one, or the one the compiler writes for a summary with `fields`. What
   * `bindForm` hands the form, so `$issues()` links to its fields. Absent when none has one.
   */
  readonly fields?: Readonly<Record<string, string>>;
}

/** What one marker turns into, on both branches. */
export interface MarkerSite {
  /** The node it speaks for, sliced from the source. */
  readonly node: string;
  /** A value's error, a crossing's error, or a form's or a group's summary. */
  readonly kind: MarkerKind;
  /** Which attribute made it a marker. */
  readonly attr: MarkerName;
  /** Whether its author wrote what it says while there is no control. */
  readonly own: boolean;
  /** The id the bound element points at. */
  readonly id: string;
  /** Whether the compiler writes that id — false when the author wrote their own. */
  readonly writesId: boolean;
  /** Whether the compiler adds `aria-live="polite"`: a summary whose author wrote none. */
  readonly live: boolean;
  /**
   * The map path → id of the fields a summary with `fields` links to, or `null` for any other
   * marker. It is also what makes the compiler add `tabindex="-1"`: a failed submit sends the
   * focus to that summary.
   */
  readonly links: Readonly<Record<string, string>> | null;
  /**
   * The expression of the text the SERVER writes into an `error` marker: the error of a touched
   * control. `''` for a summary, whose list the server builds from `summaryEntriesOf`.
   */
  readonly text: string;
  /**
   * The call the marker makes by itself: `bindMessage` for the marker of a control that crosses
   * into a control-component, whose input the child binds (BUG-42 §4.9). `null` for any other.
   */
  readonly bind: 'bindMessage' | null;
}

/** Every `control` and every marker of a template, keyed by the element. */
export interface ControlPlan {
  readonly sites: ReadonlyMap<ElementNode, ControlSite>;
  readonly markers: ReadonlyMap<ElementNode, MarkerSite>;
  /**
   * The ids the compiler writes on elements of the author's that have none: a field a summary
   * links to (`fud-c-…`).
   */
  readonly ids: ReadonlyMap<ElementNode, string>;
  /** The elements that go with what the field holds, `data-shown`, `data-count` or `data-off-at`: the node of that field, and the field. */
  readonly shown: ReadonlyMap<ElementNode, { readonly node: string; readonly field: ElementNode }>;
  /** The id its author's `shadowrootreferencetarget` names on the root template, or `null`. */
  readonly field: string | null;
}

/** The id of the `error` marker of the field its author named as the target of the bridge. */
export function messageOfField(plan: ControlPlan): string | null {
  if (plan.field === null) return null;
  for (const [el, site] of plan.sites) {
    if (site.marker !== null && staticId(el) === plan.field) return plan.markers.get(site.marker)!.id;
  }
  return null;
}

/** A template with no form in it. */
export const EMPTY_CONTROLS: ControlPlan = { sites: new Map(), markers: new Map(), ids: new Map(), shown: new Map(), field: null };

/**
 * The id a marker gets when the author wrote none, derived from the form node's own path.
 *
 * **Derived and not counted**, because the two branches have to agree and a counter agrees
 * only as long as they walk in exactly the same order. The path is unique within the component
 * — one marker per node, `FUD0598` — so the id is too.
 *
 * Every character that is not a letter, a digit or an underscore becomes one dash — one for
 * one, never collapsed — so `f.title` and `f['title']` do not land on the same id.
 */
export function slotIdOf(prefix: string, node: string): string {
  return prefix + node.replace(/[^A-Za-z0-9_]/gu, '-');
}

/**
 * The id of a field's entry in a summary, as `@fudic/forms` derives it (`issueId`): the summary's
 * id and the path, with the dots of a nested path turned into dashes. The two sides of one
 * reference, so the rule is written in the same words on both.
 */
export function issueIdOf(summary: string, path: string): string {
  return `${summary}-${path.replaceAll('.', '-')}`;
}

/**
 * The node and the dot that reads it. One written as a bare name may be a prop nobody gave — a
 * control-component used without `control=` — and then there is nothing to read.
 */
export function askOf(node: string): string {
  return /^[\w$]+$/u.test(node.trim()) ? `${node}?.` : `${node}.`;
}

/** What the plan needs to know besides the markup. */
export interface PlanContext {
  /** Whether a tag is a declared component — graph knowledge, injected. */
  readonly isComponent: (tag: string) => boolean;
  /** Whether a component tag is a control-component. */
  readonly isFormAssociated: (tag: string) => boolean;
  /** The root `<template>` of the component, for its bridge; absent for a page. */
  readonly template?: ElementNode;
  /** The source of the type a prop declares; absent when nothing is known of the props. */
  readonly typeOf?: (prop: string) => string | undefined;
  /** The field a node names in a linked form (SDD-81 §3.7); absent when nothing is known. */
  readonly field?: FieldOf;
}

/** One element as the first pass sees it, before the radio groups are folded. */
interface Found {
  readonly el: ElementNode;
  readonly target: ControlTarget;
  readonly node: string;
}

/**
 * Resolve the `control` bindings and the markers of a template.
 *
 * An element the compiler cannot bind — `FUD0592`, a `submit` and the like — is simply absent from the
 * plan, and so is a marker `pairMarkers` rejected. Both were already reported by the semantic
 * pass, and the emit does not stop for them: it omits THAT binding and goes on.
 */
export function planControls(
  source: string,
  roots: readonly HtmlContent[],
  ctx: PlanContext,
): ControlPlan {
  const found: Found[] = [];
  walkElements(roots, (el) => {
    for (const attr of el.attributes) {
      const binding = classifyAttribute(attr, source).value;
      if (binding.type !== 'control') continue;
      const target = narrowed(el, controlTarget(el, ctx.isComponent(el.name)), source, ctx);
      if (target.kind === 'unsupported') continue;
      found.push({ el, target, node: source.slice(binding.value.expr.start, binding.value.expr.end) });
    }
  });

  const ids = new Map<ElementNode, string>();
  const bridge = ctx.template === undefined ? null : bridgeOf(ctx.template).bridge;

  const pairing = pairMarkers(source, roots, ctx.isComponent, ctx.isFormAssociated);
  const markers = new Map<ElementNode, MarkerSite>();
  /** The summary entries that describe each bound element with no marker of its own. */
  const entries = new Map<ElementNode, string[]>();
  for (const [el, marker] of pairing.markers) {
    const summary = marker.attr === 'summary';
    const id = marker.id ?? slotIdOf(summary ? 'fud-s-' : 'fud-e-', marker.node);
    let links: Record<string, string> | null = null;
    if (marker.fields) {
      links = {};
      const prefix = `${marker.node.trim()}.`;
      for (const one of found) {
        const node = one.node.trim();
        if (!node.startsWith(prefix)) continue;
        const path = node.slice(prefix.length);
        if (path in links) continue; // the first radio of a group is where its link lands
        const own = staticId(one.el);
        if (own === undefined) continue; // a dynamic id cannot be linked to
        const target = own ?? ids.get(one.el) ?? slotIdOf('fud-c-', node);
        if (own === null) ids.set(one.el, target);
        links[path] = target;
        if (!pairing.describedBy.has(one.el)) {
          const list = entries.get(one.el) ?? [];
          list.push(issueIdOf(id, path));
          entries.set(one.el, list);
        }
      }
    }
    markers.set(el, {
      node: marker.node,
      kind: marker.kind,
      attr: marker.attr,
      own: marker.own,
      id,
      writesId: marker.id === null,
      live: summary && !hasAttribute(el, 'aria-live'),
      links,
      // Touched, exactly as the client's effect asks: an untouched field is unfilled, not
      // wrong, and the two branches cannot disagree about that or the hydration would repaint.
      text: summary ? '' : `(${askOf(marker.node)}touched() ? ${marker.node}.message() : '')`,
      bind: marker.kind === 'crossing' ? 'bindMessage' : null,
    });
  }

  // A view that paints `$issues()` itself links to the fields too, so each one has an id to go to.
  for (const form of found) {
    if (form.target.kind !== 'form' || !paintsIssues(source, roots, form.node.trim())) continue;
    const seen = new Set<string>();
    for (const { el, node } of found) {
      const path = node.trim();
      if (!path.startsWith(`${form.node.trim()}.`) || seen.has(path)) continue;
      seen.add(path); // the first radio of a group is where its link lands
      if (staticId(el) === null && !ids.has(el)) ids.set(el, slotIdOf('fud-c-', path));
    }
  }

  // Radios first: the group decides who emits the call, and that is about the group rather
  // than about any one element in it.
  const radios = new Map<string, ElementNode[]>();
  for (const one of found) {
    if (!isRadio(one.el)) continue;
    const group = radios.get(one.node) ?? [];
    group.push(one.el);
    radios.set(one.node, group);
  }

  const sites = new Map<ElementNode, ControlSite>();
  for (const one of found) {
    const group = radios.get(one.node) ?? [];
    const last = group.length === 0 || group[group.length - 1] === one.el;
    const marker = pairing.describedBy.get(one.el) ?? null;
    const describedBy = marker === null ? (entries.get(one.el) ?? []) : [markers.get(marker)!.id];
    const send = one.target.kind === 'form' ? sendOf(one.el, source) : undefined;
    const fields = one.target.kind === 'form' ? fieldIdsOf(one.node, found, ids) : undefined;
    const isFile = one.target.kind === 'value' && one.target.bind === 'bindFile';
    const accept = isFile && ctx.field !== undefined ? acceptOf(one.el, one.node, ctx.field) : undefined;
    const limits = ctx.isComponent(one.el.name) ? limitsOf(one.node, ctx.field) : undefined;
    sites.set(one.el, {
      target: one.target,
      node: one.node,
      marker,
      // The author's own description first, a hint as a rule, and the error after it. Written
      // again whole because the attribute the compiler writes replaces the author's. With nothing
      // to add there is nothing to write, and theirs stays as it is.
      describedBy: describedBy.length === 0 ? '' : [...new Set([...describedByAuthor(one.el), ...describedBy])].join(' '),
      noValidate: one.target.kind === 'form' && !hasAttribute(one.el, 'novalidate'),
      // One call for the group, from its LAST element. Not the first, and that is a fact about
      // the client walk rather than a preference: the call names every radio's node variable,
      // and those variables only exist once the walk has been through them.
      bind: last ? bindOf(one.target) : null,
      group: group.length > 0 && last ? group : [],
      ...(send !== undefined ? { send } : {}),
      ...(fields !== undefined ? { fields } : {}),
      ...(accept !== undefined ? { accept } : {}),
      ...(limits !== undefined ? { limits } : {}),
    });
  }
  for (const { el, target, node } of found) {
    if (target.kind !== 'value' || !['bindRadioGroup', 'bindChoices', 'bindCells'].includes(target.bind)) continue;
    const many = target.bind !== 'bindRadioGroup';
    walkElements(el.children, (radio) => {
      if (!(many ? radio.name.toLowerCase() === 'input' : isRadio(radio)) || sites.has(radio)) return;
      const bind = { kind: 'value', bind: many ? target.bind : 'bindRadio' } as const;
      sites.set(radio, { target: bind, node, marker: null, describedBy: '', noValidate: false, bind: null, group: [], inGroup: true, around: el });
    });
  }
  // The other end of a stretch goes beside the one that is bound, and is painted with it.
  const ranges = found.filter(({ target }) => target.kind === 'value' && target.bind === 'bindRanges');
  if (ranges.length > 0) {
    walkElements(roots, (el) => {
      const one = ranges.find((range) => el.children.includes(range.el));
      const other = el.children.find((child) => child.type === 'element' && isRange(child) && !sites.has(child));
      if (one === undefined || other === undefined) return;
      sites.set(other as ElementNode, { target: one.target, node: one.node, marker: null, describedBy: '', noValidate: false, bind: null, group: [], inGroup: true });
    });
  }
  // Whose field it is there is no doubt of when there is only one.
  const shown = new Map<ElementNode, { readonly node: string; readonly field: ElementNode }>();
  const fields = found.filter(({ target }) => target.kind === 'value');
  const [only] = fields;
  if (only !== undefined && fields.every(({ node }) => node === only.node)) {
    walkElements(roots, (el) => {
      if (SHOWN.some((name) => hasAttribute(el, name))) shown.set(el, { node: only.node, field: only.el });
    });
  }
  return { sites, markers, ids, shown, field: bridge?.id ?? null };
}

/**
 * Whether a component shows what its field holds in a view of its own: its `data-choices` listens to
 * `@fudic:choices`. Its view is painted, and adopted, before the browser has the control.
 */
export function showsChoices(roots: readonly HtmlContent[], source: string): boolean {
  let found = false;
  walkElements(roots, (el) => {
    found ||= hasAttribute(el, 'data-choices') && el.attributes.some((attr) => {
      const b = classifyAttribute(attr, source).value;
      return b.type === 'event' && b.name === 'fudic:choices';
    });
  });
  return found;
}

/** The marks of an element that shows what a field says. */
export const SHOWN = ['data-shown', 'data-count', 'data-off-at'] as const;

/** Whether the template reads `form.$issues()`. */
function paintsIssues(source: string, roots: readonly HtmlContent[], form: string): boolean {
  return roots.some((root) => source.slice(root.span.start, root.span.end).includes(`${form}.$issues(`));
}

/** An `<input type=@t>` whose `t` is a prop of known types: the binding they all share, when they do. */
function narrowed(el: ElementNode, target: ControlTarget, source: string, ctx: PlanContext): ControlTarget {
  if (target.kind !== 'value' || target.dynamicType !== true) return target;
  const type = el.attributes.find((a) => typeof a.name === 'string' && a.name.toLowerCase() === 'type')!;
  const [only, ...more] = type.value;
  if (only?.type !== 'razor-expression' || more.length > 0) return target;
  return targetOfTypes(ctx.typeOf?.(source.slice(only.expr.start, only.expr.end).trim())) ?? target;
}

/**
 * The ids of the fields under the form `node`, by path: an id the element already has, and
 * nothing else — this map adds no attribute, it only reads the ones the markup will carry. The
 * first radio of a group is the one its path points at. `undefined` when no field has one.
 */
function fieldIdsOf(
  node: string,
  found: readonly Found[],
  ids: ReadonlyMap<ElementNode, string>,
): Readonly<Record<string, string>> | undefined {
  const prefix = `${node.trim()}.`;
  const out: Record<string, string> = {};
  for (const one of found) {
    const path = one.node.trim();
    if (!path.startsWith(prefix)) continue;
    const key = path.slice(prefix.length);
    if (key in out) continue;
    const id = staticId(one.el) ?? ids.get(one.el);
    if (typeof id === 'string') out[key] = id;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** The function `form:="@save"` names on this element, as written; absent without one. */
function sendOf(el: ElementNode, source: string): string | undefined {
  for (const attr of el.attributes) {
    const binding = classifyAttribute(attr, source).value;
    if (binding.type === 'form-send') return source.slice(binding.value.expr.start, binding.value.expr.end).trim();
  }
  return undefined;
}

/**
 * `form:=` that cannot send (SDD-56 §5): on an element that is not a `<form>` with `control=`
 * (`FUD1006`), or naming something that is not one of this file's server functions (`FUD1005`).
 * Neither stops the emit: the form still validates, it just sends nothing.
 */
export function formSendDiagnostics(
  source: string,
  roots: readonly HtmlContent[],
  fns: ReadonlySet<string>,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  walkElements(roots, (el) => {
    const bound = el.attributes.some((attr) => classifyAttribute(attr, source).value.type === 'control');
    for (const attr of el.attributes) {
      if (attr.name !== FORM_SEND_NAME) continue;
      // What the classification itself has to say — a value that is not one `@` expression —
      // is the `attribute-bindings` analyzer's to report.
      const binding = classifyAttribute(attr, source).value;
      if (binding.type !== 'form-send') continue;
      const name = source.slice(binding.value.expr.start, binding.value.expr.end).trim();
      if (el.name.toLowerCase() !== 'form' || !bound) out.push(FUD1006({ span: attr.span }));
      else if (!fns.has(name)) out.push(FUD1005({ span: binding.value.expr, name }));
    }
  });
  return out;
}

function hasAttribute(el: ElementNode, name: string): boolean {
  return el.attributes.some((a) => typeof a.name === 'string' && a.name.toLowerCase() === name);
}

/** The ids the author wrote as text in the `aria-describedby` of `el`. */
function describedByAuthor(el: ElementNode): readonly string[] {
  const attr = el.attributes.find((a) => typeof a.name === 'string' && a.name.toLowerCase() === 'aria-describedby');
  const text = (attr?.value ?? []).map((part) => (part.type === 'attribute-text' ? part.value : ' ')).join('');
  return text.split(/\s+/u).filter((id) => id !== '');
}

/**
 * The `@fudic/forms/dom` function a target calls, or `null` for one that calls none.
 *
 * A component tag is the `null`: what crosses there is the REFERENCE, as a prop
 * (decision 112), and the child binds it to its own `<input>` with these same rules. An
 * unsupported element never reaches here — it is not in the plan at all.
 */
function bindOf(target: ControlTarget): string | null {
  if (target.kind === 'value') return target.bind;
  if (target.kind === 'form') return 'bindForm';
  return target.kind === 'group' ? 'bindGroup' : null;
}
