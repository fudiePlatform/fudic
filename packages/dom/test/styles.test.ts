/**
 * Finding 6 — the text a `style:` writes, and the `style` attribute with one declaration set or
 * taken off: the pure functions both adapters apply.
 */

import { describe, expect, it } from 'vitest';
import { styleText, withDeclaration } from '../src/styles.js';
import * as api from '../src/index.js';

describe('styleText', () => {
  it('a value is its trimmed text', () => {
    expect(styleText(' red ')).toBe('red');
    expect(styleText(4)).toBe('4');
    expect(styleText(0)).toBe('0');
  });

  it('null, undefined, false and an empty value take the property off', () => {
    for (const value of [null, undefined, false, '', '  ']) expect(styleText(value)).toBeNull();
  });

  it('a value that could fetch something or open another declaration is not written', () => {
    for (const value of ['url(x.png)', 'URL (x)', 'image-set("a.png" 1x)', 'red; color: blue', 'a{b}', 'expression(alert(1))'])
      expect(styleText(value)).toBeNull();
    expect(styleText('rgb(0 0 0)')).toBe('rgb(0 0 0)');
  });

  it('is exported from the package', () => {
    expect(api.styleText).toBe(styleText);
    expect(api.withDeclaration).toBe(withDeclaration);
  });
});

describe('withDeclaration', () => {
  it('puts the property behind the others, or replaces it where it was', () => {
    expect(withDeclaration(undefined, 'color', 'red')).toBe('color: red');
    expect(withDeclaration('font-weight: bold;', 'color', 'red')).toBe('font-weight: bold; color: red');
    expect(withDeclaration('COLOR: blue; margin: 0', 'Color', 'red')).toBe('margin: 0; color: red');
  });

  it('takes it off, and null when nothing is left', () => {
    expect(withDeclaration('color: red; margin: 0', 'color', null)).toBe('margin: 0');
    expect(withDeclaration('color: red', 'color', null)).toBeNull();
    expect(withDeclaration(undefined, 'color', null)).toBeNull();
  });

  it('a custom property keeps its case, and a `;` inside quotes or parentheses does not split', () => {
    expect(withDeclaration('--Done: 1; --done: 2', '--done', '3')).toBe('--Done: 1; --done: 3');
    expect(withDeclaration('content: "a;b"; background: url(a;b); quotes: \'\\\';\'', 'color', 'red')).toBe(
      'content: "a;b"; background: url(a;b); quotes: \'\\\';\'; color: red',
    );
    expect(withDeclaration('margin: (0)); bogus', 'bogus', null)).toBe('margin: (0))');
  });
});
