/**
 * SDD-95 §4.7, criterion 13: the map of a snippet's server function points at the file of the
 * snippet. Each mapping is asked where its offset of the page's expanded text came from; one that
 * lands in the page is asked a character earlier, where the snippet reads that parameter.
 */

import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { snippetMap } from '../src/transform.js';
import { decodeMappings } from './helpers/vlq.js';

const dir = mkdtempSync(join(tmpdir(), 'fudic-snippet-map-'));
const PAGE = join(dir, 'page.fud');
const UI = join(dir, 'ui.fud');
const OTHER = join(dir, 'other.fud');
writeFileSync(UI, '@snippet s(a: string) {\n  <b>@a</b>\n}\n');
writeFileSync(OTHER, 'x\n');

/** Where each offset of the expanded text came from, as a table. */
const origins = (table: Readonly<Record<number, { file: string; offset: number }>>) => ({
  origin: (offset: number) => (table[offset] === undefined ? undefined : { ...table[offset]!, literal: true }),
});

const CODE = 'export default function ($w, a) {\n  $w.s($S[0]);\n  $w.text(a);\n}\n';

describe('snippetMap', () => {
  it('sends a mapping of the body to the snippet file, and one of an argument to where the snippet reads it', () => {
    const map = snippetMap(
      CODE,
      [
        // A piece of the body: copied from the snippet file.
        { generatedOffset: CODE.indexOf('$w.s'), sourceOffset: 10 },
        // A hole: at the caller's argument, in the page; a character earlier, the snippet's `@`.
        { generatedOffset: CODE.indexOf('$w.text'), sourceOffset: 20 },
        // Something the compiler wrote in the page, with the page before it too: maps to nothing.
        { generatedOffset: 0, sourceOffset: 30 },
        // One copied from a third file: fewer of them, so not the file of the map.
        { generatedOffset: 1, sourceOffset: 40 },
        // And one that comes from nowhere.
        { generatedOffset: 2, sourceOffset: 50 },
      ],
      origins({
        10: { file: UI, offset: 26 },
        19: { file: UI, offset: 29 },
        20: { file: PAGE, offset: 5 },
        29: { file: PAGE, offset: 3 },
        30: { file: PAGE, offset: 4 },
        40: { file: OTHER, offset: 0 },
      }),
      PAGE,
    )!;
    const label = UI.replace(/\\/gu, '/');
    expect(map.sources).toEqual([label]);
    expect(map.sourcesContent).toEqual(['@snippet s(a: string) {\n  <b>@a</b>\n}\n']);
    const lines = decodeMappings(map.mappings);
    // The two that reach the snippet file: line 1 for the piece, line 1 (`@a`) for the hole.
    expect(lines.filter((p) => p.sourceIndex === 0).map((p) => p.generatedLine)).toEqual([1, 2]);
  });

  it('is no map when nothing comes from another file: a snippet of the page itself', () => {
    expect(
      snippetMap(CODE, [{ generatedOffset: 0, sourceOffset: 1 }, { generatedOffset: 1, sourceOffset: 9 }], origins({ 0: { file: PAGE, offset: 0 }, 1: { file: PAGE, offset: 1 } }), PAGE),
    ).toBeUndefined();
  });
});
