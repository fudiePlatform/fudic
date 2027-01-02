/**
 * SDD-34 acceptance criteria §6.7–§6.8: what the two branches emit for a `control`.
 *
 * The two are asserted together on purpose. The server paints the markup and the client adopts
 * it, so an error slot one of them writes and the other does not is a node of difference
 * between the two trees — and a hydration that adopts nothing. Every criterion here that names
 * an id, an attribute or a node is checked on BOTH outputs.
 */

import { describe, expect, it } from 'vitest';
import {
  emitComponentModule,
  emitComponentClientModule,
  resolveComponents,
  hydratableTags,
} from '../../src/emit/index.js';
import { memoryIo } from './_support.js';

/** A one-component graph whose template is the given markup, with a form imported as a slice. */
/**
 * The literal attributes a module writes, as `name=value`: on the server those of its static
 * pieces and of the start tags it builds (SDD-95 §4.1–§4.2), on the client the `setAttr` calls
 * and the attributes of its templates (SDD-85 §4.1) — a literal is part of the HTML both branches
 * write, and asking both the same question is what these nets are about.
 */
function literals(out: string): string[] {
  const found: string[] = [];
  const pair = /(?:'([^']*)'|"([^"]*)"), (?:'([^']*)'|"([^"]*)")\)/u.source;
  for (const m of out.matchAll(new RegExp(`(?:setAttr\\(\\$n\\d+, |\\$[th]\\d+\\.set\\()${pair}`, 'gu'))) {
    found.push(`${m[1] ?? m[2]}=${m[3] ?? m[4]}`);
  }
  const html = [...out.matchAll(/\$template(?:In)?`((?:[^`\\]|\\.)*)`/gu)].map((t) => t[1]!);
  const table = /const \$S = statics\((.*)\);/u.exec(out);
  if (table !== null) html.push(...(JSON.parse(`[${table[1]}]`) as string[]));
  for (const t of html) for (const a of t.matchAll(/\s([^\s="<>]+)="([^"]*)"/gu)) found.push(`${a[1]}=${a[2]}`);
  return found;
}

function emit(
  template: string,
  code = "  import { f } from './user.form.js';",
): { server: string; client: string; hydratable: ReadonlySet<string> } {
  const io = memoryIo({
    '/home.fud':
      '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./m.fud">\n',
    '/m.fud':
      '<link rel="component" href="./app-input.fud">\n' +
      `@code {\n${code}\n}\n<m-el>\n  <template shadowrootmode="open">${template}</template>\n</m-el>\n`,
    '/app-input.fud':
      '@code {\n  const { ctrl } = props<{ ctrl?: unknown }>();\n}\n' +
      '<app-input>\n  <template shadowrootmode="open" formassociated><input control="@ctrl"></template>\n</app-input>\n',
  });
  const graph = resolveComponents('/home.fud', io);
  const comp = graph.components.get('m-el')!;
  return {
    server: emitComponentModule(graph, comp),
    client: emitComponentClientModule(graph, comp),
    hydratable: hydratableTags(graph),
  };
}

/**
 * The CHILD of the same graph: `app-input`, whose `<input control="@ctrl">` names a node it
 * does not own. It is emitted from the same fixture the parent is, so what one crosses and
 * what the other binds are two halves of one file.
 */
function emitChild(): string {
  const io = memoryIo({
    '/home.fud':
      '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./m.fud">\n',
    '/m.fud':
      '<link rel="component" href="./app-input.fud">\n' +
      '<m-el>\n  <template shadowrootmode="open"><app-input control="@f.body"></app-input></template>\n</m-el>\n',
    // Two props on purpose: `name` is the one that goes on the HOST so a foreign `<form>`
    // picks the entry up, and it is also what makes the rebind guard say something — a
    // component with one prop cannot show that the OTHER props do not re-make the binding.
    '/app-input.fud':
      '@code {\n  const { ctrl, name } = props<{ ctrl?: unknown; name?: string }>();\n}\n' +
      '<app-input>\n  <template shadowrootmode="open" formassociated><input control="@ctrl"></template>\n</app-input>\n',
  });
  const graph = resolveComponents('/home.fud', io);
  return emitComponentClientModule(graph, graph.components.get('app-input')!);
}

/**
 * The same child, with the SHAPE of its binding coming from a prop too: `<input type="@type">`.
 *
 * The canonical control-component of §3.1, which is one component for every shape of `<input>`
 * rather than one per shape. Both halves of the call can move now — the node and the `type` —
 * and the second is the one that is only visible from here: the `type` arrives through `u` like
 * any other prop, and a binding chosen from a stale one is a `bindText` on a checkbox.
 */
function emitDynamicChild(typeValue = '@type'): string {
  const io = memoryIo({
    '/home.fud':
      '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./m.fud">\n',
    '/m.fud':
      '<link rel="component" href="./app-input.fud">\n' +
      '<m-el>\n  <template shadowrootmode="open"><app-input control="@f.body" .type="@k"></app-input></template>\n</m-el>\n',
    '/app-input.fud':
      '@code {\n  const { ctrl, type } = props<{ ctrl?: unknown; type?: string }>();\n}\n' +
      `<app-input>\n  <template shadowrootmode="open" formassociated><input type="${typeValue}" control="@ctrl"></template>\n</app-input>\n`,
  });
  const graph = resolveComponents('/home.fud', io);
  return emitComponentClientModule(graph, graph.components.get('app-input')!);
}

const OTHER_BINDS = ['bindCheckbox', 'bindNumber', 'bindRadio', 'bindSelectMultiple'] as const;

// ---------------------------------------------------------------------------
// §6.7 — six functions, and a chunk that names exactly one of them
// ---------------------------------------------------------------------------

describe('§6.7 — the switch is spent at compile time', () => {
  it.each([
    ['<input control="@f.title">', 'bindText'],
    ['<textarea control="@f.body"></textarea>', 'bindText'],
    ['<input type="number" control="@f.qty">', 'bindNumber'],
    ['<input type="range" control="@f.qty">', 'bindNumber'],
    ['<input type="checkbox" control="@f.ok">', 'bindCheckbox'],
    ['<select control="@f.tone"></select>', 'bindSelect'],
    ['<select multiple control="@f.tags"></select>', 'bindSelectMultiple'],
  ])('%s calls %s', (markup, bind) => {
    const { client } = emit(markup);
    expect(client).toContain(`import { ${bind} } from '@fudic/forms/dom';`);
    expect(client).toContain(`${bind}(`);
  });

  it('a DYNAMIC type calls `bindByType`, with the shape read off the element', () => {
    // The one binding chosen at runtime, and the argument comes from the DOM rather than from
    // the author's expression: the attribute is already written by the time `$s` runs on the
    // create path, the server painted it on the adopt path, and `u` applies the values before
    // calling `$cb`. So the element is the one place the answer is guaranteed current.
    const { client } = emit(
      '<input type="@t" control="@f.title">',
      "  import { f } from './user.form.js';\n  const t = 'number';",
    );
    expect(client).toContain(`import { bindByType } from '@fudic/forms/dom';`);
    expect(client).toMatch(/bindByType\(\$n\d+, f\.title, null, \$n\d+\.type\)/u);
  });

  it('and the page that never writes one still names none of it', () => {
    // Where the bill lands is the whole argument for allowing the dispatch at all.
    const { client } = emit('<input type="text" control="@f.title">');
    expect(client).not.toContain('bindByType');
  });

  it('a chunk with one text field does not name the other five, nor their modules', () => {
    const { client } = emit('<input type="text" control="@f.title">');
    for (const other of [...OTHER_BINDS, 'bindSelect']) {
      expect(client).not.toContain(other);
    }
    expect(client).not.toContain('bind-checkbox');
    expect(client).not.toContain('@fudic/forms/dom/');
  });

  it('a component with no control imports nothing from `@fudic/forms/dom`', () => {
    const { client, server } = emit('<p>hola</p>', '');
    expect(client).not.toContain('@fudic/forms');
    expect(server).not.toContain('@fudic/forms');
  });

  it('groups three radios into ONE call with the list', () => {
    const { client } = emit(
      ['a', 'b', 'c'].map((v) => `<input type="radio" value="${v}" control="@f.tone">`).join(''),
    );
    expect(client.match(/bindRadio\(/gu)).toHaveLength(1);
    expect(client).toMatch(/bindRadio\(\[\$n\d+, \$n\d+, \$n\d+\]/u);
  });

  it('a date has its own binding, and the server paints it as its type shows it', () => {
    const { client, server } = emit('<input type="date" control="@f.tone">');
    expect(client).toMatch(/bindDate\(\$n\d+, f\.tone, null\)/u);
    expect(server).toContain('declaredOf(f.tone, "date")');
  });

  it('binds a `role="radiogroup"` once, whole, with its radios in a loop', () => {
    const { client, server } = emit(
      '<fieldset role="radiogroup" control="@f.tone">@foreach (const v of ["a", "b"]) key (v) { <input type="radio" name="tone" value=@v> }<input type="checkbox"></fieldset><p error="@f.tone"></p>',
    );
    expect(client).toMatch(/bindRadioGroup\(\$n\d+, f\.tone, \$n\d+\)/u);
    expect(client).not.toContain('bindRadio(');
    expect(server).toContain('declaredOf(f.tone) === (v)');
    expect(literals(server).filter((a) => a === 'aria-describedby=fud-e-f-tone')).toHaveLength(1);
    // What is wrong is said on the group, and not on each radio.
    expect(server.match(/aria-invalid/gu)).toHaveLength(1);
  });

  it('binds a slider with its other end once, and says what is wrong on the first', () => {
    const { client, server } = emit('<p><input type="range" data-ranges control="@f.tone"><input type="range"></p>');
    expect(client.match(/bindRanges\(/gu)).toHaveLength(1);
    expect(client).toMatch(/bindRanges\(\$n\d+, f\.tone, null\)/u);
    expect(server.match(/aria-invalid/gu)).toHaveLength(1);
  });

  it('a `<form>` binds state and a `<fieldset>` binds a group', () => {
    const { client } = emit('<form control="@f"><fieldset control="@f.seo"></fieldset></form>');
    expect(client).toContain("import { bindForm, bindGroup } from '@fudic/forms/dom';");
    expect(client).toMatch(/bindGroup\(\$n\d+, f\.seo, null\)/u);
  });

  it('binds inside an `@if`, into that block’s own hookup', () => {
    // A block is a walk of its own with its own nodes and its own `$d`: the binding has to
    // land in that closure, not in the component's (SDD-30 §3.1).
    const { client } = emit(
      '@if (true) { <input control="@f.title"><small error="@f.title"></small> }',
    );
    expect(client).toContain("import { bindText } from '@fudic/forms/dom';");
    expect(client).toMatch(/bindText\(\$n\d+, f\.title, \$n\d+\)/u);
    // The block tracks its roots, the marker among them: it is a node the block owns and has
    // to be able to take away.
    expect(client.match(/\$r\.push\(/gu)!.length).toBeGreaterThan(1);
  });

  it('a component tag calls nothing: the reference crosses instead (decision 112)', () => {
    const { client } = emit('<app-input control="@f.body"></app-input>');
    expect(client).not.toContain('@fudic/forms/dom');
    expect(client).not.toContain('data-fud-err');
  });

  it('the reference crosses as the `ctrl` prop, by REFERENCE and with no `u` (§6.2)', () => {
    const { client, server } = emit('<app-input control="@f.body"></app-input>');
    // Handed over ONCE, at hookup, as the object itself — not a read of it. It is the `ref`
    // shape of BUG-24: parent and child hold the same node, so there is nothing to reforward.
    expect(client).toMatch(/\$n\d+\.u\(\[, , f\.body\]\);/u);
    expect(client).not.toContain('$sub(f.body');
    // On the server there is no cable at all: the child's `render` is a call in this process.
    expect(server).toContain('{ "ctrl": f.body }');
  });

  it('no `u` pass is emitted for it: the child is beside the parent, not downstream', () => {
    const { client } = emit('<app-input control="@f.body"></app-input>');
    // The handover is in `$s`, which both `c` and `h` run. The update pass has no slot for
    // it — writing into the node does not repaint the parent (decision 151 intact).
    const update = client.slice(client.indexOf('u: ('), client.indexOf('r: ('));
    expect(update).not.toContain('f.body');
  });

  it('the child binds the crossed node from `$cb`, and not from the hookup', () => {
    // The other end of decision 112, and the reason it needs one at all: the cascade hooks a
    // child up in POST-ORDER, before the parent composes what it hands over, so `ctrl` is
    // still empty when `$s` runs. Binding there would bind nothing — and, with no guard,
    // would call `bindText` with `null` and throw inside the hydration.
    const child = emitChild();
    expect(child).toContain('const $cd = []');
    expect(child).toContain('const $cb = () => {');
    // Read ONCE into a name of its own: the guard and the argument have to be the same
    // evaluation of the author's expression.
    expect(child).toContain('const $fc0 = ctrl;');
    expect(child).toMatch(/\$fc0 && \$cd\.push\(bindText\(/u);
    // And nothing of it in `$s` beyond the call that runs it.
    expect(child).toContain('$cb();');
    expect(child).not.toContain('$d.push(bindText(');
  });

  it('`$cb` undoes its own previous work, so the second call replaces the first', () => {
    const child = emitChild();
    const body = child.slice(child.indexOf('const $cb'), child.indexOf('const $s'));
    expect(body).toContain('for (const $x of $cd) $x();');
    expect(body).toContain('$cd.length = 0;');
  });

  it('`u` re-makes it, and only when THAT prop is the one that moved', () => {
    const child = emitChild();
    const update = child.slice(child.indexOf('u: ('), child.indexOf('r: ('));
    // `ctrl` is the first prop, so slot 2 — presence, like every other guard: a sparse
    // payload says what moved, and a prop nobody named must not cost a rebind.
    expect(update).toContain('if (2 in $p) $cb();');
    // And the sibling prop is not in it: a rebind tears listeners down and puts them back,
    // so a `name` that moved must not cost the `<input>` its binding.
    expect(update).not.toContain('3 in $p) $cb()');
  });

  it('a `type` that is a prop re-makes the binding too, not only the node', () => {
    // The other half of decision 109: with `bindByType` the SHAPE of the call is read off the
    // element, and the element's `type` is a prop the parent sends. A rebind that watched only
    // the node would leave a `<input type="number">` bound as text until the node moved.
    const child = emitDynamicChild();
    const update = child.slice(child.indexOf('u: ('), child.indexOf('r: ('));

    expect(child).toContain('const $cb = () => {');
    expect(child).toContain('bindByType(');
    // `ctrl` is slot 2 and `type` slot 3: either one moving is a reason to rebind, and ONE
    // guard for the two, so a payload carrying both does not rebind twice.
    expect(update).toContain('if (2 in $p || 3 in $p) $cb();');
    // And after the attributes are applied: the call reads the `type` off the element.
    expect(update.indexOf('$a();')).toBeLessThan(update.indexOf('$cb();'));
  });

  it('finds the prop past the literal half of a value that mixes the two', () => {
    // A stray space is enough to make the value two parts — a literal run and an expression —
    // and it is still a type the compiler cannot read, so it is still dynamic. The prop is in
    // the second half: a reader that stopped at the first part would bind once and never rebind.
    const child = emitDynamicChild(' @type');
    const update = child.slice(child.indexOf('u: ('), child.indexOf('r: ('));

    expect(child).toContain('bindByType(');
    expect(update).toContain('if (2 in $p || 3 in $p) $cb();');
  });

  it('`r` disposes them: they are the one list emptied while the instance lives', () => {
    const child = emitChild();
    const release = child.slice(child.indexOf('r: ('));
    expect(release).toContain('$cd.forEach((d) => d());');
    expect(release).toContain('$d.forEach((d) => d());');
  });

  it('a node that is NOT a prop is bound at hookup, with no `$cb` anywhere', () => {
    // The form of `m-el` comes from a neutral import: it is there when the factory runs, it
    // cannot be replaced by an update, and it pays for none of the machinery above.
    const { client } = emit('<input control="@f.title">');
    expect(client).toContain('$d.push(bindText(');
    expect(client).not.toContain('$cb');
    expect(client).not.toContain('$cd');
  });

  it('an unsupported element emits no binding at all, and the file still emits', () => {
    const { client, server } = emit('<input type="submit" control="@f.go"><p>resto</p>');
    expect(client).not.toContain('@fudic/forms/dom');
    expect(client).not.toContain('data-fud-err');
    // The rest of the file is there: the emit reports and goes on (§5).
    expect(server).toContain('<p>resto</p>');
  });
});

// ---------------------------------------------------------------------------
// §6.8 — the markup: no `control`, a stable slot, `aria-describedby` always
// ---------------------------------------------------------------------------

describe('§6.8 — the message lives in the author’s marker (BUG-41 §4.3)', () => {
  it('neither `control` nor `error` survives to the HTML, on either branch', () => {
    const { server, client } = emit('<input control="@f.title"><p error="@f.title"></p>');
    for (const out of [server, client]) {
      expect(out).not.toContain("'control'");
      expect(out).not.toContain('"control"');
      expect(out).not.toContain("'error'");
      expect(out).not.toContain('"error"');
    }
  });

  it('without a marker the compiler writes no element and no `aria-describedby` (criterion 14)', () => {
    const { server, client } = emit('<input control="@f.title">');
    for (const out of [server, client]) {
      expect(out).not.toContain('aria-describedby');
      expect(out).not.toContain("$dom.element('span')");
      expect(out).not.toContain('data-fud-err');
    }
    expect(client).toMatch(/bindText\(\$n\d+, f\.title, null\)/u);
  });

  it('both branches give the marker the same derived id, and point at it (criterion 13)', () => {
    const { server, client } = emit('<input control="@f.seo.canonical"><p error="@f.seo.canonical"></p>');
    const id = 'fud-e-f-seo-canonical';
    expect(server).toContain(`<input aria-describedby=\\"${id}\\"`);
    expect(server).toContain(`<p id=\\"${id}\\">`);
    expect(client).toContain(`<input aria-describedby="${id}"><p id="${id}"></p>`);
  });

  it('the marker goes where the author put it — before the field too (criterion 13)', () => {
    const { server, client } = emit('<small error="@f.title"></small><input control="@f.title">');
    expect(server).toContain('<small id=\\"fud-e-f-title\\">');
    expect(server).toContain('</small><input aria-describedby=\\"fud-e-f-title\\"');
    expect(client).toContain('<small id="fud-e-f-title"></small><input aria-describedby="fud-e-f-title">');
    // The call waited for the marker it names, and names the element and the marker both.
    expect(client).toContain('$n1 && $n0 && $d.push(bindText($n1, f.title, $n0));');
  });

  it('the author’s own description is kept, and the error comes after it, on both branches', () => {
    const { server, client } = emit(
      '<input aria-describedby="hint" control="@f.title"><small id="hint">Short.</small><p error="@f.title"></p>',
    );
    for (const out of [server, client]) {
      expect(literals(out).filter((a) => a.startsWith('aria-describedby=')).at(-1)).toBe('aria-describedby=hint fud-e-f-title');
    }
  });

  it('a description that already names the marker names it once', () => {
    const { server, client } = emit('<input aria-describedby="mine" control="@f.title"><p id="mine" error="@f.title"></p>');
    for (const out of [server, client]) {
      expect(literals(out)).toContain('aria-describedby=mine');
      expect(out).not.toContain('mine mine');
    }
  });

  it('the author’s own static id is kept, and pointed at (criterion 13)', () => {
    const { server, client } = emit('<input control="@f.title"><p id="mine" error="@f.title"></p>');
    for (const out of [server, client]) {
      expect(literals(out)).toContain('aria-describedby=mine');
      expect(out).not.toContain('fud-e-f-title');
    }
  });

  it('the id comes from the NODE, not from a counter: order does not move it', () => {
    const markup = (a: string, b: string): string =>
      `<input control="@f.${a}"><i error="@f.${a}"></i><input control="@f.${b}"><i error="@f.${b}"></i>`;
    const first = emit(markup('a', 'b'));
    const second = emit(markup('b', 'a'));
    for (const out of [first.server, first.client, second.server, second.client]) {
      expect(out).toContain('fud-e-f-a');
      expect(out).toContain('fud-e-f-b');
    }
  });

  it('every radio of a group points at the ONE marker (criterion 15)', () => {
    const { server, client } = emit(
      ['a', 'b'].map((v) => `<input type="radio" value="${v}" control="@f.tone">`).join('') +
        '<p error="@f.tone"></p>',
    );
    for (const out of [server, client]) {
      expect(literals(out).filter((a) => a === 'aria-describedby=fud-e-f-tone')).toHaveLength(2);
      expect(literals(out).filter((a) => a === 'id=fud-e-f-tone')).toHaveLength(1);
    }
    expect(client).toMatch(/bindRadio\(\[\$n0, \$n1\], f\.tone, \$n2\)/u);
  });

  it('the server writes `aria-invalid` and the message when the form renders with errors', () => {
    const { server } = emit('<input control="@f.title"><p error="@f.title"></p>');
    expect(server).toMatch(/if \(f\.title\.touched\(\) && f\.title\.errors\(\)\) \$w\.s\(\$S\[\d+\]\);/u);
    expect(server).toContain('" aria-invalid=\\"true\\""');
    expect(server).toContain("const $e = (f.title.touched() ? f.title.message() : '');");
    expect(server).toContain('if ($e) $w.text($e);');
    // The text is the model's own: nothing to import for it, only for the value of the field.
    expect(server.match(/.*'@fudic\/forms'.*/gu)).toEqual(["import { declaredOf } from '@fudic/forms';"]);
  });

  it('the client writes NEITHER: they follow the errors, so the effect owns them', () => {
    const { client } = emit('<input control="@f.title"><p error="@f.title"></p>');
    expect(client).not.toContain('aria-invalid');
    expect(client).not.toContain('message()');
  });

  it('a `<form>`’s summary sits INSIDE it and is a polite live region (criterion 16, BUG-42 criterion 17)', () => {
    const { server, client } = emit('<form control="@f"><div summary="@f"></div></form>');
    for (const out of [server, client]) {
      expect(literals(out)).toEqual(expect.arrayContaining(['id=fud-s-f', 'aria-live=polite', 'aria-describedby=fud-s-f']));
    }
    expect(server).toContain('<form aria-describedby=\\"fud-s-f\\"');
    expect(client).toContain('<form aria-describedby="fud-s-f" novalidate=""><div id="fud-s-f" aria-live="polite">');
    expect(server).toContain('const $l = summaryEntriesOf(f, "fud-s-f", null);');
    expect(server).toContain("import { summaryEntriesOf } from '@fudic/forms';");
    expect(client).toMatch(/bindForm\(\$n0, f, \$n1\)/u);
  });

  it('an `aria-live` the author wrote is not overwritten (criterion 16)', () => {
    const { server, client } = emit(
      '<form control="@f"><div aria-live="assertive" summary="@f"></div></form>',
    );
    for (const out of [server, client]) {
      expect(out).not.toContain("'aria-live', 'polite'");
    }
  });

  it('a bound `<form>` gets `novalidate`: the browser must not stop the submit first', () => {
    const { server, client } = emit('<form control="@f"></form><input control="@f.title">');
    expect(server).toContain('<form novalidate=\\"\\">');
    expect(client).toMatch(/<form [^>]*novalidate=""/u);
    for (const out of [server, client]) {
      // Only the form: a field has no constraint validation of its own to switch off.
      expect(literals(out).filter((a) => a === 'novalidate=')).toHaveLength(1);
    }
  });

  it('a `novalidate` the author wrote is not written twice', () => {
    const { server, client } = emit('<form novalidate control="@f"></form>');
    for (const out of [server, client]) {
      expect(out).not.toContain(`'novalidate', ''`);
    }
  });

  it('a group’s summary gets its list and a live region, and the group points at it', () => {
    const { server, client } = emit('<fieldset control="@f.seo"><div summary="@f.seo"></div></fieldset>');
    expect(server).toContain('const $l = summaryEntriesOf(f.seo, "fud-s-f-seo", null);');
    for (const out of [server, client]) expect(literals(out)).toContain('aria-live=polite');
    expect(client).toMatch(/bindGroup\(\$n0, f\.seo, \$n1\)/u);
  });
});

// ---------------------------------------------------------------------------
// §4.8 — a form is level 3
// ---------------------------------------------------------------------------

describe('§4.8 — a control makes the component hydrate', () => {
  it('a template whose only hookup is a `control` is hydratable', () => {
    expect(emit('<input control="@f.title">').hydratable.has('m-el')).toBe(true);
  });

  it('the same template without it is not', () => {
    expect(emit('<input>', '').hydratable.has('m-el')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// BUG-42 §4.2, §4.7, §4.9 — `summary`, `fields`, and a marker beside a control-component
// ---------------------------------------------------------------------------

describe('BUG-42 — a summary with `fields` (criterion 18)', () => {
  const TEMPLATE =
    '<form control="@f"><div summary="@f" fields></div>' +
    '<input id="nom" control="@f.name"><small error="@f.name"></small>' +
    '<input control="@f.alias">' +
    '<app-input control="@f.email"></app-input>' +
    '<fieldset control="@f.acceso"><input control="@f.acceso.clave"></fieldset>' +
    '<input id="@dyn" control="@f.web"></form>';

  it('takes `fields` out of the HTML and makes the summary focusable', () => {
    const { server, client } = emit(TEMPLATE);
    for (const out of [server, client]) {
      expect(literals(out).some((a) => a.startsWith('fields='))).toBe(false);
      expect(literals(out)).toContain('tabindex=-1');
    }
  });

  it('hands the map path → id over, with the derived id where the author wrote none', () => {
    const { server, client } = emit(TEMPLATE);
    const links =
      '{"name":"nom","alias":"fud-c-f-alias","email":"fud-c-f-email","acceso":"fud-c-f-acceso","acceso.clave":"fud-c-f-acceso-clave"}';
    expect(server).toContain(`summaryEntriesOf(f, "fud-s-f", ${links})`);
    // The same map is the ids of the form's fields, sixth (BUG-51): every field here has one.
    expect(client).toContain(`bindForm($n0, f, $n1, ${links}, undefined, ${links})`);
    for (const out of [server, client]) {
      expect(literals(out)).toContain('id=fud-c-f-alias');
      // A dynamic id cannot be linked to.
      expect(out).not.toContain('fud-c-f-web');
    }
  });

  it('describes each listed field with no marker of its own by its entry — on the host of a control-component too', () => {
    const { server, client } = emit(TEMPLATE);
    for (const out of [server, client]) {
      expect(literals(out)).toEqual(
        expect.arrayContaining([
          'aria-describedby=fud-s-f-alias',
          'aria-describedby=fud-s-f-email',
          'aria-describedby=fud-s-f-acceso-clave',
          // A field with its own marker keeps pointing at it.
          'aria-describedby=fud-e-f-name',
        ]),
      );
      expect(out).not.toContain('fud-s-f-name');
    }
  });

  it('a radio group links from its first radio', () => {
    const { server } = emit(
      '<form control="@f"><div summary="@f" fields></div>' +
        '<input type="radio" id="r1" control="@f.t"><input type="radio" id="r2" control="@f.t"></form>',
    );
    expect(server).toContain('{"t":"r1"}');
  });

  it('`fields` on an element with no summary is an attribute like any other', () => {
    const { server } = emit('<div fields></div>');
    expect(literals(server)).toContain('fields=');
  });
});

describe('BUG-42 — a marker beside a control-component (criterion 22)', () => {
  it('describes the host and writes its message with `bindMessage`', () => {
    const { server, client } = emit(
      '<form control="@f"><app-input control="@f.email"></app-input><app-error error="@f.email"></app-error></form>',
    );
    for (const out of [server, client]) {
      expect(literals(out)).toEqual(expect.arrayContaining(['aria-describedby=fud-e-f-email', 'id=fud-e-f-email']));
    }
    expect(server).toContain("f.email.touched() ? f.email.message() : ''");
    expect(client).toContain("import { bindForm, bindMessage } from '@fudic/forms/dom';");
    expect(client).toMatch(/\$n\d+ && \$d\.push\(bindMessage\(\$n\d+, f\.email\)\);/u);
  });

  /**
   * The marker on the HOST of a component, as `app-error` is in the example: the id the input is
   * described by has to land on that host, and the message the server had goes into its light
   * DOM, where the component's `<slot>` paints it.
   */
  it('a marker that is itself a component host gets its id, on both branches, and its text in the light DOM', () => {
    const io = memoryIo({
      '/home.fud':
        '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./m.fud">\n',
      '/m.fud':
        '<link rel="component" href="./app-input.fud">\n<link rel="component" href="./app-error.fud">\n' +
        "@code {\n  import { f } from './user.form.js';\n}\n<m-el>\n  <template shadowrootmode=\"open\">" +
        '<form control="@f"><div summary="@f" fields></div>' +
        '<app-input control="@f.email"></app-input><app-error error="@f.email"></app-error>' +
        '<app-error summary="@f"></app-error></form></template>\n</m-el>\n',
      '/app-input.fud':
        '@code {\n  const { ctrl } = props<{ ctrl?: unknown }>();\n}\n' +
        '<app-input>\n  <template shadowrootmode="open" formassociated><input control="@ctrl"></template>\n</app-input>\n',
      '/app-error.fud': '<app-error>\n  <template shadowrootmode="open"><slot></slot></template>\n</app-error>\n',
    });
    const graph = resolveComponents('/home.fud', io);
    const comp = graph.components.get('m-el')!;
    const server = emitComponentModule(graph, comp);
    const client = emitComponentClientModule(graph, comp);
    for (const out of [server, client]) {
      expect(literals(out)).toEqual(expect.arrayContaining(['id=fud-e-f-email', 'aria-describedby=fud-e-f-email']));
    }
    expect(server).toContain("f.email.touched() ? f.email.message() : ''");
    expect(client).toMatch(/\$n\d+ && \$d\.push\(bindMessage\(\$n\d+, f\.email\)\);/u);
  });
});

describe('BUG-42 — a view that reads through an imported form (§4.3)', () => {
  it('watches the expression, because the form itself is not a source', () => {
    const { client } = emit(
      '<form control="@f"><input control="@f.name"><button disabled="@(!f.$valid())">x</button></form>',
    );
    expect(client).toContain('$d.push($subIf(f, $u));');
    expect(client).toContain('$d.push($sub(() => ((!f.$valid())), $u));');
    expect(client).toContain('subscribe as $sub');
  });

  it('leaves a bare imported name to `$subIf`, and follows a member of a local (finding 84)', () => {
    const { client } = emit(
      '<p>@(count())</p><p>@(local.x)</p>',
      "  import { count } from './store.js';\n  const local = { x: 1 };",
    );
    expect(client).toContain('$d.push($subIf(count, $u));');
    expect(client).not.toContain('$sub(() => ((count()))');
    // A local may hold a service's signals, which the emit cannot see: what reads through it is followed.
    expect(client).toContain("$d.push($sub(() => (String((local.x) ?? '')), $u));");
  });

  // SDD-80 §8.2.34: «Comprobando…» never showed on leaving the field — nothing but the value of
  // the form woke the `@if`, and leaving it moves no value.
  it('watches what decides a construct at the root, as it watches a value', () => {
    const { client } = emit(
      '<form control="@f"><input control="@f.name">' +
        '@if (f.name.pending()) { <small>…</small> } else if (f.$pending()) { <i>…</i> }' +
        '@switch (f.name.errors()) { case f.empty: <b>x</b> default: <b>y</b> }' +
        '@foreach (const e of f.$issues()) key (e.path) { <p>@e.path</p> }' +
        '@while (f.$valid()) { <p>w</p> }' +
        '</form>',
    );
    expect(client).toContain('$d.push($sub(() => ((f.name.pending())), $u));');
    expect(client).toContain('$d.push($sub(() => ((f.$pending())), $u));');
    expect(client).toContain('$d.push($sub(() => ((f.name.errors())), $u));');
    expect(client).toContain('$d.push($sub(() => ((f.empty)), $u));');
    expect(client).toContain('$d.push($sub(() => ((() => { for (const e of f.$issues()) {} })()), $u));');
    // A `@while` with an empty body would never end: it is not watched.
    expect(client).not.toContain('$sub(() => ((f.$valid()))');
  });
});

describe('a value handed to a child through a form or a store moves (SDD-82, the summary that never painted)', () => {
  /** `m-el` hands `x-issues`, a component with nothing of its own, what `template` reads. */
  function handing(template: string, code = ''): { client: string; hydratable: ReadonlySet<string> } {
    const io = memoryIo({
      '/home.fud':
        '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./m.fud">\n<m-el></m-el>\n',
      '/m.fud':
        '<link rel="component" href="./x-issues.fud">\n' +
        `@code {\n${code}\n}\n<m-el>\n  <template shadowrootmode="open">${template}</template>\n</m-el>\n`,
      '/x-issues.fud':
        '@code {\n  const { issues = [] } = props<{ issues?: readonly unknown[] }>();\n}\n' +
        '<x-issues>\n  <template shadowrootmode="open"><p>@issues.length</p></template>\n</x-issues>\n',
    });
    const graph = resolveComponents('/home.fud', io);
    return { client: emitComponentClientModule(graph, graph.components.get('m-el')!), hydratable: hydratableTags(graph) };
  }

  it('a form the owner binds: the child hydrates, and the pass hands it the value again when the form moves', () => {
    const { client, hydratable } = handing(
      '<form control="@f"><input control="@f.name"><x-issues .issues="@f.$issues()"></x-issues></form>',
    );
    expect(hydratable.has('x-issues')).toBe(true);
    expect(client).toContain('$d.push($sub(() => ((f.$issues())), $u));');
    expect(client).toMatch(/const \$u = \(\) => \{ \$a\(\); \$n\d+\.u\(\[, , \(f\.\$issues\(\)\)\]\); \};/u);
  });

  it('a store the owner imports, read by member: the same', () => {
    // An owner that hydrates on its own: the rule is what it hands, not whether it hydrates.
    const { client, hydratable } = handing(
      '<p>@(n())</p><x-issues .issues="@store.list()"></x-issues>',
      "  import { signal } from '@fudic/core';\n  import { store } from './store.js';\n  const n = signal(0);",
    );
    expect(hydratable.has('x-issues')).toBe(true);
    expect(client).toContain('$d.push($sub(() => ((store.list())), $u));');
  });

  it('a `control` that does not open with a name binds no form by name: what it hands stays as painted', () => {
    const { hydratable } = handing('<form control="@((f))"><x-issues .issues="@f.$issues()"></x-issues></form>');
    expect(hydratable.has('x-issues')).toBe(false);
  });

  it('a member of a local constant moves nothing: the child stays as it was painted', () => {
    const { client, hydratable } = handing(
      '<x-issues .issues="@local.list"></x-issues>',
      "  import { signal } from '@fudic/core';\n  const n = signal(0);\n  const local = { list: [] };",
    );
    expect(hydratable.has('x-issues')).toBe(false);
    expect(client).not.toContain('local.list())');
  });
});
