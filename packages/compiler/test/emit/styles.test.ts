// @vitest-environment happy-dom
/**
 * Finding 6 — `style:prop=@value` was accepted and never written. Now it writes its one property,
 * on the server into the `style` attribute and on the client through the CSSOM, and leaves the
 * static `style` and every other property as they were.
 */

import { describe, expect, it } from 'vitest';
import { browserDom } from '@fudic/dom';
import {
  emitComponentClientModule,
  emitComponentModule,
  resolveComponents,
  type ComponentGraph,
} from '../../src/emit/index.js';
import { memoryIo } from './_support.js';
import { clientFactory, controller, serverShadowHtml } from './hydrate/_harness.js';

const TAG = 'x-sty';
const CODE = '@code {\n  const { c, w } = props<{ c: unknown; w: unknown }>();\n}\n';
const TEMPLATE =
  '<p id="mix" style="font-weight: bold" style:color="@c"></p>' +
  '<p id="var" style:--done="@w"></p>';

const graph: ComponentGraph = resolveComponents(
  '/page.fud',
  memoryIo({
    '/page.fud': `<link rel="component" href="./${TAG}.fud">\n<html><head></head><body><${TAG}></${TAG}></body></html>\n`,
    [`/${TAG}.fud`]: `${CODE}<${TAG}>\n  <template shadowrootmode="open">${TEMPLATE}</template>\n</${TAG}>\n`,
  }),
);

function stylesIn(root: ParentNode): Record<string, string | null> {
  return Object.fromEntries([...root.querySelectorAll('[id]')].map((el) => [el.id, el.getAttribute('style')]));
}

describe('the emitted code', () => {
  it('a `style:` sets its property, on the server and on the client', () => {
    const server = emitComponentModule(graph, graph.components.get(TAG)!);
    const client = emitComponentClientModule(graph, graph.components.get(TAG)!);
    expect(server).toMatch(/const \$v = \(c\); \$dom\.setStyle\(\$n\d+, "color", \$v\);/u);
    expect(server).toMatch(/const \$v = \(w\); \$dom\.setStyle\(\$n\d+, "--done", \$v\);/u);
    expect(client).toMatch(/\$dom\.setStyle\(\$n\d+, "color", \$v\);/u);
  });
});

describe('what the server paints', () => {
  const paint = (c: unknown, w: unknown) => {
    const box = document.createElement('div');
    box.innerHTML = serverShadowHtml(graph, TAG, { c, w });
    return stylesIn(box);
  };

  it('the property behind the static declarations', () => {
    expect(paint('red', '30%')).toEqual({ mix: 'font-weight: bold; color: red', var: '--done: 30%' });
  });

  it('nothing for null or a value that could fetch or break out of the declaration', () => {
    expect(paint(null, 'red; background: url(x)')).toEqual({ mix: 'font-weight: bold', var: null });
  });
});

describe('on the client', () => {
  it('created, then updated: only its property moves', () => {
    const host = document.createElement(TAG);
    const shadow = host.attachShadow({ mode: 'open' });
    document.body.append(host);
    const ctl = controller(clientFactory(graph, TAG), browserDom, shadow, ['red', '30%']);
    ctl.c();
    const mix = shadow.getElementById('mix') as HTMLElement;
    expect(mix.style.getPropertyValue('font-weight')).toBe('bold');
    expect(mix.style.getPropertyValue('color')).toBe('red');
    expect((shadow.getElementById('var') as HTMLElement).style.getPropertyValue('--done')).toBe('30%');
    ctl.u([, , null, '40%']);
    expect(mix.style.getPropertyValue('color')).toBe('');
    expect(mix.style.getPropertyValue('font-weight')).toBe('bold');
    expect((shadow.getElementById('var') as HTMLElement).style.getPropertyValue('--done')).toBe('40%');
  });
});
