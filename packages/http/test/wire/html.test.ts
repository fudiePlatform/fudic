/**
 * Hallazgo 40 — an `html` field of the contract reaches the view marked, so `@raw` writes it as
 * markup; the wire still carries its text. What is marked is what the types call `html`, at any
 * depth, and nothing else.
 */

import { describe, expect, it } from 'vitest';
import { markFields, markHtml, trusted } from '../../src/wire/html.js';
import { readFrames, writeFrames, type DataTypes, type SettledField } from '../../src/wire/frames.js';
import type { Ty } from '../../src/wire/ty.js';

/** The mark `trustedHtml` of `@fudic/dom` reads, by its global symbol: this package does not depend on it. */
const TRUSTED = Symbol.for('fudic.trustedHtml');
const isTrustedHtml = (v: unknown): boolean => typeof v === 'object' && v !== null && typeof (v as Record<symbol, unknown>)[TRUSTED] === 'string';
/** What `@raw` writes for a marked value: its HTML; anything else is not marked. */
const htmlOf = (v: unknown): string | undefined => (isTrustedHtml(v) ? (v as Record<symbol, string>)[TRUSTED] : undefined);
const trustedHtml = (html: string): unknown => ({ [TRUSTED]: html, fudicTrustedHtml: html });

const POST: Ty = { fields: () => ({ title: 'str', body: 'html', notes: { list: 'html' }, extra: { opt: 'html' }, byKey: { map: ['str', 'html'] } }) };

describe('markHtml', () => {
  it('marks what the type calls html, the very mark trustedHtml puts', () => {
    const marked = trusted('<b>a</b>');
    expect(isTrustedHtml(marked)).toBe(true);
    expect(htmlOf(marked)).toBe('<b>a</b>');
    expect(String(marked)).toBe('<b>a</b>');
  });

  it('walks objects, lists, optionals and maps; a str stays text', () => {
    const out = markHtml(POST, {
      title: '<i>t</i>',
      body: '<p>x</p>',
      notes: ['<em>1</em>'],
      extra: '<u>e</u>',
      byKey: { a: '<s>a</s>' },
    }) as Record<string, unknown>;
    expect(out['title']).toBe('<i>t</i>');
    expect(htmlOf(out['body'])).toBe('<p>x</p>');
    expect(htmlOf((out['notes'] as unknown[])[0])).toBe('<em>1</em>');
    expect(htmlOf(out['extra'])).toBe('<u>e</u>');
    expect(htmlOf((out['byKey'] as Record<string, unknown>)['a'])).toBe('<s>a</s>');
  });

  it('is idempotent, keeps what is absent, and leaves what is not its type alone', () => {
    const once = markHtml('html', trustedHtml('<b>x</b>'));
    expect(htmlOf(once)).toBe('<b>x</b>');
    expect(markHtml('html', undefined)).toBeUndefined();
    expect(markHtml('html', null)).toBeNull();
    expect(markHtml('html', 3)).toBe(3);
    expect(markHtml({ oneOf: ['a'] }, 'a')).toBe('a');
    expect(markHtml({ list: 'html' }, 'not a list')).toBe('not a list');
    expect(markHtml(POST, 'not an object')).toBe('not an object');
  });

  it('leaves a later field, still a promise, as it is', () => {
    const later = Promise.resolve('<b>x</b>');
    expect(markHtml(POST, later)).toBe(later);
  });
});

describe('markFields', () => {
  it('marks the html fields of data by the spec, and only those', () => {
    const out = markFields({ body: 'html', title: 'str' }, { body: '<p>x</p>', title: '<i>t</i>', other: '<b>o</b>' }) as Record<string, unknown>;
    expect(htmlOf(out['body'])).toBe('<p>x</p>');
    expect(out['title']).toBe('<i>t</i>');
    expect(out['other']).toBe('<b>o</b>');
  });

  it('without fields, or without an object, it is the data as it is', () => {
    const data = { body: '<p>x</p>' };
    expect(markFields(undefined, data)).toBe(data);
    expect(markFields({ body: 'html' }, null)).toBeNull();
    expect(markFields({ body: 'html' }, {})).toEqual({});
  });
});

describe('readFrames', () => {
  it('hands the view the html of the first frame and of a later field marked', async () => {
    const TYPES: DataTypes = { fields: { body: 'html', more: 'html' }, later: ['more'] };
    const more = Promise.resolve<SettledField>({ ok: '<em>m</em>' });
    const read = await readFrames(TYPES, writeFrames(TYPES, { body: '<p>x</p>', more }));
    expect(isTrustedHtml(read.data['body'])).toBe(true);
    expect(htmlOf(read.data['body'])).toBe('<p>x</p>');
    const settled = (await read.data['more']) as { readonly ok: unknown };
    expect(htmlOf(settled.ok)).toBe('<em>m</em>');
  });
});
