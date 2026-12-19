/**
 * BUG-42 §6.C, criterion 21 — the bridge of a control-component (decision 132).
 *
 * The AUTHOR writes `shadowrootreferencetarget`; the compiler never chooses a field for them.
 * With it, the server writes the attribute on the template the child opens in its host, and the
 * child's class carries the same id as `static referenceTarget`, which `FudicControlElement` turns into the
 * `referenceTarget` of its `attachShadow` and the element it relays to. Without it, there is no
 * bridge and nothing is relayed.
 */

import { describe, expect, it } from 'vitest';
import {
  bridgeIds,
  emitComponentClientModule,
  emitComponentModule,
  resolveComponents,
  type ComponentGraph,
} from '../../src/emit/index.js';
import { bridgeOf } from '../../src/binding/index.js';
import { componentHtml, evalLeafModule, memoryIo } from './_support.js';

/** A page hosting `<app-input>` inside `<m-el>`, with the child's template as given. */
function graphWith(template: string): ComponentGraph {
  return resolveComponents(
    '/home.fud',
    memoryIo({
      '/home.fud':
        '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./m.fud">\n',
      '/m.fud':
        '<link rel="component" href="./app-input.fud">\n' +
        "@code {\n  import { f } from './user.form.js';\n}\n" +
        '<m-el>\n  <template shadowrootmode="open"><form control="@f"><app-input control="@f.alias"></app-input></form></template>\n</m-el>\n',
      '/app-input.fud':
        '@code {\n  const { ctrl } = props<{ ctrl?: unknown }>();\n}\n' +
        `<app-input>\n  ${template}\n</app-input>\n`,
    }),
  );
}

const child = (graph: ComponentGraph) => graph.components.get('app-input')!;

/** A control as the child reads it on the server: untouched, with no error. */
const CTRL = { touched: () => false, errors: () => null, value: () => '' };

describe('the bridge (criterion 21)', () => {
  it('points at the id the author named, on both ends', () => {
    const graph = graphWith(
      '<template shadowrootmode="open" formassociated shadowrootreferencetarget="campo">' +
        '<div><input id="campo" control="@ctrl"></div></template>',
    );
    expect(bridgeIds(graph).get('app-input')).toBe('campo');
    // The child writes its own shadow root, and with it the bridge.
    expect(emitComponentModule(graph, child(graph))).toContain(
      '$w.shadow($host, { delegatesFocus: true, referenceTarget: "campo" });',
    );
    expect(emitComponentClientModule(graph, child(graph))).toContain('static referenceTarget = "campo";');
  });

  it('any element of the template: the author decides what the bridge reaches', () => {
    const graph = graphWith(
      '<template shadowrootmode="open" formassociated shadowrootreferencetarget="otro">' +
        '<input id="campo" control="@ctrl"><span id="otro"></span></template>',
    );
    expect(bridgeIds(graph).get('app-input')).toBe('otro');
    expect(emitComponentClientModule(graph, child(graph))).toContain('static referenceTarget = "otro";');
  });

  it('without the attribute there is no bridge, and the compiler invents none', () => {
    const graph = graphWith('<template shadowrootmode="open" formassociated><input control="@ctrl"></template>');
    expect(bridgeIds(graph).has('app-input')).toBe(false);
    const server = emitComponentModule(graph, child(graph));
    expect(server).toContain('$w.shadow($host, { delegatesFocus: true });');
    const client = emitComponentClientModule(graph, child(graph));
    expect(client).not.toContain('static referenceTarget');
    // No id written on the field either: nothing names it.
    for (const out of [server, client]) expect(out).not.toContain(`'id', `);
  });

  it('serializes on the template the child opens', () => {
    const graph = graphWith(
      '<template shadowrootmode="open" formassociated shadowrootreferencetarget="campo">' +
        '<div><input id="campo" control="@ctrl"></div></template>',
    );
    const { render } = evalLeafModule(emitComponentModule(graph, child(graph)));
    expect(componentHtml(render, 'app-input', { ctrl: CTRL })).toContain(
      '<template shadowrootmode="open" shadowrootdelegatesfocus shadowrootreferencetarget="campo">',
    );
  });

  it('any component keeps the bridge its author wrote: it is standard, not a fudic marker', () => {
    const graph = graphWith(
      '<template shadowrootmode="open" shadowrootreferencetarget="campo"><input id="campo" control="@ctrl"></template>',
    );
    expect(bridgeIds(graph).get('app-input')).toBe('campo');
    // Not a control-component: no delegated focus, and the bridge all the same.
    const server = emitComponentModule(graph, child(graph));
    expect(server).toContain('$w.shadow($host, { referenceTarget: "campo" });');
    expect(emitComponentClientModule(graph, child(graph))).toContain('static referenceTarget = "campo";');
    expect(bridgeOf(child(graph).doc.template!)).toEqual({ bridge: { id: 'campo' }, problems: [] });
    expect(componentHtml(evalLeafModule(server).render, 'app-input', { ctrl: CTRL })).toContain(
      '<template shadowrootmode="open" shadowrootreferencetarget="campo">',
    );
  });
});
