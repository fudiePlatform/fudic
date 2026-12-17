/**
 * The `<head>` of a route reads its `@code`: the head is a closure over the same scope as the
 * body, so a constant the `@code` declares is in scope for both.
 */

import { describe, expect, it } from 'vitest';
import { emitRouteModule, resolveDocument } from '../../src/index.js';
import { memoryIo } from './_support.js';

const LAYOUT =
  '<!DOCTYPE html>\n<html lang="en">\n  <head>\n  @RenderHead()\n  </head>\n  <body>@RenderBody()</body>\n</html>\n';

function routeModule(route: string): string {
  const graph = resolveDocument('/app/index.fud', memoryIo({ '/app/index.fud': route, '/app/_layout.fud': LAYOUT })).value;
  return emitRouteModule(graph);
}

describe('a constant of the @code read only by the head', () => {
  it('is declared in the module', () => {
    const route =
      '<link rel="layout" href="./_layout.fud">\n@code { const cardTitle = "About"; }\n' +
      '<head>\n  <meta property="og:title" content=@cardTitle>\n</head>\n<p>x</p>\n';
    const module = routeModule(route);
    expect(module).toContain('const cardTitle = "About";');
    expect(module.indexOf('const cardTitle')).toBeLessThan(module.indexOf('head() {'));
  });
});
