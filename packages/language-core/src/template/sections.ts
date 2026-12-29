/**
 * Sections and slots (SDD-23 §4.4).
 *
 *     @section nav { … }  →  $section<$L0>('nav'); …children…
 *     <slot>              →  $slot();
 *
 * `$section<T extends string>(name: T)` is bound to the layout's `$Sections` union, but the name
 * is scaffold: a section the layout does not render is the compiler's `FUD0429`, a warning, and
 * the server completes the names after `@section ` from the layout's holes.
 */

import type {
  AttributeValuePart,
  ElementNode,
  HtmlContent,
  RenderDirectiveNode,
  RenderSectionNode,
  SectionNode,
  Span,
  StructuredDocument,
} from '@fudic/compiler';
import { isFormAssociated } from '@fudic/compiler';
import { LITERAL_NAME_CAPS } from '../caps.js';
import { slotsAlias } from './attrs.js';
import { nestedContent, templateContent } from '../imports.js';
import type { VirtualWriter } from '../writer.js';
import type { TemplateContext } from './context.js';

export function emitSection(ctx: TemplateContext, node: SectionNode): void {
  // Without a layout there is no union to check against. `string` accepts any name rather
  // than inventing an error the file cannot be responsible for: a route with no layout link
  // already has its own diagnostic, and piling a second one on every section would bury it.
  ctx.w.scaffold(`$section<${ctx.aliases.layout ?? 'string'}>(`, node.keywordSpan);
  // Scaffold: a section the layout does not render is `FUD0429`, a WARNING (decision 86), and the
  // checker saying it again as an error would contradict it. The names are completed by the
  // server, from the layout's holes.
  ctx.w.scaffold(`'${ctx.source.slice(node.nameSpan.start, node.nameSpan.end)}'`, node.nameSpan);
  ctx.w.scaffold(');\n');
  ctx.emit(node.children);
}

/**
 * `@RenderBody(slot: "x")` / `@RenderSection(nav, slot: "x")` → `$intoSlot<$S_parent>("x");`
 * (SDD-48).
 *
 * The `slot:` of a hole is the `slot=` of every root the route writes into it, so it is checked
 * the way a `slot=` is: against the slots of the component AROUND the hole. The literal is
 * copied whole, quotes included, as one stretch — the diagnostic must land on it and the
 * completion list is the point: asking inside `slot: "|"` is asking for the parent's slots.
 */
export function emitHoleSlot(ctx: TemplateContext, node: RenderDirectiveNode | RenderSectionNode): void {
  if (node.slot === undefined) return;
  const alias = slotsAlias(ctx);
  if (alias === undefined) return;
  ctx.w.scaffold(`$intoSlot<${alias}>(`, node.slot.span);
  ctx.w.projected(ctx.source.slice(node.slot.span.start, node.slot.span.end), node.slot.span, LITERAL_NAME_CAPS);
  ctx.w.scaffold(');\n');
}

/** `<slot>` — a marker inside the component. What its NAME means is `$Slots`, below. */
export function emitSlot(ctx: TemplateContext, at: SectionNode['span']): void {
  ctx.w.scaffold('$slot();\n', at);
}

/**
 * The slots a component declares, in source order, without duplicates (BUG-11 §4.3).
 *
 * Only a `<slot name="…">` counts. The default slot has no name to check anything against, so
 * a component with only a default slot declares nothing — which is what makes `slot=` on a
 * child of it an error, correctly.
 */
export function collectSlots(content: readonly HtmlContent[]): readonly NamedSlot[] {
  const found = new Map<string, NamedSlot>();
  walkSlots(content, found);
  return [...found.values()];
}

/** A `<slot name="meta">`, with the span of `meta` inside its quotes. */
export interface NamedSlot {
  readonly name: string;
  readonly span: Span;
}

function walkSlots(content: readonly HtmlContent[], out: Map<string, NamedSlot>): void {
  for (const node of content) {
    if (node.type !== 'element') {
      for (const nested of nestedContent(node)) walkSlots(nested, out);
      continue;
    }
    if (node.name === 'slot') {
      const named = nameOf(node);
      if (named !== undefined && !out.has(named.name)) out.set(named.name, named);
    }
    walkSlots(node.children, out);
  }
}

/**
 * The static `name` of a `<slot>`, or nothing.
 *
 * Static only, and on purpose: `name="@(x)"` is a slot whose identity is not known until it
 * runs, and putting it in a union of literals would be inventing a name the user did not write.
 */
function nameOf(element: ElementNode): NamedSlot | undefined {
  const attribute = element.attributes.find((a) => a.name === 'name');
  if (attribute === undefined) return undefined;

  // `value` is always an array — empty for `name` and for `name=""` (decision 44) — so an
  // empty or interpolated name simply yields nothing to declare.
  const only = attribute.value.length === 1 ? attribute.value[0] : undefined;
  if (only?.type !== 'attribute-text' || only.value === '') return undefined;

  return { name: only.value, span: only.span };
}

/**
 * The other half of the contract: what a component declares it can be filled with (BUG-11 §3.2).
 *
 *     <slot name="meta">  →  export type $Slots = 'meta';
 *
 * Each name is copied from its `<slot>`, so go-to-definition on a `slot=` in a consumer lands
 * on the very element that will host it — the same trick `$Sections` plays with its layout.
 *
 * `never` for everything else. A page, a route and a layout have no shadow root, so exporting
 * a slot union from one would invite a `slot=` against something that cannot host it.
 */
export function emitSlotsContract(w: VirtualWriter, doc: StructuredDocument): void {
  const slots = doc.type === 'component-document' ? collectSlots(templateContent(doc)) : [];
  if (slots.length === 0) {
    w.scaffold('export type $Slots = never;\n');
    return;
  }

  w.scaffold('export type $Slots = ');
  slots.forEach((slot, i) => {
    if (i > 0) w.scaffold(' | ');
    w.scaffold("'");
    w.copy(slot.span);
    w.scaffold("'");
  });
  w.scaffold(';\n');
}

/** A component marked `formassociated` says so, and its tag takes `name`, `form`, `disabled` and `readonly`. */
export function emitFormContract(w: VirtualWriter, doc: StructuredDocument): void {
  if (doc.type !== 'component-document' || doc.template === undefined || !isFormAssociated(doc.template)) return;
  w.scaffold('export declare const $formAttrs: $FormAttrs;\n');
}

/**
 * The other half of the contract: what a layout declares it renders (§3.2).
 *
 *     @RenderSection(nav)  →  export type $Sections = 'nav';
 *
 * Each name is copied from its `@RenderSection`, so go-to-definition on a section name in a
 * route lands on the directive in the layout that consumes it.
 *
 * `never` for everything else — a file that is not a layout renders no section, and a route
 * that names one against it must fail on the name (`TS2345`), not on the import.
 */
export function emitSectionsContract(
  w: VirtualWriter,
  doc: StructuredDocument,
): void {
  const names = doc.type === 'layout-document' ? doc.renderSections : [];
  if (names.length === 0) {
    w.scaffold('export type $Sections = never;\n');
    return;
  }

  w.scaffold('export type $Sections = ');
  names.forEach((section, i) => {
    if (i > 0) w.scaffold(' | ');
    w.scaffold("'");
    w.copy(section.nameSpan);
    w.scaffold("'");
  });
  w.scaffold(';\n');
}
