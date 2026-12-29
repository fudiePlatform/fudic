/**
 * SDD-34 §6.9 — the control-component: what the marker `formassociated` changes in the emit.
 *
 * A compile-time marker (decision 111) that never reaches the DOM and decides three things:
 * which class the chunk extends, whether the shadow root delegates focus, and whether the tag
 * joins the page map's `eager` list. Without it, none of the three.
 */

import { describe, expect, it } from 'vitest';
import {
  emitComponentModule,
  emitComponentClientModule,
  emitRouteModule,
  resolveDocument,
  resolveComponents,
  controlTags,
  formAssociatedTags,
  hydratableTags,
  type ComponentGraph,
  type DocumentGraph,
} from '../../src/emit/index.js';
import { BARE_LAYOUT, componentHtml, evalModule, memoryIo, type ServerRender } from './_support.js';

/** A route hosting `<app-input>` — marked or not — plus a plain component beside it. */
function build(marker: string): DocumentGraph {
  return resolveDocument(
    '/home.fud',
    memoryIo({
      '/_layout.fud': BARE_LAYOUT,
      '/home.fud':
        '<link rel="layout" href="./_layout.fud">' +
        '<link rel="component" href="./app-input.fud">' +
        '<link rel="component" href="./app-plain.fud">' +
        '<app-input></app-input><app-plain></app-plain>',
      '/app-input.fud':
        "@code {\n  import { f } from './user.form.js';\n}\n" +
        `<app-input>\n  <template shadowrootmode="open"${marker}><input control="@f.title"></template>\n</app-input>\n`,
      '/app-plain.fud':
        '@code {\n  const n = 1;\n}\n' +
        '<app-plain>\n  <template shadowrootmode="open"><button @click="@go()"></button></template>\n</app-plain>\n',
    }),
  ).value;
}

const marked = build(' formassociated');
const plain = build('');

/** The HTML a page renders for one of its component hosts. */
function pageHtml(graph: ComponentGraph): string {
  // The component's own module is enough: the marker rides the template it opens in its host.
  const control = { touched: () => false, errors: () => null, value: () => '' };
  const server = emitComponentModule(graph, graph.components.get('app-input')!);
  const render = evalModule(server, ['render'], new Map(), { f: { title: control } })['render'] as ServerRender;
  return componentHtml(render, 'app-input', {});
}

describe('§6.9 — the marker decides the class', () => {
  it('extends FudicControlElement and imports it', () => {
    const client = emitComponentClientModule(marked, marked.components.get('app-input')!);
    expect(client).toContain("import { FudicControlElement } from '@fudic/forms/element';");
    expect(client).toContain('class extends FudicControlElement {');
    // One base, never two: `FudicElement` is not imported for something nothing extends.
    expect(client).not.toContain('class extends FudicElement');
  });

  it('imports `subscribe` and nothing else from core when it has a signal of its own', () => {
    // The base comes from `@fudic/forms`, so `FudicElement` is not imported for something
    // nothing extends — but `subscribe` still is, because the component repaints itself.
    const graph = resolveComponents(
      '/home.fud',
      memoryIo({
        '/home.fud':
          '<link rel="layout" href="./_layout.fud"><link rel="component" href="./app-live.fud">' +
          '<app-live></app-live>',
        '/app-live.fud':
          '@code {\n  import { signal } from \'@fudic/core\';\n  const n = signal(1);\n}\n' +
          '<app-live>\n  <template shadowrootmode="open" formassociated><p>@(n())</p></template>\n</app-live>\n',
      }),
    );
    const client = emitComponentClientModule(graph, graph.components.get('app-live')!);
    expect(client).toContain(
      "import { subscribe as $sub, written as $written, owned as $owned } from '@fudic/core';",
    );
    expect(client).toContain("import { FudicControlElement } from '@fudic/forms/element';");
    expect(client).toContain('class extends FudicControlElement {');
    expect(client).not.toContain('FudicElement,');
  });

  it('without the marker it extends FudicElement, and imports no form base', () => {
    const client = emitComponentClientModule(plain, plain.components.get('app-input')!);
    expect(client).toContain("import { FudicElement } from '@fudic/core';");
    expect(client).toContain('class extends FudicElement {');
    expect(client).not.toContain('FudicControlElement');
  });
});

describe('§6.9 — the marker delegates focus', () => {
  it('the host opens its shadow with `delegatesFocus` and serializes the attribute', () => {
    expect(formAssociatedTags(marked).has('app-input')).toBe(true);
    // No `shadowrootadoptedstylesheets` beside it: this fixture declares no `<style>`, and
    // since BUG-31 T4 a component with no CSS announces no sheet to adopt.
    expect(pageHtml(marked)).toContain(
      '<template shadowrootmode="open" shadowrootdelegatesfocus>',
    );
    expect(pageHtml(marked)).not.toContain('shadowrootadoptedstylesheets');
  });

  it('without the marker the template carries no such attribute', () => {
    expect(formAssociatedTags(plain).has('app-input')).toBe(false);
    expect(pageHtml(plain)).not.toContain('shadowrootdelegatesfocus');
  });

  it('the component opens its shadow root with the flag', () => {
    // No bridge unless its author writes one (decision 132): the compiler invents no target.
    const server = (graph: ComponentGraph): string => emitComponentModule(graph, graph.components.get('app-input')!);
    expect(server(marked)).toContain('$w.shadow($host, { delegatesFocus: true });');
    expect(server(plain)).toContain('$w.shadow($host);');
  });

  it('the marker itself never reaches the DOM', () => {
    // An unknown attribute on a `<template>` is inert, so the browser would ignore it — and
    // the compiler consumes it rather than leaving it there to be ignored.
    const server = emitComponentModule(marked, marked.components.get('app-input')!);
    expect(server).not.toContain('formassociated');
  });
});

describe('the marker joins `fud-controls`, and never `fud-eager`', () => {
  it('the page map lists the marked tag and only it', () => {
    const page = emitRouteModule(marked);
    expect(page).toContain('const FUD_CONTROLS = ["app-input"];');
    expect(page).toContain("$w.raw(jsonScript('fud-controls', FUD_CONTROLS));");
    // Nobody has touched it yet: it is not downloaded.
    expect(page).not.toContain('fud-eager');
    // The plain component of the same page hydrates too — and by gesture, not by this list.
    expect(page).not.toContain('app-plain"]');
  });

  it('a component that sends its form is in it, with nothing else in it that moves', () => {
    const io = memoryIo({
      '/page.fud': '<link rel="component" href="./x-send.fud">\n<html><head></head><body><x-send></x-send></body></html>\n',
      '/x-send.fud': '<x-send><template shadowrootmode="open" formassociated="submit"><b>Send</b></template></x-send>\n',
    });
    const graph = resolveComponents('/page.fud', io);
    expect(controlTags(graph, hydratableTags(graph))).toEqual(['x-send']);
  });

  it('a page with no control-component publishes no list at all', () => {
    const page = emitRouteModule(plain);
    expect(page).not.toContain('FUD_CONTROLS');
    expect(page).not.toContain('fud-controls');
  });
});
