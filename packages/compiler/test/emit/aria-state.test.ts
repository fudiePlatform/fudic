/**
 * Finding 9: an ARIA state is an enumeration, `"true"` or `"false"`. HTML's boolean rule — `true`
 * empty, `false` none — wrote `aria-pressed=""` or no state at all, which ARIA reads as absent.
 */

import { describe, expect, it } from 'vitest';
import { resolveDocument } from '../../src/emit/index.js';
import { drain, memoryIo, minimalSsr, pageModuleOf } from './_support.js';

const LAYOUT = '<!DOCTYPE html><html><head>@RenderHead()</head><body>@RenderBody()</body></html>';

async function html(data: Record<string, unknown>): Promise<string> {
  const route = [
    '<link rel="layout" href="./_layout.fud">',
    '<button aria-pressed=@data.on hidden=@data.on aria-label=@data.label>x</button>',
  ].join('\n');
  const graph = resolveDocument('/home.fud', memoryIo({ '/_layout.fud': LAYOUT, '/home.fud': route })).value;
  const render = await pageModuleOf(graph);
  return drain(render(data, minimalSsr()));
}

describe('finding 9 — a boolean in an `aria-*` attribute', () => {
  it('false is "false", and a plain attribute keeps the HTML rule', async () => {
    expect(await html({ on: false, label: 'Go' })).toContain('<button aria-pressed="false" aria-label="Go">');
  });

  it('true is "true", not the empty value', async () => {
    expect(await html({ on: true, label: 'Go' })).toContain('<button aria-pressed="true" hidden="" aria-label="Go">');
  });

  it('only null and undefined leave it out', async () => {
    expect(await html({ on: null })).toContain('<button>x</button>');
  });
});
