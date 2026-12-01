/**
 * A call by name lands each argument on its own parameter, in the file that declares the
 * snippet and through a `<link rel="snippet">`, and a skipped one takes its default: what the
 * expansion binds, the typecheck reads.
 */

import { describe, expect, it } from 'vitest';
import { typecheckCorpus } from './typecheck.js';

const SIGNATURE = 'category(title: string, summary: string, count: number, href: string = "", beginner: boolean = false)';
const BODY = '{ <a href="@href">@title @summary @count @beginner</a> }';

/** A component of the corpus that renders `call`, with the snippet declared in it or linked. */
function cards(call: string, linked = false): Readonly<Record<string, string>> {
  const markup = `<app-cards><template shadowrootmode="open">@render ${call}</template></app-cards>`;
  if (!linked) return { 'components/app-cards.fud': `@snippet ${SIGNATURE} ${BODY}\n${markup}` };
  return {
    'components/ui.fud': `@snippet ${SIGNATURE} ${BODY}\n`,
    'components/app-cards.fud': `<link rel="snippet" href="./ui.fud">\n${markup}`,
  };
}

/** What TypeScript says of the component, as the text under each complaint. */
const said = (files: Readonly<Record<string, string>>): readonly (readonly [number, string | undefined])[] =>
  typecheckCorpus(files)
    .filter((d) => d.fud === 'components/app-cards.fud')
    .map((d) => [d.code, d.sourceText] as const);

describe('named arguments of a snippet', () => {
  it('skipping one: the named one lands on its parameter, not on the first skipped', () => {
    expect(said(cards('category("Eventos", "Todo", 4, beginner: true)'))).toEqual([]);
    expect(said(cards('category(title: "Eventos", summary: "Todo", count: 11, beginner: true)'))).toEqual([]);
  });

  it('through a link, the same', () => {
    expect(said(cards('category("Eventos", "Todo", 4, beginner: true)', true))).toEqual([]);
  });

  it('a value of the wrong type is reported on its name', () => {
    expect(said(cards('category("Eventos", "Todo", 4, beginner: "no")'))).toEqual([[2322, 'beginner']]);
  });

  it('a required one that is missing is reported on the call', () => {
    const found = said(cards('category("Eventos", summary: "Todo", beginner: true)'));
    expect(found.map(([code]) => code)).toEqual([2345]);
  });
});
