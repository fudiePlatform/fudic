/**
 * `StartTag` on its own: the operations its emit uses beyond what the writer tests reach, and
 * the two ways it is written — by the writer (`start`) and as text for a `<head>` composed as
 * a string (`html`), which must agree (SDD-95 §4.2, §8.2).
 */
import { describe, expect, it } from 'vitest';
import { htmlWriter, startTag, type StartTag } from '../src/index.js';

/** The tag as the writer writes it. */
function written(t: StartTag): string {
  const chunks: Uint8Array[] = [];
  const w = htmlWriter((c) => chunks.push(c));
  w.start(t);
  w.flush();
  return chunks.map((c) => new TextDecoder().decode(c)).join('');
}

describe('remove', () => {
  it('takes the attribute out, and one set again goes to the end, as a map does', () => {
    const t = startTag('a');
    t.set('id', 'i');
    t.set('rel', 'r');
    t.remove('id');
    expect(t.get('id')).toBeUndefined();
    expect(t.html()).toBe('<a rel="r">');
    t.set('id', 'j');
    expect(t.html()).toBe('<a rel="r" id="j">');
  });

  it('removing what is not there changes nothing', () => {
    const t = startTag('a');
    t.set('rel', 'r');
    t.remove('id');
    expect(t.html()).toBe('<a rel="r">');
  });
});

describe('last — the slot a parent gives a component host', () => {
  it('a new name goes after every attribute the host added after it', () => {
    const t = startTag('ui-card');
    t.set('data-fud-adopt', 'ui-card');
    t.last('slot', 'aside');
    // The host's own render runs after the parent called `last`, and still comes first.
    t.set('role', 'group');
    expect(t.html()).toBe('<ui-card data-fud-adopt="ui-card" role="group" slot="aside">');
  });

  it('a name already there keeps its place and takes the last value', () => {
    const t = startTag('ui-card');
    t.set('slot', 'main');
    t.set('role', 'group');
    t.last('slot', 'aside');
    expect(t.html()).toBe('<ui-card slot="aside" role="group">');
  });

  it('is applied when the tag is written, and leaves the map as the host left it', () => {
    const t = startTag('ui-card');
    t.last('slot', 'aside');
    expect(t.get('slot')).toBeUndefined();
    expect(t.html()).toBe('<ui-card slot="aside">');
    // Writing twice gives the same tag: nothing was folded into the map.
    expect(t.html()).toBe('<ui-card slot="aside">');
  });

  it('the writer writes the same tag html() gives', () => {
    const t = startTag('ui-card');
    t.set('data-fud-id', '3');
    t.last('slot', 'aside');
    t.set('role', 'group');
    expect(written(t)).toBe(t.html());
    expect(written(t)).toBe('<ui-card data-fud-id="3" role="group" slot="aside">');
  });
});

describe('html — a tag composed as text', () => {
  it('escapes values and writes an empty value as the serializer does', () => {
    const t = startTag('meta');
    t.set('content', 'a"b<c');
    t.set('hidden', '');
    expect(t.html()).toBe(written(t));
  });
});
