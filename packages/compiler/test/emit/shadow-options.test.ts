/**
 * SDD-57 §6.9: the options of a shadow root its author writes on the root `<template>` —
 * `shadowrootdelegatesfocus`, `shadowrootclonable`, `shadowrootserializable` — reach both roads.
 * The PARENT opens the child's shadow root on the server with them, and the child's class carries
 * them for the shadow root it opens when it is created at runtime.
 */

import { describe, expect, it } from 'vitest';
import {
  emitComponentClientModule,
  emitComponentModule,
  resolveComponents,
  shadowOptions,
  type ComponentGraph,
} from '../../src/emit/index.js';
import { shadowOptionsOf } from '../../src/binding/index.js';
import { memoryIo } from './_support.js';

/** A parent `<m-el>` hosting `<x-child>`, with the child's root template attributes as given. */
function graphWith(attrs: string): ComponentGraph {
  return resolveComponents(
    '/home.fud',
    memoryIo({
      '/home.fud':
        '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="./m.fud">\n',
      '/m.fud':
        '<link rel="component" href="./x-child.fud">\n' +
        '<m-el>\n  <template shadowrootmode="open"><x-child></x-child></template>\n</m-el>\n',
      '/x-child.fud': `<x-child>\n  <template shadowrootmode="open"${attrs}><input id="campo"></template>\n</x-child>\n`,
    }),
  );
}

/** The child's server module: it opens its own shadow root (SDD-95 §4.3). */
const serverOf = (graph: ComponentGraph) => emitComponentModule(graph, graph.components.get('x-child')!);
const clientOf = (graph: ComponentGraph) => emitComponentClientModule(graph, graph.components.get('x-child')!);

describe('the options a template declares', () => {
  it('none: the child opens it with no option, and the class declares nothing', () => {
    const graph = graphWith('');
    expect(shadowOptions(graph).has('x-child')).toBe(false);
    expect(serverOf(graph)).toContain('$w.shadow($host);');
    expect(clientOf(graph)).not.toMatch(/static (delegatesFocus|clonable|serializable)/u);
  });

  it('delegatesfocus alone', () => {
    const graph = graphWith(' shadowrootdelegatesfocus');
    expect(serverOf(graph)).toContain('$w.shadow($host, { delegatesFocus: true });');
    expect(clientOf(graph)).toContain('static delegatesFocus = true;');
  });

  it('clonable and serializable, and nothing for the options they do not use', () => {
    const graph = graphWith(' shadowrootclonable shadowrootserializable');
    expect(serverOf(graph)).toContain('$w.shadow($host, { clonable: true, serializable: true });');
    const client = clientOf(graph);
    expect(client).toContain('static clonable = true;');
    expect(client).toContain('static serializable = true;');
    expect(client).not.toContain('static delegatesFocus');
  });

  it('with a bridge: the target and the other options it declares', () => {
    const graph = graphWith(' shadowrootreferencetarget="campo" shadowrootclonable');
    expect(serverOf(graph)).toContain('$w.shadow($host, { referenceTarget: "campo", clonable: true });');
  });

  it('reads the attributes case-insensitively, as HTML does', () => {
    const graph = graphWith(' ShadowRootSerializable');
    expect(shadowOptionsOf(graph.components.get('x-child')!.doc.template!)).toEqual({
      delegatesFocus: false,
      clonable: false,
      serializable: true,
    });
  });
});
