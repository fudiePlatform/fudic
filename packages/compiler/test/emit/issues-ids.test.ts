/** A view that paints `$issues()` itself links to its fields: each one has an id to go to. */

import { describe, expect, it } from 'vitest';
import { emitComponentClientModule, emitComponentModule, resolveComponents } from '../../src/emit/index.js';
import { memoryIo } from './_support.js';

function emit(template: string): { readonly server: string; readonly client: string } {
  const graph = resolveComponents('/page.fud', memoryIo({
    '/page.fud': '<link rel="component" href="./x-f.fud">\n<html><head></head><body><x-f></x-f></body></html>\n',
    '/x-f.fud': `@code {\n  import { f } from './f.js';\n}\n<x-f><template shadowrootmode="open">${template}</template></x-f>\n`,
  }));
  const comp = graph.components.get('x-f')!;
  return { server: emitComponentModule(graph, comp), client: emitComponentClientModule(graph, comp) };
}

const FIELDS =
  '<input control=@f.name><input id="mine" control=@f.email>' +
  '<input type="radio" value="a" control=@f.tone><input type="radio" value="b" control=@f.tone><input control=@other.name>';

describe('the ids of the fields of a form whose issues the view paints', () => {
  it('are written on both sides for the ones that have none, once for a group of radios', () => {
    const { server, client } = emit(`<form control=@f>${FIELDS}</form><p>@f.$issues().length</p>`);
    for (const out of [server, client]) {
      expect(out.match(/id=\\?"fud-c-f-name\\?"/gu)).toHaveLength(1);
      expect(out.match(/id=\\?"fud-c-f-tone\\?"/gu)).toHaveLength(1);
      expect(out).not.toMatch(/fud-c-(?:f-email|other)/u);
    }
    expect(client).toContain('"name":"fud-c-f-name"');
    expect(client).toContain('"email":"mine"');
  });

  it('are not written when nobody paints them', () => {
    const { server, client } = emit(`<form control=@f>${FIELDS}</form>`);
    expect(server + client).not.toContain('fud-c-');
  });

  it('are the ones of the summary with `fields`, when there is one too', () => {
    const { server } = emit(`<form control=@f><div summary=@f fields></div>${FIELDS}</form><p>@f.$issues().length</p>`);
    expect(server.match(/id=\\"fud-c-f-name\\"/gu)).toHaveLength(1);
  });
});
