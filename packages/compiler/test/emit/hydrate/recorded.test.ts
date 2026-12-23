// @vitest-environment happy-dom
/**
 * What the server painted stays until the browser's state moves it (finding 174). `h()` records
 * what every value reads in the browser, so the first update rewrites only what it moved. A
 * value that reads the same in the browser and the server is untouched either way. One that
 * does not, such as an id a service counts once per request on the server and once on the page,
 * kept the server's text in one component and the browser's in the one beside it, depending on
 * which one updated first.
 */

import { describe, expect, it } from 'vitest';
import { browserDom, type DomClient } from '@fudic/dom';
import { resolveComponents, type ComponentGraph } from '../../../src/emit/index.js';
import { memoryIo } from '../_support.js';
import { clientFactory, controller, mountAsDsd, serverShadowHtml } from './_harness.js';

/** A count of instances, one per render: the server's paint and the page's instance differ. */
function graph(tag: string): ComponentGraph {
  const source =
    `@code {\n  import { signal } from '@fudic/core';\n` +
    `  const g = globalThis;\n  g.made = (g.made ?? 0) + 1;\n` +
    `  const id = 'Cart#' + g.made;\n  const lines = signal(2);\n}\n` +
    `<${tag}>\n  <template shadowrootmode="open"><b>@id</b><i>@lines()</i></template>\n</${tag}>\n`;
  return resolveComponents(
    '/page.fud',
    memoryIo({
      '/page.fud': `<link rel="component" href="./${tag}.fud">\n<html><head></head><body><${tag}></${tag}></body></html>\n`,
      [`/${tag}.fud`]: source,
    }),
  );
}

describe('an update after hydrating (finding 174)', () => {
  it('rewrites only what it moved: a value the browser reads otherwise keeps the server’s paint', () => {
    const made = globalThis as { made?: number };
    const g = graph('x-recorded');
    const { shadow } = mountAsDsd('x-recorded', serverShadowHtml(g, 'x-recorded', {}));
    const painted = shadow.innerHTML;
    const server = /Cart#\d+/u.exec(painted)?.[0];
    const written: string[] = [];
    const dom: DomClient<Node> = {
      ...browserDom,
      setText: (node, value) => {
        written.push(value);
        browserDom.setText(node, value);
      },
    };
    const ctl = controller(clientFactory(g, 'x-recorded'), dom, shadow, []);
    ctl.h();
    // The browser's instance is another one: its id is not the painted one.
    expect(`Cart#${made.made}`).not.toBe(server);
    // An update with nothing moved writes nothing, and the server's paint stays.
    ctl.u([]);
    expect(written).toEqual([]);
    expect(shadow.innerHTML).toBe(painted);
  });
});
