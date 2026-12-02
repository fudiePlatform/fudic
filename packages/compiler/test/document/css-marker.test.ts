/**
 * SDD-89 §3.6, criterion 20 — the page's stylesheet marker: what `fudic:css` is, and where it
 * may go. `FUD1591` over a second marker, or one anywhere but directly in a layout's `<head>`.
 */

import { describe, expect, it } from 'vitest';
import { atConstructs } from '../../src/constructs.js';
import { cssFormOf, cssMarkerForm, structureDocument } from '../../src/document/index.js';
import type { ElementNode } from '../../src/html/index.js';
import { parseDocument } from '../../src/html/index.js';

function structure(source: string) {
  const html = parseDocument(source, { atConstructs });
  const result = structureDocument(source, html.value);
  return { ...result, codes: [...html.diagnostics, ...result.diagnostics].map((d) => d.code) };
}

/** The first element named `name` of `source`, parsed. */
function first(source: string, name: string): ElementNode {
  const found: ElementNode[] = [];
  const visit = (node: unknown): void => {
    if (typeof node !== 'object' || node === null) return;
    const el = node as ElementNode;
    if (el.type === 'element' && el.name === name) found.push(el);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
    }
  };
  parseDocument(source, { atConstructs }).value.children.forEach(visit);
  return found[0]!;
}

const LAYOUT = (head: string, body = ''): string =>
  `<!DOCTYPE html>\n<html>\n<head>${head}@RenderHead()</head>\n<body>${body}@RenderBody()</body>\n</html>\n`;
const MARKER = '<link rel="stylesheet" href="fudic:css">';

describe('cssMarkerForm', () => {
  it.each([
    ['<link rel="stylesheet" href="fudic:css">', 'file'],
    ['<link rel="stylesheet" href="fudic:css?inline">', 'inline'],
    ['<link rel="STYLESHEET" href="fudic:css">', 'file'],
  ])('%s is the marker, as %s', (source, form) => {
    expect(cssMarkerForm(first(source, 'link'))).toBe(form);
  });

  it.each([
    '<link rel="stylesheet" href="fudic:cssx">',
    '<link rel="stylesheet" href="fudic:css?inlined">',
    '<link rel="stylesheet" href="./a.css">',
    '<link rel="preload" href="fudic:css">',
    '<link href="fudic:css">',
    '<link rel="stylesheet">',
    '<link rel="stylesheet" href="@(x)">',
    '<script src="fudic:css"></script>',
  ])('%s is no marker', (source) => {
    const name = source.startsWith('<script') ? 'script' : 'link';
    expect(cssMarkerForm(first(source, name))).toBeNull();
  });
});

describe('cssFormOf', () => {
  it('the form of the first marker of a chain of heads, or null', () => {
    const plain = first('<head><link rel="stylesheet" href="./a.css">text</head>', 'head');
    const inline = first('<head><link rel="stylesheet" href="fudic:css?inline"></head>', 'head');
    const linked = first(`<head>${MARKER}</head>`, 'head');
    expect(cssFormOf([])).toBeNull();
    expect(cssFormOf([plain])).toBeNull();
    expect(cssFormOf([plain, inline])).toBe('inline');
    expect(cssFormOf([linked, inline])).toBe('file');
  });
});

describe('FUD1591: the page has one stylesheet, and the layout says where (criterion 20)', () => {
  it('directly in a layout\'s <head> it is where it belongs, in either form', () => {
    expect(structure(LAYOUT(MARKER)).codes).toEqual([]);
    expect(structure(LAYOUT('<link rel="stylesheet" href="fudic:css?inline">')).codes).toEqual([]);
  });

  it('a second marker in the same head is FUD1591 twice, over the second', () => {
    const second = '<link rel="stylesheet" href="fudic:css?inline">';
    const source = LAYOUT(`${MARKER}${second}`);
    const { diagnostics } = structure(source);
    expect(diagnostics.map((d) => d.code)).toEqual(['FUD1591']);
    expect(diagnostics[0]!.message).toContain('already has');
    const at = source.indexOf(second);
    expect(diagnostics[0]!.span).toEqual({ start: at, end: at + second.length });
  });

  it('in a route, a component or a layout\'s body it is FUD1591 outside-layout, over the link', () => {
    const cases = [
      `<link rel="layout" href="./_layout.fud">\n<head>${MARKER}<title>t</title></head>\n<h1>x</h1>\n`,
      `<link rel="layout" href="./_layout.fud">\n<div>${MARKER}</div>\n`,
      `<x-a>\n  <template shadowrootmode="open">${MARKER}</template>\n</x-a>\n`,
      `<head>${MARKER}</head>\n<x-a>\n  <template shadowrootmode="open"></template>\n</x-a>\n`,
      LAYOUT('', `<div>${MARKER}</div>`),
    ];
    for (const source of cases) {
      const found = structure(source).diagnostics.filter((d) => d.code === 'FUD1591');
      expect(found, source).toHaveLength(1);
      expect(found[0]!.message, source).toContain('goes directly inside the <head> of a layout');
      const at = source.indexOf(MARKER);
      expect(found[0]!.span, source).toEqual({ start: at, end: at + MARKER.length });
    }
  });

  it('fudic:cssx is no marker, so it says nothing here (FUD0363 is the build\'s)', () => {
    expect(structure(`<link rel="layout" href="./_layout.fud">\n<head><link rel="stylesheet" href="fudic:cssx"></head>\n<p>x</p>\n`).codes).not.toContain(
      'FUD1591',
    );
  });
});
