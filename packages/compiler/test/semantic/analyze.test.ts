/**
 * SDD-12 acceptance criteria (§7): the semantic pass and its analyzers.
 *
 * Inputs are parsed with the REAL SDD-05 parser wired to the REAL SDD-06 control parser and
 * SDD-08 `@code` parser, then structured (SDD-10) and batched through Oxc (SDD-11) exactly as
 * the future pipeline will — so each analyzer runs over an authentic tree + AST, not a forgery.
 * `buildInput` plays the pipeline role (fragment collection is SDD-11 §7 / out of SDD-12).
 */

import { describe, expect, it } from 'vitest';
import { parseDocument, type AtConstructParser } from '../../src/html/index.js';
import { parseControl } from '../../src/control/index.js';
import { parseCodeBlock } from '../../src/code/index.js';
import { structureDocument } from '../../src/document/index.js';
import { JsBatch, type FragmentId } from '../../src/oxc/index.js';
import type { Node, Diagnostic } from '../../src/types/index.js';
import {
  analyze,
  ANALYZERS,
  walk,
  documentRoots,
  documentCode,
  type SemanticInput,
  type ComponentRegistry,
} from '../../src/semantic/index.js';

const constructs: AtConstructParser = { parseControl, parseCodeBlock };

const NO_COMPONENTS: ComponentRegistry = { has: () => false };

/** Assemble the SemanticInput the way the pipeline will: parse → structure → batch fragments. */
function buildInput(source: string, components: ComponentRegistry = NO_COMPONENTS): SemanticInput {
  const html = parseDocument(source, { atConstructs: constructs }).value;
  const document = structureDocument(source, html).value;

  const batch = new JsBatch(source);
  const ids = new Map<Node, FragmentId>();
  walk(documentRoots(document), {
    interpolation(expr) {
      ids.set(expr, batch.add('expression', expr.expr));
    },
  });
  const code = documentCode(document);
  if (code) {
    for (const part of code.parts) {
      if (part.type === 'neutral-js') ids.set(part, batch.add('module-statements', part.js));
    }
  }
  const js = batch.parse().value;

  return { source, document, js, fragmentId: (node) => ids.get(node), components };
}

function codes(source: string, components?: ComponentRegistry): readonly string[] {
  const input = components ? buildInput(source, components) : buildInput(source);
  return analyze(input).diagnostics.map((d) => d.code);
}

function diags(source: string, components?: ComponentRegistry): readonly Diagnostic[] {
  const input = components ? buildInput(source, components) : buildInput(source);
  return analyze(input).diagnostics;
}

/** Wrap shadow content in a minimal valid component (DSD host wrapper, decision 75). */
function component(inner: string): string {
  return `<app-test><template shadowrootmode="open">${inner}</template></app-test>`;
}

/** Prefix a `@code` block (before the host, per SDD-10's link→code→head→host order). */
function withCode(code: string, inner = ''): string {
  return `${code}${component(inner)}`;
}

describe('analyze — runner', () => {
  it('exposes every analyzer and returns an empty model (§3, crit. #8)', () => {
    // 7 of SDD-12 + layout-load (SDD-21) + reserved-attributes (SDD-15 §3.1)
    // + event-handler-shape (BUG-23 §2.4: FUD0291 stops being the emit's alone)
    // + the five `control` rules of SDD-34 (FUD0591–FUD0595)
    // + delegation (SDD-37: the eight of FUD0660–FUD0667, over the AST alone)
    // + script-body (decision 129: FUD0161, the body the emit was dropping in silence)
    // + host-bindings (BUG-32: FUD0720, a `class:` on the identity tag)
    // + error-marker (BUG-41: FUD0597–FUD0599, an `error` the emit can wire)
    // + layout-body (BUG-44: FUD0704–FUD0705, what a layout's <body> may hold)
    // − component-props and slot-name (SDD-35: FUD0197–FUD0199 retired, TypeScript says them)
    // + view-expressions, view-statements, view-identifiers, native-event-attributes (SDD-51)
    // + view-attributes, snippet-recursion (SDD-51 §3.8)
    // + raw-only-child (decision 18: FUD0990), spread-target (props-spec §5: FUD0992)
    // + translations (SDD-58: FUD1020–FUD1021)
    // + view-rest, view-control (SDD-61: FUD1147, FUD1148)
    // + server-cut (SDD-61: FUD1150, the server cut of `@code`)
    // + await (SDD-70: FUD1320–FUD1322)
    // + event-in-loop, right after delegation (SDD-72: FUD1380)
    // + attribute-bindings, first: what the classification says, said once (SDD-62)
    // + jsx-text, last (SDD-62: FUD1162)
    // − primitive-interpolation and snippet-recursion (SDD-62: FUD0195 and FUD0914 retired;
    //   FUD1143 and FUD0835 say those facts)
    // + loop-bindings (SDD-62: FUD0543 for every loop), data-without-load (SDD-62: FUD0621)
    // + baseline-html and baseline-css, before jsx-text (SDD-83: FUD1524 of the markup and the <style>)
    // + lifecycle, after layout-body (SDD-86: FUD1560–FUD1563, where a hook may be written)
    expect(ANALYZERS).toHaveLength(36);
    expect(ANALYZERS[0]?.name).toBe('attribute-bindings');
    expect(ANALYZERS.at(-1)?.name).toBe('jsx-text');
    const names = ANALYZERS.map((a) => a.name);
    expect(names.indexOf('event-in-loop')).toBe(names.indexOf('delegation') + 1);
    const { value } = analyze(buildInput(component('<p>hi</p>')));
    expect(value).toEqual({});
    expect('strategies' in value).toBe(false); // decisions 63–65 retired: no hydration strategy
  });
});

describe('duplicate-attributes (§7 crit. #2)', () => {
  it('flags the second of two same-named attributes', () => {
    const only = diags(component('<div class="a" class="b"></div>')).filter((d) => d.code === 'FUD0190');
    expect(only).toHaveLength(1);
    // Blamed on the SECOND `class`, not the first.
    const source = component('<div class="a" class="b"></div>');
    expect(source.slice(only[0]!.span.start, only[0]!.span.end)).toBe('class="b"');
  });

  it('does not flag distinct names, and skips expression names (`bus:(expr)`)', () => {
    expect(codes(component('<div class="a" id="b"></div>'))).not.toContain('FUD0190');
    // The `bus:(expr)` name is a RazorExpression, not statically comparable → skipped.
    expect(codes(component('<div bus:(evt)="@h" class="a" class="b"></div>')).filter((c) => c === 'FUD0190')).toHaveLength(1);
  });
});

describe('ref-in-loop (§7 crit. #3)', () => {
  it('flags a ref inside @foreach/@for/@while, not outside', () => {
    expect(codes(component('@foreach (const x of xs) { <input ref="@r"> }'))).toContain('FUD0192');
    expect(codes(component('@for (let i = 0; i < n; i++) { <input ref="@r"> }'))).toContain('FUD0192');
    expect(codes(component('@while (go) { <input ref="@r"> }'))).toContain('FUD0192');
    expect(codes(component('<input ref="@r">'))).not.toContain('FUD0192');
  });

  it('does not treat @if/@switch as loops', () => {
    expect(codes(component('@if (a) { <input ref="@r"> } else { <input ref="@s"> }'))).not.toContain('FUD0192');
    expect(codes(component('@switch (x) { case 1: <input ref="@r"> }'))).not.toContain('FUD0192');
  });

  it('ignores non-ref attributes on elements inside a loop', () => {
    // The loop body has an element whose attributes are all non-ref.
    expect(codes(component('@foreach (const x of xs) { <input type="text" name="q"> }'))).not.toContain('FUD0192');
    // …and an @if with no else still walks (its arm carries the ref).
    expect(codes(component('@foreach (const x of xs) { @if (x) { <input ref="@r"> } }'))).toContain('FUD0192');
  });
});

describe('no analyzer for a retired code (SDD-62)', () => {
  it('neither primitive-interpolation (FUD0195) nor snippet-recursion (FUD0914) runs any more', () => {
    const names = ANALYZERS.map((a) => a.name);
    expect(names).not.toContain('primitive-interpolation');
    expect(names).not.toContain('snippet-recursion');
    // An array or object literal interpolated is not FUD0195 any more: the portable view says it.
    expect(codes(component('@([1, 2, 3])'))).not.toContain('FUD0195');
    expect(codes(component('@({ a: 1 })'))).not.toContain('FUD0195');
  });
});

describe('component-declared (§7 crit. #7)', () => {
  it('flags an unregistered custom element, once, excluding the host wrapper', () => {
    const only = codes(component('<app-card></app-card>')).filter((c) => c === 'FUD0191');
    expect(only).toHaveLength(1); // app-test host is NOT flagged, only app-card
  });

  it('does not flag a registered component, nor a plain element, nor svg descendants', () => {
    const registry: ComponentRegistry = { has: (t) => t === 'app-card' };
    expect(codes(component('<app-card></app-card>'), registry)).not.toContain('FUD0191');
    expect(codes(component('<div></div>'))).not.toContain('FUD0191');
    // decision 41.b: a hyphenated svg element is not a custom element.
    expect(codes(component('<svg><my-shape></my-shape></svg>'))).not.toContain('FUD0191');
  });

  it('checks custom elements in a route and in the body of a layout too', () => {
    const route = '<link rel="layout" href="./_layout.fud">\n<app-card></app-card>\n';
    expect(codes(route)).toContain('FUD0191');
    const layout =
      '<!DOCTYPE html><html><head>@RenderHead()</head><body><app-card></app-card>@RenderBody()</body></html>';
    expect(codes(layout)).toContain('FUD0191');
  });
});

describe('LSP invariants (§6)', () => {
  it('skips JS-bearing nodes whose fragment was never registered (no AST)', () => {
    // fragmentId always misses: the AST-based analyzers must skip, not throw.
    const source = withCode("@code { import './reset.css'; }", '@([1, 2, 3])');
    const html = parseDocument(source, { atConstructs: constructs }).value;
    const document = structureDocument(source, html).value;
    const empty = new JsBatch(source).parse().value;
    const input: SemanticInput = {
      source,
      document,
      js: empty,
      fragmentId: () => undefined,
      components: NO_COMPONENTS,
    };
    const c = analyze(input).diagnostics.map((d) => d.code);
    expect(c).not.toContain('FUD0195'); // interpolation skipped
  });

  it('walks a component head fragment and a hostless (degraded) component without throwing', () => {
    // Head fragment present (decision 62): its subtree is a walk root.
    const withHead =
      '<head><style>p{color:red}</style></head><app-test><template shadowrootmode="open"><app-card></app-card></template></app-test>';
    expect(codes(withHead)).toContain('FUD0191'); // app-card still checked

    // No hyphenated root ⇒ host is absent (FUD0156 in SDD-10); analyze still runs, walks nothing.
    expect(() => analyze(buildInput('<div></div>'))).not.toThrow();
  });
});

describe('script-body (decision 129)', () => {
  it('flags a `<script>` of code that carries a body', () => {
    expect(codes(component('<script>alert(1)</script>'))).toContain('FUD0161');
  });

  it('but not in a route or a layout outside every block, where it runs inline (finding 50)', () => {
    const route = (markup: string) => codes('<link rel="layout" href="./_layout.fud">\n' + markup);
    expect(route('<script>alert(1)</script>\n<p>x</p>\n')).not.toContain('FUD0161');
    expect(route('@if (true) {\n<script>alert(1)</script>\n}\n')).toContain('FUD0161');
    const layout = '<!DOCTYPE html><html><head><script>a()</script></head><body>@RenderBody()</body></html>';
    expect(codes(layout)).not.toContain('FUD0161');
  });

  it('leaves the supported shapes alone: `src`, and an empty tag', () => {
    // The whole point of the rule: `src` is how code reaches a page, and it survives emit.
    expect(codes(component('<script src="/probe.js"></script>'))).not.toContain('FUD0161');
    expect(codes(component('<script></script>'))).not.toContain('FUD0161');
    // A `src` WITH a body is still a body, and still dropped.
    expect(codes(component('<script src="/probe.js">alert(1)</script>'))).toContain('FUD0161');
  });

  it('says nothing about the two data blocks, which are emitted verbatim', () => {
    // Not an exception to the rule: they are not what the rule is about. The browser does not
    // RUN these, it reads them, and neither has a `src` form that means the same thing.
    const ld = '<script type="application/ld+json">{"@type":"Product"}</script>';
    const map = '<script type="importmap">{"imports":{"x":"/x.js"}}</script>';
    expect(codes(component(ld))).not.toContain('FUD0161');
    expect(codes(component(map))).not.toContain('FUD0161');
  });

  it('matches the type the way a MIME type is matched: trimmed and case-insensitively', () => {
    const shouted = '<script type=" APPLICATION/LD+JSON ">{"@type":"Product"}</script>';
    expect(codes(component(shouted))).not.toContain('FUD0161');
  });

  it('and a type it cannot read at compile time is code, so a body under it is flagged', () => {
    // `type="@(t)"` is a value nothing knows until it runs. A rule that cannot read a name has
    // nothing to say about it, and the safe reading of «unknown» here is «not a data block».
    expect(codes(component('<script type=@(t)>alert(1)</script>'))).toContain('FUD0161');
    // A neighbouring MIME that is NOT on the list is code too: the list is closed on purpose.
    expect(codes(component('<script type="application/json">{"a":1}</script>'))).toContain(
      'FUD0161',
    );
    // A bare `type` is `type=""` (decision 44) — a type nobody wrote, so not a data type.
    expect(codes(component('<script type>alert(1)</script>'))).toContain('FUD0161');
    // And one built out of several parts is not a name the compiler can read either.
    expect(codes(component('<script type="application/@(x)">alert(1)</script>'))).toContain(
      'FUD0161',
    );
  });

  it('treats a whitespace-only body as empty', () => {
    // Newlines and indentation are formatting. Such a tag behaves exactly like the empty one
    // it is written as, so diagnosing it would report a loss that did not happen.
    expect(codes(component('<script>\n  \n</script>'))).not.toContain('FUD0161');
  });

  it('points at the body and not at the element', () => {
    // The span is the text the author has to move; the tag itself stays where it is.
    const source = component('<script>alert(1)</script>');
    const [found] = diags(source).filter((d) => d.code === 'FUD0161');
    expect(source.slice(found!.span.start, found!.span.end)).toBe('alert(1)');
  });

  it('finds it wherever a script can be written, and not only in the shadow', () => {
    // A component's `<head>` is a walk root of its own (decision 62).
    const inHead =
      '<head><script>alert(1)</script></head>' +
      '<app-test><template shadowrootmode="open"><p>hi</p></template></app-test>';
    expect(codes(inHead)).toContain('FUD0161');

    // And inside a control body, which the walk descends into.
    expect(codes(component('@if (a) { <script>alert(1)</script> }'))).toContain('FUD0161');
  });

  it('says how to fix it, because the alternative is one character away', () => {
    const [found] = diags(component('<script>alert(1)</script>')).filter(
      (d) => d.code === 'FUD0161',
    );
    expect(found!.severity).toBe('error');
    expect(found!.message).toContain('src');
  });

  it('a `<style>` body is not a script body', () => {
    // `<style>` is the raw element fudic DOES compile: its body is the component stylesheet.
    expect(codes(component('<p>hi</p>'))).not.toContain('FUD0161');
  });
});
