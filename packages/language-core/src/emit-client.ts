/**
 * The client virtual file: imports, the `@code` and the projected template, in that order
 * (SDD-23 §4.1). Since SDD-60 it is the only TypeScript virtual of a `.fud`: the `@code` is
 * browser code, and what the server runs is declared in a `.fudapi`.
 *
 * The template is projected inside `function $tpl(): void { … }` rather than at top level,
 * because a function body is a scope: `const` declared in a `@foreach` header does not leak
 * into the module, and `return` and `break` cannot escape into it either.
 */

import type {
  AwaitNode,
  HtmlContent,
  OxcNode,
  RenderCallNode,
  Span,
  StructuredDocument,
  TextNode,
} from '@fudic/compiler';
import { visibleNames, collectTemplateJs, planDelegation, span, unwrapParens } from '@fudic/compiler';
import { busReceivers, emitBusReceivers } from './bus-receivers.js';
import { emitFormResults, formResults } from './form-results.js';
import { codeChunks } from './code.js';
import { emitDataDeclaration } from './data.js';
import { emitImports, emitSnippetImports, templateContent } from './imports.js';
import { emitRenderCall, emitSnippets } from './template/snippets.js';
import { clientFileName } from './paths.js';
import { emitServerImports } from './server-fns.js';
import { emitPropsProjection, type PropsCall } from './props.js';
import { emitElementBindings, emitHostBindings, emitShadowBindings } from './template/attrs.js';
import type { FragmentAst, TemplateContext } from './template/context.js';
import type { PipeSpan } from './template/pipes.js';
import { emitAwait, emitControl, emitInlineCode, type ControlLike } from './template/control.js';
import {
  emitHoleSlot,
  emitSection,
  emitSectionsContract,
  emitSlot,
  emitFormContract,
  emitSlotsContract,
} from './template/sections.js';
import { emitDanglingAt, emitInterpolation, emitRaw } from './template/text.js';
import type { FileRegistry, VirtualFile } from './types.js';
import { VirtualWriter } from './writer.js';

/** The single node of a fragment, past the parentheses the author wrote. */
const rootOf = (ast: FragmentAst | undefined): OxcNode | undefined =>
  ast === undefined || Array.isArray(ast) ? undefined : unwrapParens(ast as OxcNode);

/** Elements whose body belongs to another language, never to the TypeScript projection. */
const OPAQUE_ELEMENTS: ReadonlySet<string> = new Set(['style', 'script']);

/**
 * Emit `<name>.fud.ts`.
 *
 * `props` is passed in rather than computed here because finding it needs the JS AST, and
 * the golden rule allows Oxc exactly one invocation per file: the orchestrator (`emit.ts`)
 * owns that single batch and hands the result down.
 */
export function emitClientVirtual(
  source: string,
  fudPath: string,
  doc: StructuredDocument,
  registry: FileRegistry,
  props: PropsCall | undefined,
  template: TemplateJs = {},
): VirtualFile {
  const w = new VirtualWriter(source);
  const content = templateContent(doc);

  const aliases = emitImports(w, content, registry);
  const snippets = emitSnippetImports(w, doc, registry);
  const servers = registry.servers?.() ?? [];
  emitDataDeclaration(w, doc, fudPath, servers);
  emitServerImports(w, servers);

  emitCode(w, doc, props);
  emitSectionsContract(w, doc);
  emitSlotsContract(w, doc);
  emitFormContract(w, doc);

  // A page, a route and a layout have no shadow root of their own, so nothing at their top
  // level is inside a component: the host starts as nothing, and a `slot=` written there is
  // checked against `never`, which is what it fills.
  // Paired once for the whole file, by the very function the compiler's own emit pairs with:
  // an editor that types `$day` from a different reading than the build compiles is BUG-23
  // §2.8 again. Its diagnostics are not read here — the semantic pass is their channel.
  const delegation = planDelegation(
    source,
    content,
    {
    headerAst: (loop) => rootOf(template.ast?.(loop.header.inner)),
    valueAst: (expr) => rootOf(template.ast?.(expr.expr)),
    // The read spans are the compiler emit's business, not the projection's: this side reads
    // the NAMES and the loop header, never an offset inside the batch's buffer.
    spanOf: (node) => span(node.start, node.end),
    scope: doc.code === undefined ? new Set() : visibleNames(source, doc.code),
    },
    registry.fieldValue,
  );

  const ctx = hostContext(
    {
      source,
      w,
      aliases,
      snippets,
      reactives: template.reactives ?? new Set(),
      ast: template.ast,
      pipes: template.pipes,
      delegation,
    },
    undefined,
  );

  // The declarations BEFORE `$tpl`, at the top level: a consumer imports them, and a function
  // nested inside another is not exportable (SDD-29 §4.11).
  emitSnippets(ctx, doc);

  w.scaffold('function $tpl(): void {\n');
  // The component's own host wrapper, which `templateContent` leaves out because the walk
  // starts inside the `<template>` (BUG-32 T3). Its attributes and events are the file's as
  // much as the template's, and until now the editor had nothing to answer from over them.
  if (doc.type === 'component-document' && doc.host !== undefined) {
    emitHostBindings(ctx, doc.host);
  }
  // And its `<template>`'s events, which listen on the shadow root: the same `$on` the host's
  // go through, so the two places complete and check alike.
  if (doc.type === 'component-document' && doc.template !== undefined) {
    emitShadowBindings(ctx, doc.template);
  }
  // The shell's own elements, which `templateContent` steps inside of: a layout writes
  // `<html lang="@culture">`, and until these were projected that `@culture` was a stretch
  // the editor had no program behind — no completion, no hover, no error (BUG-44).
  if (doc.type === 'layout-document') {
    for (const shell of [doc.html, doc.head, doc.body]) emitElementBindings(ctx, shell);
  }
  emitContent(ctx, content);
  // Referencing `$tpl` keeps "declared but never read" quiet without exporting it: the
  // template is not part of anyone's contract.
  w.scaffold('}\n$tpl;\n');
  // After `$tpl` and at the top level, where `typeof` sees the `@code` and nothing else.
  const ast = template.ast;
  if (ast !== undefined) {
    emitBusReceivers(w, fudPath, busReceivers(source, doc, template.topLevel ?? new Set(), ast));
  }
  emitFormResults(w, formResults(source, doc, servers));
  emitEmittedNames(w, doc, template.emits);

  return w.build(clientFileName(fudPath), 'typescript');
}

/**
 * The names a component emits, registered for its tag (finding 10): a `@name` on that tag then
 * receives what was emitted, as a `bus:name` does, and is typed alike.
 *
 * ```ts
 * declare global { interface FudicEmits { 'site-choice': 'picked' | 'cleared'; } }
 * ```
 *
 * Nothing for a page, a layout or a route, which have no tag; nothing either when a name is not a
 * literal, the case the compiler does not pass the datum for.
 */
function emitEmittedNames(w: VirtualWriter, doc: StructuredDocument, emits: readonly string[] | null | undefined): void {
  if (doc.type !== 'component-document' || doc.host === undefined || emits == null || emits.length === 0) return;
  w.scaffold('declare global {\n  interface FudicEmits {\n');
  w.scaffold(`    ${JSON.stringify(doc.host.name)}: ${emits.map((name) => JSON.stringify(name)).join(' | ')};\n`);
  // `declare global` is only valid in a module, and a `@code` with no import is not one.
  w.scaffold('  }\n}\nexport {};\n');
}

/**
 * The `@code`, with the `props<T>()` declaration rewritten in place.
 *
 * Everything around that one statement is copied verbatim, so the rewrite costs the user
 * nothing: the chunk before it and the chunk after it keep their exact offsets.
 */
function emitCode(w: VirtualWriter, doc: StructuredDocument, props: PropsCall | undefined): void {
  let projected = false;

  for (const chunk of codeChunks(doc.code)) {
    const inChunk =
      props !== undefined &&
      props.declaration.start >= chunk.start &&
      props.declaration.end <= chunk.end;

    if (!inChunk) {
      w.copy(chunk);
      w.scaffold('\n');
      continue;
    }

    w.copy({ start: chunk.start, end: props.declaration.start });
    emitPropsProjection(w, props);
    w.copy({ start: props.declaration.end, end: chunk.end });
    w.scaffold('\n');
    projected = true;
  }

  // A component with no `props<T>()` still owes the other files a contract (§3.2).
  if (!projected) emitPropsProjection(w, undefined);
}

/**
 * Dispatch a list of children.
 *
 * Text, comments, doctype, CDATA and `@@` escapes project to nothing: they carry no
 * program. A Razor comment projects to nothing either (decision 37), leaving its span
 * unmapped — which is exactly what "the comment is not part of the program" means.
 */
function emitContent(ctx: TemplateContext, content: readonly HtmlContent[]): void {
  for (const node of content) {
    switch (node.type) {
      case 'element':
        emitElement(ctx, node);
        break;
      case 'razor-expression':
        emitInterpolation(ctx, node);
        break;
      case 'raw-expression':
        emitRaw(ctx, node.expr);
        break;
      case 'inline-code':
        emitInlineCode(ctx, node);
        break;
      // Text projects to nothing — except for the `@` the author has just pressed, which is
      // still a text node and is the one position in markup where the list is wanted.
      case 'text':
        emitDanglingAt(ctx, node as TextNode);
        break;
      case 'section':
        emitSection(ctx, node as Parameters<typeof emitSection>[1]);
        break;
      case 'render-body':
      case 'render-section':
        emitHoleSlot(ctx, node as Parameters<typeof emitHoleSlot>[1]);
        break;
      case 'if':
      case 'foreach':
      case 'for':
      case 'while':
      case 'switch':
        emitControl(ctx, node as ControlLike);
        break;
      case 'await':
        emitAwait(ctx, node as unknown as AwaitNode);
        break;
      case 'render':
        emitRenderCall(ctx, node as unknown as RenderCallNode);
        break;
      // A `@snippet` is projected at the TOP level of the file, by `emitSnippets`, so the
      // walk steps over it here: projecting it twice would declare one function twice.
      case 'snippet':
        break;
      default:
        break;
    }
  }
}

function emitElement(ctx: TemplateContext, el: Extract<HtmlContent, { type: 'element' }>): void {
  if (el.name === 'slot') {
    emitSlot(ctx, el.span);
    return;
  }
  // `<style>` goes to its own CSS virtual and `<script>` is opaque (decision 43): projecting
  // either into TypeScript would report CSS syntax as type errors.
  if (OPAQUE_ELEMENTS.has(el.name)) return;

  // The element's own attributes are checked with the host ABOVE it — its `slot=` names a
  // slot of its parent — and its children are projected with this element as their host,
  // which is only a host at all when it is a component (decision 41).
  emitElementBindings(ctx, el);
  emitContent(hostContext(ctx, el.name.includes('-') ? el.name : undefined), el.children);
}

/**
 * What the template projectors need beyond the document, when someone else parsed the JS.
 *
 * Both halves are optional and both degrade to «say nothing new»: with no reactives a value
 * crosses as written, and with no AST a handler is copied as written. That is what the
 * projection did before BUG-23, so a caller that hands over neither gets exactly the old
 * behaviour rather than a wrong one.
 */
export interface TemplateJs {
  /** `signal(...)` / `computed(...)` names of this file, from `reactiveNames`. */
  readonly reactives?: ReadonlySet<string>;
  /** The names the `@code` declares at its top level, props aside: who may register on the bus. */
  readonly topLevel?: ReadonlySet<string>;
  /**
   * The names the `@code` emits, or `null` when one is not a literal: what a component registers
   * in `FudicEmits` for its tag (finding 10).
   */
  readonly emits?: readonly string[] | null;
  /** The AST registered at a source span — the attribute values included. */
  readonly ast?: (at: Span) => FragmentAst | undefined;
  /** The pipes of the view expression at a source span (SDD-58 §4.11). */
  readonly pipes?: (at: Span) => readonly PipeSpan[];
}

/**
 * The context for the children of one host.
 *
 * A new object per host rather than a mutable field: the recursion hook is a closure over the
 * context it belongs to, so a `@foreach` inside `<app-card>` re-enters with the card still as
 * its host — which is what makes a `slot=` written three constructs deep still check against
 * the component it will actually be placed in.
 */
function hostContext(
  base: Omit<TemplateContext, 'host' | 'emit' | 'emitUnhosted' | 'fragmentsOf'>,
  host: string | undefined | null,
): TemplateContext {
  const ctx: TemplateContext = {
    ...base,
    host,
    emit: (nodes) => emitContent(ctx, nodes),
    emitUnhosted: (nodes) => emitContent(hostContext(base, null), nodes),
    fragmentsOf: (nodes) => {
      const out: FragmentAst[] = [];
      // The one walk that says which JS a run of markup holds — the same one the batch
      // registered from, so every span it names has an AST waiting.
      collectTemplateJs(nodes, (_kind: unknown, at: Span) => {
        const ast = base.ast?.(at);
        if (ast !== undefined) out.push(ast);
      });
      return out;
    },
  };
  return ctx;
}
