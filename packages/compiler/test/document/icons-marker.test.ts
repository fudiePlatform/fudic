/**
 * What says where a page's icons go, `fudic:icons`: its forms, and where it may be. `FUD1643` over
 * a second one, or one anywhere but directly in the `<head>` of a page or a layout.
 */

import { describe, expect, it } from 'vitest';
import { atConstructs } from '../../src/constructs.js';
import { iconsMarkerForm, structureDocument } from '../../src/document/index.js';
import { parseDocument, type ElementNode } from '../../src/html/index.js';

const problems = (source: string) => {
  const { diagnostics } = structureDocument(source, parseDocument(source, { atConstructs }).value);
  return diagnostics.filter((d) => d.code === 'FUD1643').map((d) => [source.slice(d.span.start, d.span.end), d.message] as const);
};

const LAYOUT = (head: string, body = ''): string =>
  `<!DOCTYPE html>\n<html>\n<head>${head}@RenderHead()</head>\n<body>${body}@RenderBody()</body>\n</html>\n`;
const MARKER = '<link rel="preload" as="image" type="image/svg+xml" href="fudic:icons">';

describe('iconsMarkerForm', () => {
  it.each([
    [MARKER, 'file'],
    ['<link rel="preload" as="image" href="fudic:icons?inline">', 'inline'],
    ['<link rel="PRELOAD" as="Image" href="fudic:icons">', 'file'],
    ['<link rel="preload" as="image" href="fudic:iconsx">', null],
    ['<link rel="preload" as="image" href="./a.svg">', null],
    ['<link rel="preload" as="style" href="fudic:icons">', null],
    ['<link rel="preload" href="fudic:icons">', null],
    ['<link rel="icon" as="image" href="fudic:icons">', null],
    ['<link as="image" href="fudic:icons">', null],
    ['<link rel="preload" as="image">', null],
    ['<img src="fudic:icons">', null],
  ])('%s: %s', (source, is) => {
    expect(iconsMarkerForm(parseDocument(source, { atConstructs }).value.children[0] as ElementNode)).toBe(is);
  });
});

describe('FUD1643', () => {
  it('directly in the <head> of a layout or of a page it is where it belongs', () => {
    expect(problems(LAYOUT(MARKER))).toEqual([]);
    expect(problems(`<link rel="layout" href="./_layout.fud">\n<head>${MARKER}<title>t</title></head>\n<h1>x</h1>\n`)).toEqual([]);
  });

  it('a second one is told, over the second', () => {
    expect(problems(LAYOUT(`${MARKER}${MARKER}`))).toEqual([[MARKER, expect.stringContaining('keep one <link>')]]);
  });

  it.each([
    `<link rel="layout" href="./_layout.fud">\n<div>${MARKER}</div>\n`,
    `<head>${MARKER}</head>\n<x-a>\n  <template shadowrootmode="open"></template>\n</x-a>\n`,
    `<x-a>\n  <template shadowrootmode="open">${MARKER}</template>\n</x-a>\n`,
    LAYOUT('', `<div>${MARKER}</div>`),
  ])('anywhere else it is told: %s', (source) => {
    expect(problems(source)).toEqual([[MARKER, expect.stringContaining('directly inside the <head> of one of them')]]);
  });
});
