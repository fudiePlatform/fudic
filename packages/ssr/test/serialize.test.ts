/**
 * The escaping rules of server HTML (SDD-14 §3.2), as `@fudic/ssr` hands them on for HTML
 * composed as text. What the writer does with them on every hole is `writer.test.ts`'s.
 */
import { describe, it, expect } from 'vitest';
import { escapeAttr, escapeText, neutralizeComment } from '../src/index.js';

describe('the escaping of server HTML', () => {
  it('escapes text for text context (& < >), quotes left alone', () => {
    expect(escapeText('a & b < c > d "e" \'f\'')).toBe('a &amp; b &lt; c &gt; d "e" \'f\'');
  });

  it('escapes attribute values for attribute context (& "), angle brackets left alone', () => {
    expect(escapeAttr('a & "b" <c> \'d\'')).toBe('a &amp; &quot;b&quot; <c> \'d\'');
  });

  it('neutralizes every inner --> of a comment, and leaves the rest', () => {
    expect(neutralizeComment('fud:if')).toBe('fud:if');
    expect(neutralizeComment('a-->b-->c')).toBe('a--&gt;b--&gt;c');
    expect(neutralizeComment('a->b--c')).toBe('a->b--c');
  });
});
