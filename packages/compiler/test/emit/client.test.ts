/**
 * Client module emit (SDD-15 §3.7, §4.2, §4.6). The chunk is asserted structurally — the
 * byte-for-byte lock lives in `golden.test.ts` — and the shapes the four home fixtures do
 * not exercise are built here from in-memory graphs: `@foreach`, a `class:` with no static
 * `class`, an interpolated attribute, and a component with no `@code` at all.
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { owned } from '@fudic/core';
import {
  resolveComponents,
  emitComponentClientModule,
  emitComponentClientModuleMapped,
  type ComponentGraph,
  type EmitOptions,
} from '../../src/emit/index.js';
import { fixturesDir, fixtureIo, memoryIo } from './_support.js';

const graph: ComponentGraph = resolveComponents(join(fixturesDir, 'home.fud'), fixtureIo);
const chunk = (tag: string): string => emitComponentClientModule(graph, graph.components.get(tag)!);

/**
 * The COMPONENT's own controller, past every block function.
 *
 * A block returns the same shape as a component (SDD-30 §3.2), so a chunk with blocks in
 * it holds several `c: () => {`. The component's is the last one, because its blocks are
 * declared above it — in the closure they read through.
 */
const controller = (src: string): string => src.slice(src.lastIndexOf('return {'));

/** A one-component graph from an in-memory page that links it. */
function inlineChunk(tag: string, component: string, options: EmitOptions = {}): string {
  const io = memoryIo({
    '/page.fud': `<link rel="component" href="./${tag}.fud">\n<html><head></head><body><${tag}></${tag}></body></html>\n`,
    [`/${tag}.fud`]: component,
  });
  const g = resolveComponents('/page.fud', io);
  return emitComponentClientModule(g, g.components.get(tag)!, options);
}

describe('emitComponentClientModule — the module shape (§6.8)', () => {
  const src = chunk('app-card');

  it('carries the factory and the define, and NOT the instance scaffolding', () => {
    // `$sub` travels with it because `app-card` declares a signal its own template reads
    // (§4.5); a component with none imports the base class alone, which §6.20 asserts.
    // `$live` travels because its template holds a child component host, and an instance of
    // that host fabricated at runtime is one nobody painted: its parent has to raise it.
    // `$written` because that signal is its own: one written before the hookup still repaints.
    // `$owned` because its `@code` runs author code, whose effects and tasks die with it (SDD-68).
    // `$painted` because it has blocks: they adopt what the server painted, whatever was written since (SDD-86).
    expect(src).toContain(
      "import { FudicElement, subscribe as $sub, written as $written, painted as $painted, live as $live, owned as $owned } from '@fudic/core';",
    );
    expect(src).toContain('customElements.define("app-card", class extends FudicElement {');
    expect(src).toContain('static c($props) {');
    // All of this lives in the base class, inherited — never emitted per component.
    expect(src).not.toContain('h(props)');
    expect(src).not.toContain('c(props)');
    expect(src).not.toContain('disconnectedCallback');
    expect(src).not.toContain('#controller');
  });

  it('returns exactly {c, h, u, r}: $s and $a are closures (§6.11, BUG-12 §3.3)', () => {
    // No `$m`: the clone goes into the shadow root whole, and each block mounts itself.
    expect(src).not.toContain('const $m =');
    expect(src).toContain('const $s = () => {');
    expect(src).toContain('const $a = ($h) => {');
    expect(src).toMatch(/return \{\n\s+c: \(\) => \{/u);
    expect(src).toContain('h: () => {');
    expect(src).toContain('u: ($p) => {');
    expect(src).toContain('r: () => {');
    // A BLOCK does expose `m` and `s` — its parent decides when it mounts (SDD-30 §3.2) —
    // but the component's own controller is still the four of BUG-12 §3.1.
    expect(controller(src)).not.toMatch(/^\s+[msa]: /mu);
  });

  it('keeps every identifier the emit introduces inside the $ reserve (BUG-12 §3.5)', () => {
    // The `@client` body is copied verbatim into this same closure, so a name the emit
    // takes outside the reserve is a name it can collide with. `m` and `s` were two.
    const factory = src.slice(src.indexOf('static c($props) {'));
    expect(factory).not.toMatch(/^\s+const [ms] = \(\) =>/mu);
  });

  it('bakes the positional destructuring of $props, defaults included (§4.2)', () => {
    expect(src).toContain("let [$dom, $shadow, title, variant] = $props; variant ??= ('default');");
  });

  it('hoists the @client imports and inlines the rest of the region', () => {
    expect(src).toContain("import { signal } from '@fudic/core';");
    expect(src).toContain('const expanded = signal(false);'); // inside the factory
    expect(src.indexOf("import { signal }")).toBeLessThan(src.indexOf('customElements.define'));
  });

  it('clones its template into the shadow root on create, and never on hydrate (SDD-85 §4.2)', () => {
    const own = controller(src);
    const create = own.slice(own.indexOf('c: () => {'), own.indexOf('h: () => {'));
    const hydrate = own.slice(own.indexOf('h: () => {'), own.indexOf('u: ($p) => {'));
    expect(create).toContain('$dom.append($shadow, $T3());');
    expect(create).toContain('$s();');
    expect(hydrate).not.toMatch(/\$T\d/u); // the structure came from SSR
    expect(hydrate).toContain('$s();'); // but the hookup is the same one
  });

  it('adopts with an ELEMENT cursor, never by counting nodes (§4.9)', () => {
    expect(src).toContain('const $ad = ($c0, $new) => {');
    expect(src).toContain('$ad($dom.firstElementChild($shadow), true);');
    // The step past <article> is gone: nothing after it reads the cursor. Past <header> a branch does.
    expect(src).toContain('$n0 = $c0;\n');
    expect(src).toContain('$n1 = $c1; $c1 = $dom.nextElementSibling($c1);');
    // Counting nodes is what a round trip through HTML breaks: two adjacent text nodes
    // serialize with no boundary between them and come back as one.
    expect(src).not.toContain('$dom.nextSibling($c');
    expect(src).not.toContain('$dom.childAt');
    expect(src).not.toContain('.children[');
    expect(src).not.toContain('querySelector');
    expect(src).not.toContain('cloneNode');
  });

  it('gives a reference only to the text that needs one', () => {
    // `@title` is adopted, from the <h2> that holds it. A whitespace run OUTSIDE a block
    // gets none — nobody rewrites a space — unless a construct sits in front of it, and
    // then the run is the anchor an update inserts before (SDD-30 §3.4). The run in front of the
    // `@if` stays in the template, kept apart by a comment from the text the block opens with.
    expect(src).toContain('$n5 = $dom.lastChild($n4);');
    expect(src).toContain('<header><h2></h2></header> <!----> <app-button');
    expect(src).toContain('$n2 = $dom.previousSibling($n3);'); // the run right after the first @if
  });

  it('names every root of a BLOCK, whitespace included', () => {
    // A block moves and removes what it rendered, so a root it cannot name is a node its
    // `r()` would leave behind — which is exactly the second defect of SDD-30 §1.
    const block = src.slice(src.indexOf('const $b0 ='), src.indexOf('const $q0 ='));
    // On `c` the run in front of the body's element is the block's own, found in its clone.
    expect(block).toMatch(/\$in = \$f;\s+\$go\(\$dom\.firstElementChild\(\$f\)\);\s+\$te\(null\);/u);
    expect(block).toMatch(/\$n6 = \$dom\.previousSibling\(\$n7\);\s+\$r\.push\(\$n6\);/u);
    // `m` places them in source order, the comment that closes the body included.
    expect(block).toContain('$dom.mount($parent, $r, $anchor, [$n6, $n7, $n8, $n9]);');
    expect(block).toContain('r: () => $dom.drop($r, $d, []),');
  });

  it('creates a child host without opening its shadow, and raises it with its props', () => {
    expect(src).toContain('<app-button data-fud-adopt="app-button"> <!----> </app-button>');
    expect(src).toContain('$live($n3, ["ghost"], $shadow);');
    expect(src).not.toContain('attachShadow'); // the runtime owns the child (SDD-17)
    expect(src).not.toContain('renderAppButton');
  });

  it('retires the blocks and releases every node reference on r()', () => {
    // The registries first: nulling a variable per node released ONE row of a construct
    // and left the rest — with their disposers — hanging off a DOM nobody owns (§1).
    expect(controller(src)).toContain(
      'r: () => { $k0.forEach(($i) => $i.r()); $k1.forEach(($i) => $i.r()); ',
    );
    // What the `@code` created goes LAST: by then the view no longer listens, so a task the
    // teardown cancels cannot repaint nodes already released (SDD-68).
    expect(controller(src)).toContain('$shadow = null; $d.forEach((d) => d()); $owns.forEach((d) => d()); },');
  });

  it('asks the condition ONCE, in the selector the three bodies share', () => {
    // Flattened, the condition was written into `c`, into `h` and into `$a` — three copies
    // of one question, three chances to answer it differently. Now `$qN` is the answer and
    // create, adopt and update all read it.
    expect(src).toContain('const $q0 = () => (expanded() ? 0 : -1);');
    expect(src).toContain('const $q1 = () => (expanded() ? 0 : 1);');
    expect(src.match(/expanded\(\) \?/gu)).toHaveLength(2);
    // And no branch is written as control flow in a body any more.
    expect(controller(src)).not.toContain('if (expanded())');
  });

  it('gives every branch its own block, with its own nodes', () => {
    // Two arms of an `@if` share neither nodes nor signature (§4.1): `$b1` is the `then`
    // of the inner `@if` and `$b2` its `else`, and `$f1` is what picks between them.
    expect(src).toContain('const $b1 = ($parent, $anchor) => {');
    expect(src).toContain('const $b2 = ($parent, $anchor) => {');
    expect(src).toContain('const $f1 = ($x, $an) => $x === 0 ? $b1($n3, $an) : $x === 1 ? $b2($n3, $an) : null;');
  });
});

describe('emitComponentClientModule — a component with no @code', () => {
  const src = chunk('app-badge');

  it('still gets a chunk, with no props and no client body', () => {
    expect(src).toContain('customElements.define("app-badge", class extends FudicElement {');
    expect(src).toContain("let [$dom, $shadow, tone] = $props; tone ??= ('neutral');");
  });

  it('gets one even with nothing to destructure at all', () => {
    const src2 = inlineChunk(
      'x-plain',
      '<x-plain>\n  <template shadowrootmode="open"><span>hi</span></template>\n</x-plain>\n',
    );
    expect(src2).toContain('let [$dom, $shadow] = $props;');
    expect(src2).toContain('$template`<span>hi</span>`');
  });

  it('emits an empty template without a cursor it would never use', () => {
    const src2 = inlineChunk(
      'x-empty',
      '<x-empty>\n  <template shadowrootmode="open"></template>\n</x-empty>\n',
    );
    expect(src2).not.toContain('$dom.firstElementChild');
    expect(src2).toContain('r: () => { $shadow = null;');
  });

  it('walks nothing at all for a template that is pure static markup', () => {
    const src2 = inlineChunk(
      'x-static',
      '<x-static>\n  <template shadowrootmode="open"><b>hi <u>there</u></b></template>\n</x-static>\n',
    );
    // Nobody reads the <b> or the <u>: no variable, no cursor, no adoption — only the clone.
    expect(src2).toContain('$dom.append($shadow, $T0());');
    expect(src2).not.toContain('$ad');
    expect(src2).not.toContain('ElementChild');
    expect(src2).not.toContain('nextElementSibling');
    expect(src2).not.toContain('let $n');
    expect(src2).toContain('r: () => { $shadow = null;');
  });
});

describe('emitComponentClientModule — one adoption for both paths', () => {
  const bound = (tag: string, markup: string, options?: Parameters<typeof inlineChunk>[2]): string =>
    inlineChunk(
      tag,
      '@code {\n  const { t } = props<{ t: string }>();\n}\n' +
        `<${tag}>\n  <template shadowrootmode="open">${markup}</template>\n</${tag}>\n`,
      options,
    );

  it('writes the walk once when the clone and the painted markup are walked alike', () => {
    const src = bound('x-alike', '<b title=@t>hi <u title=@t>there</u></b>');
    expect(src.match(/firstElementChild\(\$shadow\)/gu)).toHaveLength(2); // the two calls, no walk
    expect(src).toContain('const $ad = ($c0) => {');
    expect(src).toMatch(/c: \(\) => \{\s+\$dom\.append\(\$shadow, \$T0\(\)\);\s+\$ad\(\$dom\.firstElementChild\(\$shadow\)\);\s+\$a\(\);\s+\$s\(\);/u);
    // `h` records what each value reads after the shared walk (finding 174), with the pass that
    // writes them: told not to write, and with no expression said a second time.
    expect(src).toMatch(/h: \(\) => \{\s+\$ad\(\$dom\.firstElementChild\(\$shadow\)\);\s+\$a\(true\);\s+\$s\(\);/u);
    expect(src.match(/\$v = \(t\);/gu)).toHaveLength(2);
  });

  it('only walks down to the elements something reads', () => {
    const src = bound('x-reads', '<p><i>a</i><b title=@t>b</b><s>c</s></p><footer><em>d</em></footer>');
    const walk = src.slice(src.indexOf('const $ad'), src.indexOf('return {'));
    // Into <p>, past <i> to <b>, and no further: not past <b>, not into <footer>.
    expect(walk).toContain('$c1 = $dom.nextElementSibling($c1);\n');
    expect(walk.match(/nextElementSibling/gu)).toHaveLength(1);
    expect(walk.match(/ = \$c\d;/gu)).toHaveLength(2); // <p> and <b>
    expect(src).not.toMatch(/let \$n\d+, \$n\d+, \$n/u);
  });

  it('a block created on one path and adopted on the other splits only that step of the walk', () => {
    const src = inlineChunk(
      'x-apart',
      '@code {\n  const { on } = props<{ on: boolean }>();\n}\n' +
        '<x-apart>\n  <template shadowrootmode="open"><b>a</b>@if (on) { <i>b</i> }</template>\n</x-apart>\n',
    );
    expect(src.match(/firstElementChild\(\$shadow\)/gu)).toHaveLength(2); // the two calls, no walk
    expect(src.match(/const \$q = \$q0\(\);\s+const \$i = \$f0\(\$q, null\);/gu)).toHaveLength(1);
    expect(src).toMatch(/if \(\$new\) \{\s+\$i\.c\(\);\s+\} else \{\s+\$c0 = \$i\.h\(\$c0\);\s+\}\s+\$i\.s\(\);/u);
  });
});

describe('emitComponentClientModule — shapes the fixtures do not cover', () => {
  it('drives a @foreach through the block, chaining the cursor on the adopt path', () => {
    const src = inlineChunk(
      'x-list',
      '@code {\n  const { items } = props<{ items: string[] }>();\n}\n' +
        '<x-list>\n  <template shadowrootmode="open">' +
        '<ul>@foreach (const item of items) key (item) {<li>@item</li>}</ul>' +
        '</template>\n</x-list>\n',
    );
    // The loop runs in the PARENT — the header is the author's, spliced whole — and each
    // turn builds one instance of the block, which owns the row's nodes.
    expect(src).toContain('const $b0 = ($parent, $anchor, item) => {');
    expect(src).toContain('const $i = $b0($n0, null, item);');
    expect(src).toContain('$c1 = $i.h($c1);'); // the block takes the cursor and gives it back
    expect(src).toContain('$k0.push($i);');
    // The row's own text is the block's, written by the block's `$a` — not fused any more.
    expect(src).toContain("$dom.setText($n2, $v);");
    expect(src).toContain('key: item,');
  });

  it('gives an else-if chain three blocks and one selector', () => {
    const src = inlineChunk(
      'x-chain',
      '@code {\n  const { n } = props<{ n: number }>();\n}\n' +
        '<x-chain>\n  <template shadowrootmode="open">' +
        '@if (n === 1) { <i></i> } else if (n === 2) { <b></b> } else { <u></u> }' +
        '</template>\n</x-chain>\n',
    );
    expect(src).toContain('const $q0 = () => (n === 1 ? 0 : n === 2 ? 1 : 2);');
    expect(src.match(/const \$b\d = \(\$parent, \$anchor\) => \{/gu)).toHaveLength(3);
    // The conditions are written once each, in the selector, and nowhere else.
    expect(src.match(/n === 1/gu)).toHaveLength(1);
    expect(src.match(/n === 2/gu)).toHaveLength(1);
  });

  it('composes class from the bindings alone when there is no static class', () => {
    const src = inlineChunk(
      'x-cls',
      '@code {\n  const { on } = props<{ on: boolean }>();\n}\n' +
        '<x-cls>\n  <template shadowrootmode="open"><b class:hot="@on"></b></template>\n</x-cls>\n',
    );
    // A `class:` binding can move, so it rides `$a()`, and it toggles its own token and nothing
    // else (SDD-85 §4.5). The condition goes through `crossingExpr` (BUG-32 T4), which is what
    // puts the inner pair of parentheses there and what reads a signal as `on()` when `on` is one.
    expect(src).toContain(`$v = !!((on));`);
    expect(src).toContain(`$dom.toggleClass($n0, "hot", $v);`);
    expect(src).not.toContain('filter(Boolean)');
  });

  it('keeps whitespace verbatim where the browser would, and drops nothing', () => {
    const src = inlineChunk(
      'x-pre',
      '<x-pre>\n  <template shadowrootmode="open"><pre>a   b</pre></template>\n</x-pre>\n',
    );
    expect(src).toContain('$template`<pre>a   b</pre>`'); // collapsed would be "a b"
  });

  it('keeps it verbatim inside a run that is part text, part interpolation', () => {
    const src = inlineChunk(
      'x-premix',
      '@code {\n  const { name } = props<{ name: string }>();\n}\n' +
        '<x-premix>\n  <template shadowrootmode="open"><pre>a   @name</pre></template>\n</x-premix>\n',
    );
    // One node for the whole run, and the literal half of it untouched: a `<pre>` does not
    // stop being a `<pre>` because there is an expression in the middle of it.
    expect(src).toContain('$template`<pre>a   </pre>`');
    expect(src).toContain("$v = `a   ${(name) ?? ''}`;");
  });

  it('runs a loop on the adopt path too, even with nothing but text in it', () => {
    const src = inlineChunk(
      'x-plainloop',
      '@code {\n  const { items } = props<{ items: string[] }>();\n}\n' +
        '<x-plainloop>\n  <template shadowrootmode="open">' +
        '<ul>@foreach (const item of items) key (item) { x }</ul>' +
        '</template>\n</x-plainloop>\n',
    );
    // A hydrated row still has to be a row: without an instance nothing could retire it,
    // reorder it, or hand it a value again. The loop is in the walk that create and adopt share,
    // and in the reconciliation; how a row is born is what differs between the first two.
    expect(src.match(/for \(const item of items\) \{/gu)).toHaveLength(2);
    expect(src).toMatch(/if \(\$new\) \{\s+\$i\.c\(\);\s+\} else \{\s+\$i\.h\(null\);\s+\}/u);
  });

  it('emits nothing for a node with no client markup, and keeps the walk aligned', () => {
    const src = inlineChunk(
      'x-cmt',
      '@code {\n  const { t } = props<{ t: string }>();\n}\n' +
        '<x-cmt>\n  <template shadowrootmode="open"><i title=@t></i><!-- gone --><u title=@t></u></template>\n</x-cmt>\n',
    );
    // Two element nodes, and no third variable for the comment: it is not in the DOM the
    // server painted either, so the cursor stays in step.
    expect(src).toContain('let $n0, $n1;');
    expect(src).toContain('$dom.setAttr($n1, "title"');
    expect(src).not.toContain('gone');
  });

  it('references a linked asset through the import Vite resolves', () => {
    const src = inlineChunk(
      'x-img',
      '<x-img>\n  <template shadowrootmode="open"><img src="./a.png"></template>\n</x-img>\n',
      { linkAssets: true, assetExists: () => true },
    );
    expect(src).toContain('import __fudic_asset_0 from "./a.png";');
    expect(src).toContain('$dom.setAttr($n0, "src", __fudic_asset_0);');
  });

  it('builds a template literal for a mixed attribute value', () => {
    const src = inlineChunk(
      'x-mix',
      '@code {\n  const { id } = props<{ id: string }>();\n}\n' +
        '<x-mix>\n  <template shadowrootmode="open"><a href="/p/@id/x"></a></template>\n</x-mix>\n',
    );
    // One value, one template, and `?? ''` per hole — the same shape a mixed text run gets,
    // so a missing `id` leaves `/p//x` and never spells `undefined` into the URL.
    expect(src).toContain("$v = `/p/${(id) ?? ''}/x`;");
  });
});

/**
 * How the adopt path FINDS a text node it may have to rewrite. It never counts: once the level is
 * adopted, its texts are found backwards — each one is the node in front of the node after it,
 * from the end of the parent. No text of the HTML touches another (`marker.ts`), so in front of a
 * run there is never a text that is not it.
 */
describe('emitComponentClientModule — finding an interpolated run', () => {
  const runChunk = (tag: string, markup: string): string =>
    inlineChunk(
      tag,
      '@code {\n  const { name, on } = props<{ name: string; on: boolean }>();\n}\n' +
        `<${tag}>\n  <template shadowrootmode="open">${markup}</template>\n</${tag}>\n`,
    );

  it('coalesces a run of text and interpolation into ONE node', () => {
    // The reason the walk works at all: HTML has no boundary between two text nodes, so
    // what the parser gives back is one. The emit builds one to match — on both paths.
    const src = runChunk('x-run', '<b>hello @name<i></i></b>');
    expect(src).toContain("$v = `hello ${(name) ?? ''}`;");
    expect(src).toContain('$dom.setText($n1, $v);');
    expect(src).toContain('$template`<b>hello <i></i></b>`');
    // Once: `c` and `h` find it in the same walk, `$ad`.
    expect(src.match(/\$n1 = \$dom\.previousSibling\(\$n2\);/gu)).toHaveLength(1);
  });

  it('takes the previous sibling of the element behind it', () => {
    const src = runChunk('x-prev', '<b>@name<i></i></b>');
    expect(src).toContain('$n1 = $dom.previousSibling($n2);');
  });

  it('asks at runtime when a construct is behind it, because it may render nothing', () => {
    const src = runChunk('x-tern', '<b>@name @if (on) { <i></i> }</b>');
    const hydrate = src.slice(src.indexOf('const $ad = '));
    expect(hydrate).toMatch(/(\$n\d+) = \1 === null \? \$dom\.lastChild\(\$n0\) : \$dom\.previousSibling\(\1\);/u);
  });

  it('takes the last node of the parent for the last run', () => {
    const src = runChunk('x-last', '<b><i></i>@name</b>');
    expect(src).toContain('$n2 = $dom.lastChild($n0);');
    expect(src).toContain('$n2 = $dom.textAt($n0, $n2, null);');
  });

  it('adopts through a branch whose element is only in the else', () => {
    const src = runChunk('x-else', '<b>@if (on) { x } else { <i></i> }</b>');
    // The cursor crosses the construct whichever arm is live: the block takes it in and
    // gives back the advanced one, and the arm with only text gives it back untouched.
    expect(src).toContain('$c1 = $i.h($c1);');
    // The `<i>` is the ELSE arm's, so the step over it belongs to that arm's block.
    expect(src).toMatch(/\$n\d+ = \$c; \$c = \$dom\.nextElementSibling\(\$c\);/u);
  });
});

/**
 * BUG-12 — the update channel. A child receives a VALUE (decision 151), so receiving it
 * again is a call: `u` reassigns the positional bindings and `$a()` re-applies the writes
 * that depend on them. Create and update converge on `$a()`, so they cannot diverge; `h`
 * stays out of it, because the server already painted those values (§4.3).
 */
describe('emitComponentClientModule — u, the update channel (BUG-12)', () => {
  const src = chunk('app-card');
  const own = controller(src);
  const between = (from: string, to: string): string =>
    own.slice(own.indexOf(from), own.indexOf(to));

  it('routes every value write through $a(), the single place a value reaches a node (§6.3)', () => {
    expect(src).toContain('const $a = ($h) => {');
    expect(src).toContain('$dom.setText($n5, $v);');
    expect(src).toContain(`$dom.toggleClass($n0, "highlight", $v);`);
    // The create body adopts the node and nothing else: the value is `$a`'s.
    const walk = src.slice(src.indexOf('const $ad = '), src.lastIndexOf('return {'));
    expect(walk).toContain('$n5 = $dom.textAt($n4, $n5, null);');
    expect(walk).not.toContain('setText');
    expect(between('c: () => {', 'h: () => {')).not.toContain('setText');
  });

  it('calls $a() from c and from u, and never from h (§6.3, §4.3)', () => {
    expect(between('c: () => {', 'h: () => {')).toContain('$a();');
    // `u` reaches it through `$u`, the rendering pass a component with signals of its own
    // shares between its parent's update and its own notifications (§4.5). Same body, one
    // caller more — which is the point: the two ways a value moves cannot drift apart.
    expect(src).toContain('const $u = () => { $a();');
    expect(between('u: ($p) => {', 'r: () => {')).toContain('$u();');
    expect(between('h: () => {', 'u: ($p) => {')).not.toContain('$a();');
    expect(between('h: () => {', 'u: ($p) => {')).not.toContain('$u();');
  });

  it('orders create as clone → adopt → $a() → $s() (SDD-85 §4.2)', () => {
    const create = between('c: () => {', 'h: () => {');
    expect(create.indexOf('$T3()')).toBeLessThan(create.indexOf('$ad('));
    expect(create.indexOf('$ad(')).toBeGreaterThan(-1);
    expect(create.indexOf('$ad(')).toBeLessThan(create.indexOf('$a();'));
    expect(create.indexOf('$a();')).toBeLessThan(create.indexOf('$s();'));
  });

  it('reassigns, re-applies, and then reconciles its blocks (§6.4, SDD-30 §4.2)', () => {
    // `$dom` and `$shadow` are never reassigned: an update carries state, not the adapter.
    // One guard per prop, asking for PRESENCE (BUG-18 §3.1): the payload may be sparse, and
    // a hole means "unchanged". The defaults are repeated because a PRESENT `undefined` may
    // bring the default back. And `$a()` comes FIRST, once: the values of this level, then
    // what the constructs below make of them — which is the body `$u` holds (§4.5).
    expect(src).toContain('const $u = () => { $a(); $u0(); $u1(); };');
    expect(own).toContain(
      "u: ($p) => { if (2 in $p) title = $p[2]; if (3 in $p) variant = $p[3] ?? ('default'); $u(); },",
    );
  });

  it('touches the DOM only where the value actually changed', () => {
    // The positional payload arrives whole and `$a()` re-applies all of it, so the filter
    // has to be per WRITE: `$w` holds what was last applied, and a write that would not
    // change a byte is not a write. A component with ten props must not repaint ten nodes
    // because one signal moved. A slot never written yet always writes (SDD-86): after `h`
    // the cache is empty, and an update to `undefined` must still take off what the server
    // painted.
    expect(src).toContain('const $w = []; // last applied, per value write');
    expect(src).toMatch(/if \(\$v !== \$w\[0\] \|\| !\(0 in \$w\)\) \{ \$w\[0\] = \$v; /u);
    expect(src).toMatch(/if \(\$v !== \$w\[1\] \|\| !\(1 in \$w\)\) \{ \$w\[1\] = \$v; /u);
  });

  it('gives a component with nothing to re-apply an empty $a and no cache', () => {
    const src2 = inlineChunk(
      'x-nodyn',
      '<x-nodyn>\n  <template shadowrootmode="open"><b class="hi">hola</b></template>\n</x-nodyn>\n',
    );
    expect(src2).toContain('const $a = () => {};');
    expect(src2).not.toContain('const $w');
    expect(src2).toContain('u: () => { $a(); },'); // no props: nothing to reassign
  });

  it('puts the write of a branch in the BLOCK’s $a, with no condition around it', () => {
    const src2 = inlineChunk(
      'x-cond',
      '@code {\n  const { on, name } = props<{ on: boolean; name: string }>();\n}\n' +
        '<x-cond>\n  <template shadowrootmode="open">' +
        '@if (on) { <b title="@name"></b> }' +
        '</template>\n</x-cond>\n',
    );
    const block = src2.slice(src2.indexOf('const $b0 ='), src2.indexOf('const $q0 ='));
    // `$n0` belongs to the block and exists for as long as the block does, so the write
    // needs no guard: the instance not being alive IS the guard.
    expect(block).toContain('$dom.setAttr($n1, "title", String($v));');
    expect(block).not.toContain('if (on)');
    // And the component's own `$a` has nothing left to do.
    expect(controller(src2)).not.toContain('setAttr');
  });

  it('takes as parameters what the branch reads and cannot declare (§3.3)', () => {
    const src2 = inlineChunk(
      'x-branch',
      '@code {\n  const { on, name } = props<{ on: boolean; name: string }>();\n}\n' +
        '<x-branch>\n  <template shadowrootmode="open">' +
        '@if (on) { @name } else { nada }' +
        '</template>\n</x-branch>\n',
    );
    // The `then` reads `name`; the `else` reads nothing. Two arms, two signatures.
    expect(src2).toContain('const $b0 = ($parent, $anchor, name) => {');
    expect(src2).toContain('const $b1 = ($parent, $anchor) => {');
    expect(src2).toContain('$dom.setText($n0, $v);');
    expect(src2).toContain('u: (...$p) => { [name] = $p; $a(); },');
  });

  it('sees a class: binding inside a branch as a write of the block', () => {
    const src2 = inlineChunk(
      'x-clsif',
      '@code {\n  const { on } = props<{ on: boolean }>();\n}\n' +
        '<x-clsif>\n  <template shadowrootmode="open">' +
        '@if (on) { <b class:hot="@on"></b> }' +
        '</template>\n</x-clsif>\n',
    );
    const block = src2.slice(src2.indexOf('const $b0 ='), src2.indexOf('const $q0 ='));
    expect(block).toContain(`$dom.toggleClass($n1, "hot", $v);`);
    // `on` decides the branch AND is read inside it, so it travels both ways.
    expect(src2).toContain('const $b0 = ($parent, $anchor, on) => {');
  });

  it('writes inside a @foreach through the row’s own $a — BUG-12 §3.3.c', () => {
    const src2 = inlineChunk(
      'x-loop',
      '@code {\n  const { items } = props<{ items: string[] }>();\n}\n' +
        '<x-loop>\n  <template shadowrootmode="open">' +
        '<ul>@foreach (const item of items) key (item) {<li>@item</li>}</ul>' +
        '</template>\n</x-loop>\n',
    );
    // The nodes of a row belong to its instance and live as long as it does, so the value
    // stops being fused with the creation and becomes reapplicable — which is the hole
    // BUG-12 left open for the inside of a loop.
    expect(src2).toContain('$n2 = $dom.textAt($n1, $n2, null);');
    expect(src2).toContain('$dom.setText($n2, $v);');
    expect(src2).toContain('u: (...$p) => { [item] = $p; $a(); },');
  });
});

/**
 * BUG-12 §3.4 — the parent side. `PropertyBinding` has existed in the AST since SDD-07
 * with no reader at all (§2.4); this is the first one. The parent owns the signal, so the
 * parent is who calls `u`: once up front with `peek()`, and again on every notification.
 */
describe('emitComponentClientModule — a child host that receives a value (BUG-12 §3.4)', () => {
  const CHILD =
    '@code {\n  const { value = 0 } = props<{ value?: number }>();\n}\n' +
    '<x-child>\n  <template shadowrootmode="open"><span>@value</span></template>\n</x-child>\n';

  /** A two-component graph: `x-host` holds an `x-child`, with the given host attributes. */
  const hostChunk = (attrs: string, child = CHILD, code = ''): string => {
    const io = memoryIo({
      '/page.fud':
        '<link rel="component" href="./x-host.fud">\n' +
        '<html><head></head><body><x-host></x-host></body></html>\n',
      '/x-host.fud':
        '<link rel="component" href="./x-child.fud">\n' +
        '@code {\n  import { signal } from \'@fudic/core\';\n' +
        `  const count = signal(0);\n${code}}\n` +
        '<x-host>\n  <template shadowrootmode="open">' +
        `<x-child ${attrs}></x-child>` +
        '</template>\n</x-host>\n',
      '/x-child.fud': child,
    });
    const g = resolveComponents('/page.fud', io);
    return emitComponentClientModule(g, g.components.get('x-host')!, {});
  };

  it('emits the initial pass and the subscription in $s(), with the disposer in $d (§6.5)', () => {
    const src = hostChunk('.value="@count"');
    const hook = src.slice(src.indexOf('const $s = () => {'), src.indexOf('return {'));
    // `$v` and not `v`: every identifier the emit introduces starts with `$` (§5), and the
    // payload around it is the author's code — a `v` of theirs would be shadowed here.
    expect(hook).toContain('$n0.u([, , count()]);');
    expect(hook).toContain('$d.push($sub(count, ($v) => { const $p = []; $p[2] = $v; $n0.u($p); }));');
  });

  it('sends the child ONLY the slot that moved, and the constant stays behind (§6.3, §6.5)', () => {
    // The handover carries `"Hola"` because every prop has to land. The update does not:
    // `label` is `const` in the sense decision 142 means, and a channel that rewrites it on
    // every notification of `count` is the whole of BUG-18.
    const src = hostChunk(
      '.label="Hola" .value="@count"',
      '@code {\n  const { label, value = 0 } = props<{ label: string; value?: number }>();\n}\n' +
        '<x-child>\n  <template shadowrootmode="open"><span>@label @value</span></template>\n</x-child>\n',
    );
    const hook = src.slice(src.indexOf('const $s = () => {'), src.indexOf('const $a = '));
    expect(hook).toContain('$n0.u([, , "Hola", count()]);'); // §6.4 — the handover is dense
    expect(hook).toContain('$d.push($sub(count, ($v) => { const $p = []; $p[3] = $v; $n0.u($p); }));');
    // §6.5 — the constant appears in the handover and in no subscription at all.
    expect(hook.slice(hook.indexOf('$d.push'))).not.toContain('"Hola"');
  });

  it('leaves a hole where the host passes nothing, at either end of the array', () => {
    const two =
      '@code {\n  const { label = "x", value = 0 } = props<{ label?: string; value?: number }>();\n}\n' +
      '<x-child>\n  <template shadowrootmode="open"><span>@label @value</span></template>\n</x-child>\n';
    // A prop the host never names has no value the parent could send: the hole leaves the
    // child's own default in charge, which is the value it was built with in the first place.
    expect(hostChunk('.value="@count"', two)).toContain('$n0.u([, , , count()]);');

    const flipped =
      '@code {\n  const { value = 0, label = "x" } = props<{ value?: number; label?: string }>();\n}\n' +
      '<x-child>\n  <template shadowrootmode="open"><span>@label @value</span></template>\n</x-child>\n';
    // Trailing holes are not written at all — an array that stops short says the same thing.
    expect(hostChunk('.value="@count"', flipped)).toContain('$n0.u([, , count()]);');
  });

  it('subscribes once per signal, and each writes ONE hole (§6.3)', () => {
    const two =
      '@code {\n  const { a = 0, b = 0 } = props<{ a?: number; b?: number }>();\n}\n' +
      '<x-child>\n  <template shadowrootmode="open"><span>@a @b</span></template>\n</x-child>\n';
    const src = hostChunk('.a="@count" .b="@other"', two, '    const other = signal(1);\n');
    const hook = src.slice(src.indexOf('const $s = () => {'), src.indexOf('return {'));

    expect(hook).toContain('$n0.u([, , count(), other()]);');
    // Neither subscription reads the other signal: this is where the O(P) reads per
    // notification die, and with them the S × P holes of emitted text.
    expect(hook).toContain('$d.push($sub(count, ($v) => { const $p = []; $p[2] = $v; $n0.u($p); }));');
    expect(hook).toContain('$d.push($sub(other, ($v) => { const $p = []; $p[3] = $v; $n0.u($p); }));');
    // Each subscription writes ONE hole: two statements, and no read of the other signal.
    // Filtered to the ones that feed the child: the component's own rendering pass is also
    // subscribed to `count` and `other` (§4.5), and it writes no hole at all.
    for (const line of hook.split('\n').filter((l) => l.includes('$n0.u($p)'))) {
      expect(line.match(/\$p\[\d+\] = \$v;/gu)).toHaveLength(1);
    }
  });

  it('keeps the host itself untouched: still created, still not driven', () => {
    const src = hostChunk('.value="@count"');
    expect(src).toContain('<x-child></x-child>');
    expect(src).not.toContain('attachShadow'); // the runtime owns the child (SDD-17)
    // `data-fud-adopt` is NOT here, and that is BUG-31 T4 rather than an omission: this
    // `x-child` carries no `<style>`, so there is no sheet for the runtime to adopt and
    // nothing to mark. The marker on a child that DOES have CSS is asserted in module.test.ts.
    expect(src).not.toContain('data-fud-adopt');
  });

  it('emits no channel at all when the value is not a signal (§6.6)', () => {
    // Decision 142 intact: a constant crosses once, it is already in the HTML the server
    // painted, and `const` is exactly its semantics. A channel would be scaffolding.
    const src = hostChunk('.value="@41"');
    expect(src).not.toContain('.u([');
    expect(src).not.toContain('.subscribe(');
    expect(src).toContain('const $s = () => {};');
  });

  it('does not mistake a plain local for a signal', () => {
    const src = hostChunk('.value="@plain"', CHILD, '    const plain = 7;\n');
    expect(src).not.toContain('.u([');
    expect(src).not.toContain('plain()');
  });

  it('SDD-31 §6.15 — a derived value crosses exactly like a signal', () => {
    // Without this, `.value="@total"` would cross the derived OBJECT — `[object Object]`
    // in the HTML, the symptom of BUG-16 (b) — and the parent would emit no subscription
    // at all, leaving the child frozen on its initial value.
    const src = hostChunk('.value="@total"', CHILD, '    const total = computed(() => count() * 2);\n');
    const hook = src.slice(src.indexOf('const $s = () => {'), src.indexOf('return {'));
    expect(hook).toContain('$n0.u([, , total()]);');
    expect(hook).toContain('$d.push($sub(total, ($v) => { const $p = []; $p[2] = $v; $n0.u($p); }));');
  });

  it('SDD-31 §6.20 — the `$sub` import is emitted only where it is used', () => {
    // `$live` is in both: this template holds a child host either way, and raising one the
    // browser creates is not a question of whether anything reactive crosses to it.
    expect(hostChunk('.value="@count"')).toContain(
      "import { FudicElement, subscribe as $sub, live as $live, owned as $owned } from '@fudic/core';",
    );
    // No reactive value crosses, so nothing subscribes and the import would be dead.
    expect(hostChunk('.value="@41"')).toContain(
      "import { FudicElement, live as $live, owned as $owned } from '@fudic/core';",
    );
    expect(hostChunk('.value="@41"')).not.toContain('$sub');
  });
});

/**
 * BUG-18 §6.1–§6.6 — the shape of the two channels, on four props and two signals.
 *
 * Four and two because that is where the defect showed: with a single prop the dense and
 * the sparse channel coincide, and with a single signal there is nothing to `peek()`. Here
 * one prop is constant, one has no default, and two are fed by different signals — so the
 * emitted text has to say, in one place, that handing over is delivering the whole state
 * and updating is saying what moved.
 */
describe('emitComponentClientModule — dense handover, sparse update (BUG-18)', () => {
  const CHILD =
    '@code {\n' +
    "  const { title, tone = 'plain', n = 0, m = 0 } =\n" +
    '    props<{ title: string; tone?: string; n?: number; m?: number }>();\n' +
    '}\n' +
    '<y-child>\n  <template shadowrootmode="open">' +
    '<b>@title @tone</b><span>@n @m</span></template>\n</y-child>\n';

  const src = ((): string => {
    const io = memoryIo({
      '/page.fud':
        '<link rel="component" href="./y-host.fud">\n' +
        '<html><head></head><body><y-host></y-host></body></html>\n',
      '/y-host.fud':
        '<link rel="component" href="./y-child.fud">\n' +
        "@code {\n  import { signal } from '@fudic/core';\n" +
        '  const count = signal(0);\n  const other = signal(1);\n}\n' +
        '<y-host>\n  <template shadowrootmode="open">' +
        '<y-child .title="Total" .tone="dark" .n="@count" .m="@other"></y-child>' +
        '</template>\n</y-host>\n',
      '/y-child.fud': CHILD,
    });
    const g = resolveComponents('/page.fud', io);
    return emitComponentClientModule(g, g.components.get('y-host')!, {});
  })();

  const child = ((): string => {
    const io = memoryIo({
      '/page.fud':
        '<link rel="component" href="./y-child.fud">\n' +
        '<html><head></head><body><y-child></y-child></body></html>\n',
      '/y-child.fud': CHILD,
    });
    const g = resolveComponents('/page.fud', io);
    return emitComponentClientModule(g, g.components.get('y-child')!, {});
  })();

  const update = child.slice(child.indexOf('u: ($p) =>'), child.indexOf('r: () =>'));
  // The subscriptions that FEED THE CHILD, which is what this suite is about. A component
  // also subscribes its own rendering pass to its own signals (§4.5), and those lines say
  // nothing about the handover: they are asserted apart, below.
  const subs = src
    .split('\n')
    .filter((l) => l.includes('$d.push($sub') && l.includes('$n0.u($p)'))
    .map((l) => l.trim());

  it('§6.1 — the child asks for presence, and no longer destructures', () => {
    expect(update).toContain('if (2 in $p) title = $p[2];');
    expect(update).toContain('if (4 in $p) n = $p[4] ?? (0);');
    // The pattern is gone: what made a hole and an `undefined` the same thing.
    expect(update).not.toContain('] = $p;');
    expect(update).not.toContain('[, ,');
  });

  it('§6.2 — the default lives in the present branch, and only a prop that has one gets it', () => {
    expect(update).toContain("if (3 in $p) tone = $p[3] ?? ('plain');");
    // `title` has no default: the guard is bare, and an absent hole is its own answer.
    expect(update).toContain('if (2 in $p) title = $p[2];');
    expect(update).not.toContain('title = $p[2] === undefined');
  });

  it('§6.3 — one subscription per signal, each writing exactly one hole', () => {
    expect(subs).toHaveLength(2);
    expect(subs[0]).toBe('$d.push($sub(count, ($v) => { const $p = []; $p[4] = $v; $n0.u($p); }));');
    expect(subs[1]).toBe('$d.push($sub(other, ($v) => { const $p = []; $p[5] = $v; $n0.u($p); }));');
    for (const line of subs) expect(line.match(/\$p\[\d+\] = \$v;/gu)).toHaveLength(1);
  });

  it('§6.4 — the handover is untouched: dense, read at the source, constants included', () => {
    expect(src).toContain('$n0.u([, , "Total", "dark", count(), other()]);');
  });

  it('§6.5 — a constant prop crosses once and appears in no subscription', () => {
    for (const line of subs) {
      expect(line).not.toContain('"Total"');
      expect(line).not.toContain('"dark"');
    }
  });

  it('§6.6 — every name the emit introduces is in the `$` reserve', () => {
    for (const line of subs) expect(line).toContain('const $p = [];');
    expect(src).not.toMatch(/const (?!\$)[a-z]+ = \[\];/u);
  });
});

/**
 * BUG-12 §2.5 — the factory closure is shared with the browser code, copied verbatim.
 * Every name the emit takes there is a name the author cannot use, and `m`/`s` are two of
 * the most plausible one-letter names there are.
 */
describe('emitComponentClientModule — the factory namespace (BUG-12 §6.10)', () => {
  it('survives a @code that declares const s and const m', () => {
    const src = inlineChunk(
      'x-collide',
      '@code {\n  import { signal } from \'@fudic/core\';\n' +
        '  const s = signal(0);\n  const m = 2;\n}\n' +
        '<x-collide>\n  <template shadowrootmode="open"><b>hi</b></template>\n</x-collide>\n',
    );
    expect(src).toContain('const s = signal(0);');
    expect(src).toContain('const m = 2;');
    // The chunk has to PARSE. Before BUG-12 this threw `SyntaxError: Identifier 'm' has
    // already been declared`, and the compiler emitted it without a single diagnostic.
    const body = src.replace(/^import .*$/gmu, '');
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    expect(() => new Function('FudicElement', 'signal', 'customElements', body)).not.toThrow();
  });

  it('runs it: the collided names belong to the author, and keep their values', () => {
    const src = inlineChunk(
      'x-collide2',
      '@code {\n  const s = 41;\n  const m = 1;\n  globalThis.__fudSum = s + m;\n}\n' +
        '<x-collide2>\n  <template shadowrootmode="open"><b>hi</b></template>\n</x-collide2>\n',
    );
    const body = src.replace(/^import .*$/gmu, '');
    let captured: { c(props: readonly unknown[]): unknown } | undefined;
    const registry = { define: (_n: string, ctor: { c(p: readonly unknown[]): unknown }) => { captured = ctor; } };
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    // `$owned` is imported from core, which this harness strips: hand it the real one.
    new Function('FudicElement', 'customElements', '$owned', body)(class {}, registry, owned);
    captured!.c([{}, {}]);
    expect((globalThis as unknown as { __fudSum: number }).__fudSum).toBe(42);
  });
});

describe('emitComponentClientModule — event bindings hook up in $s() (§4.5)', () => {
  it('registers the listener and collects its teardown, guarded by the node', () => {
    const src = chunk('app-button');
    expect(src).toContain('$n0 && $d.push($dom.event($n0, "click", onClick));');
  });

  it('a listener inside a @foreach belongs to the row, not to the component', () => {
    const src = inlineChunk(
      'x-rows',
      '@code {\n  const { rows } = props<{ rows: { id: string }[] }>();\n' +
        '  function del(ev, id) { ev.preventDefault(); }\n}\n' +
        '<x-rows>\n  <template shadowrootmode="open"><ul>\n' +
        '    @foreach (const row of rows) key (row.id) {\n' +
        '      <li><button @click="@del($event, row.id)">x</button></li>\n' +
        '    }\n' +
        '  </ul></template>\n</x-rows>\n',
    );
    // The block function owns the hookup, so `$d` is the ROW's and `row` is its own
    // parameter: N rows give N subscriptions, and `r()` of a row takes its own away.
    expect(src).toMatch(
      /\$n\d+ && \$d\.push\(\$dom\.event\(\$n\d+, "click", \(\$event\) => del\(\$event, row\.id\)\)\);/u,
    );
    // And the component's own `$s` has nothing to do with it.
    expect(controller(src)).not.toContain('$dom.event');
  });
});

describe('emitComponentClientModule — bus subscriptions (§4.4, §6.23, §6.24)', () => {
  const cart = (tag: string, name: string): string =>
    inlineChunk(
      tag,
      '@code {\n' +
        "  import { emit } from '@fudic/dom';\n" +
        '  const EVENTOS = { carrito: \'carrito\' };\n' +
        '  function onCarrito(ev) { this.dataset.seen = ev.type; }\n' +
        "  function press() { emit('press', 1); }\n" +
        '}\n' +
        `<${tag}>\n  <template shadowrootmode="open">` +
        `<button ${name}="@onCarrito($event)" @click="@press()">x</button>` +
        `</template>\n</${tag}>\n`,
    );

  it('desugars to a document listener with the host as context, and keeps the disposer', () => {
    const src = cart('x-cart', 'bus:carrito');
    expect(src).toContain(
      '$d.push($dom.bus($host, "carrito", ($event) => onCarrito.call($host, $event)));',
    );
    // `@evento` and `bus:evento` are opposites (§6.24): one takes the node, the other the
    // host, and only the second reaches the document.
    expect(src).toContain('$d.push($dom.event($n0, "click", ($event) => press()));');
    expect(src).toContain('let $host = $dom.host($shadow);');
  });

  it('a reference receives what was emitted, a call keeps $event (SDD-72 criterion 4)', () => {
    const src = inlineChunk(
      'x-alta',
      '@code {\n  function alta(p) {}\n}\n' +
        '<x-alta>\n  <template shadowrootmode="open"><div bus:alta=@alta></div></template>\n</x-alta>\n',
    );
    expect(src).toContain('$d.push($dom.bus($host, "alta", ($event) => alta.call($host, $event.detail)));');
  });

  it('takes an expression name as an expression, evaluated where it subscribes (§6.22)', () => {
    // Not resolvable statically? Not an error, and the listener is emitted all the same:
    // what resolution decides is who enters `fud-bus`, and that is a fact about the page.
    const src = cart('x-cart2', 'bus:(EVENTOS.carrito)');
    expect(src).toContain(
      '$d.push($dom.bus($host, (EVENTOS.carrito), ($event) => onCarrito.call($host, $event)));',
    );
  });

  it('gives emit(...) its host, invisibly to the developer', () => {
    // The signature the author imports stays `(name, detail?)`; the host arrives as `this`.
    expect(cart('x-cart3', 'bus:carrito')).toContain(
      "function press() { emit.call($host, 'press', 1); }",
    );
  });
});

describe('emitComponentClientModule — `$event` outside a handler (§6.20.b)', () => {
  it('is a free identifier like any other, copied and never substituted', () => {
    const src = inlineChunk(
      'x-free',
      '<x-free>\n  <template shadowrootmode="open">' +
        '<span title="@($event)">@($event)</span></template>\n</x-free>\n',
    );
    // The compiler never rewrites `$event`: what it does is NAME the parameter of the arrow
    // it emits for an event binding. Outside that list the text means nothing special, and
    // the `$` reserve (§4.7) is what guarantees the author cannot have declared it either.
    expect(src).toContain('$v = ($event);');
    expect(src).toContain("String(($event) ?? '')");
    expect(src).not.toContain('($event) =>');
  });
});

describe('emitComponentClientModule — a value that cannot be subscribed (FUD0291)', () => {
  it('reports it with its span, skips the binding, and emits the rest', () => {
    const source =
      '@code {\n  const label = 1;\n}\n' +
      '<x-bad>\n  <template shadowrootmode="open"><button @click="@(1 + 2)">x</button></template>\n</x-bad>\n';
    const io = memoryIo({
      '/page.fud': '<link rel="component" href="./x-bad.fud">\n<html><head></head><body><x-bad></x-bad></body></html>\n',
      '/x-bad.fud': source,
    });
    const g = resolveComponents('/page.fud', io);
    const out = emitComponentClientModuleMapped(g, g.components.get('x-bad')!);
    const bad = out.diagnostics.find((d) => d.code === 'FUD0291')!;
    expect(bad).toBeDefined();
    expect(source.slice(bad.span.start, bad.span.end)).toBe('1 + 2');
    // The emit does not stop for it (§5): the button is still created, unhooked.
    expect(out.code).toContain('<button>x</button>');
    expect(out.code).not.toContain('$dom.event');
  });
});

describe('emitComponentClientModule — $host, materialized only where it is read (§4.4)', () => {
  const withEmit = (tag: string): string =>
    inlineChunk(
      tag,
      '@code {\n' +
        "  import { emit } from '@fudic/dom';\n" +
        "  function press() { emit('press'); }\n" +
        '}\n' +
        `<${tag}>\n  <template shadowrootmode="open"><b>hi</b></template>\n</${tag}>\n`,
    );

  it('declares it from the shadow root, and releases it in r()', () => {
    const src = withEmit('x-emitter');
    // From the adapter, not from a fourth position in `$props`: the shadow root already
    // carries its host on both branches, so nothing about the contract had to move.
    expect(src).toContain('let $host = $dom.host($shadow);');
    expect(controller(src)).toContain('$shadow = $host = null;');
  });

  it('emits nothing at all for a component that neither emits nor subscribes', () => {
    // A chunk under 1 kB is what keeps INP flat on a cache miss (§3.7): a reference nobody
    // reads is not free, it is a line every instance of the tag downloads.
    // `app-card` has a listener of its own and still needs no host: a `@evento` takes the
    // node, and only a `bus:` or an `emit` reaches for the host.
    expect(chunk('app-card')).not.toContain('$host');
  });
});

/**
 * The component's OWN reactivity (§4.5). Until this landed, a signal a component declared
 * and read in its own template had no consumer at all: `set()` moved the value, `$a()` was
 * only ever reached from the parent's `u`, and the view stayed as the server painted it.
 */
describe('emitComponentClientModule — a component subscribes its own signals', () => {
  /** One component, alone in its graph, with the given `@code` body and template. */
  const own = (code: string, template: string): string => {
    const io = memoryIo({
      '/page.fud':
        '<link rel="component" href="./x-own.fud">\n' +
        '<html><head></head><body><x-own></x-own></body></html>\n',
      '/x-own.fud':
        `@code {\n  import { signal, computed } from '@fudic/core';\n${code}}\n` +
        `<x-own>\n  <template shadowrootmode="open">${template}</template>\n</x-own>\n`,
    });
    const g = resolveComponents('/page.fud', io);
    return emitComponentClientModule(g, g.components.get('x-own')!, {});
  };

  it('renews the rendering pass on every signal it declares', () => {
    const src = own('    const n = signal(0);\n', '<span>@(n())</span>');
    expect(src).toContain(
      "import { FudicElement, subscribe as $sub, written as $written, owned as $owned } from '@fudic/core';",
    );
    expect(src).toContain('const $u = () => { $a(); };');
    expect(src).toContain('$d.push($sub(n, $u));');
    // A write that came before the hookup (an `effect` of the `@code` runs with the factory)
    // notified nobody: the pass is renewed once, if any of its own signals was written — and
    // what `h` recorded is forgotten first, or the pass would find it already applied.
    expect(src).toContain('if ($written(n)) { for (const $i of [0]) delete $w[$i]; $u(); }');
    // `u` runs the same body, so a value that moves by prop and one that moves by signal
    // cannot be applied differently.
    expect(src).toContain('u: () => { $u(); },');
  });

  it('hooks up in $s(), so `h` still paints nothing', () => {
    const src = own('    const n = signal(0);\n', '<span>@(n())</span>');
    const hook = src.slice(src.indexOf('const $s = () => {'), src.indexOf('const $a'));
    expect(hook).toContain('$d.push($sub(n, $u));');
    // `$sub` never delivers on subscribe, which is what lets the hookup sit on the path
    // `h` takes without rewriting a single text node inside the gesture INP measures.
    const adopt = src.slice(src.indexOf('h: () => {'), src.indexOf('u: () =>'));
    expect(adopt).toContain('$s();');
    expect(adopt).not.toContain('$a();');
  });

  it('subscribes the signal under a computed, and never the computed itself', () => {
    // A derived value has no subscribers of its own — that is the whole point of pull — so
    // the leaf is the channel, and subscribing both would run the pass twice per `set`.
    const src = own(
      '    const n = signal(0);\n    const double = computed(() => n() * 2);\n',
      '<span>@(double())</span>',
    );
    expect(src).toContain('$d.push($sub(n, $u));');
    expect(src).not.toContain('$sub(double');
  });

  it('emits no channel for a signal the view never renders', () => {
    // Nothing to renew: no value write and no construct means a `set` has nothing to change,
    // and a subscription for it would be a line every instance of the tag downloads.
    const src = own('    const n = signal(0);\n    function bump() { n.set(n() + 1); }\n', '<b>hi</b>');
    // `$owned` stays: the `@code` declares a signal, which is author code (SDD-68).
    expect(src).toContain("import { FudicElement, owned as $owned } from '@fudic/core';");
    expect(src).not.toContain('$sub');
    expect(src).not.toContain('const $u =');
  });

  it('drives a construct, not just a value write', () => {
    const src = own('    const on = signal(true);\n', '<b>@if (on()) { si }</b>');
    expect(src).toContain('const $u = () => { $a(); $u0(); };');
    expect(src).toContain('$d.push($sub(on, $u));');
  });
});

/**
 * Prop drilling (§4.6). A component two levels below the signal holds its value as a PROP,
 * and a prop is not a constant: it is reassigned by `u`, and right after that is when the
 * child has to be told. Reading "not a signal" as "cannot move" is what stopped the chain
 * at depth one — the root updated its child, and the grandchild never heard again.
 */
describe('emitComponentClientModule — a value that moves without a signal', () => {
  const GRAND =
    '@code {\n  const { value = 0 } = props<{ value?: number }>();\n}\n' +
    '<x-grand>\n  <template shadowrootmode="open"><span>@value</span></template>\n</x-grand>\n';

  /** `x-mid` receives `value` as a prop and hands `attrs` down to `x-grand`. */
  const middle = (attrs: string, code = ''): string => {
    const io = memoryIo({
      '/page.fud':
        '<link rel="component" href="./x-mid.fud">\n' +
        '<html><head></head><body><x-mid></x-mid></body></html>\n',
      '/x-mid.fud':
        '<link rel="component" href="./x-grand.fud">\n' +
        '@code {\n  const { value = 0 } = props<{ value?: number }>();\n' +
        `  import { signal } from '@fudic/core';\n${code}}\n` +
        '<x-mid>\n  <template shadowrootmode="open">' +
        `<span>@value</span><x-grand ${attrs}></x-grand>` +
        '</template>\n</x-mid>\n',
      '/x-grand.fud': GRAND,
    });
    const g = resolveComponents('/page.fud', io);
    return emitComponentClientModule(g, g.components.get('x-mid')!, {});
  };

  it('hands the child its value again in the update pass', () => {
    const src = middle('.value="@value"');
    // Once at hookup, whichever way this instance came alive…
    expect(src.slice(src.indexOf('const $s = () => {'), src.indexOf('return {'))).toContain(
      '$n1.u([, , (value)]);',
    );
    // …and once per pass, recomposed from the binding `u` has just reassigned. That is what
    // makes the chain advance one hop per level, however deep it goes.
    expect(src).toContain(
      'u: ($p) => { if (2 in $p) value = $p[2] ?? (0); $a(); $n1.u([, , (value)]); },',
    );
  });

  it('does the same for a compound expression that reads a signal', () => {
    // `@(n() + 1)` is not a bare name, so it has no signal to hook a sparse channel onto.
    // The pass renews it — and the pass is subscribed to `n`, so it runs.
    const src = middle('.value="@(n() + 1)"', '    const n = signal(0);\n');
    expect(src).toContain('const $u = () => { $a(); $n1.u([, , (n() + 1)]); };');
    expect(src).toContain('$d.push($sub(n, $u));');
  });

  it('stays quiet for a child whose values cannot move', () => {
    // `const` in the sense decision 142 means: crossed once, already in the markup the
    // server painted. A channel for it would be scaffolding around a value that is fixed.
    const src = middle('.value="@(1 + 1)"');
    expect(src).not.toContain('$n1.u(');
  });
});

describe('emitComponentClientModuleMapped', () => {
  it('anchors an interpolation back to its offset in the .fud', () => {
    const comp = graph.components.get('app-card')!;
    const out = emitComponentClientModuleMapped(graph, comp);
    expect(out.code).toBe(emitComponentClientModule(graph, comp));
    expect(out.missingAssets).toEqual([]);
    expect(out.mappings.length).toBeGreaterThan(0);
    const mapped = out.mappings.map((m) => comp.source.slice(m.sourceOffset, m.sourceOffset + 5));
    expect(mapped).toContain('title'); // the `@title` of the <h2>
  });
});
