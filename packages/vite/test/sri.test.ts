/**
 * Finding 128: Subresource Integrity on the entries a page names. The placeholders, the table of
 * one build, and the pass that writes each file's integrity over its placeholder once it is on disk.
 */

import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fillIntegrity, integrityOf, IntegrityTable, placeholderOf } from '../src/sri.js';

const sha384 = (text: string): string => `sha384-${createHash('sha384').update(text).digest('base64')}`;

describe('placeholderOf and integrityOf', () => {
  it('a placeholder is as long as a SHA-384 integrity, and says which entry it is', () => {
    const real = integrityOf(new TextEncoder().encode('export {};'));
    expect(placeholderOf(1)).toHaveLength(real.length);
    expect(placeholderOf(1)).toMatch(/^sha384-FUDICSRI000001A+$/u);
    expect(placeholderOf(42)).toMatch(/^sha384-FUDICSRI000042A+$/u);
  });

  it('the integrity is sha384- and the base64 of the digest', () => {
    expect(integrityOf(new TextEncoder().encode('export {};'))).toBe(sha384('export {};'));
  });
});

describe('IntegrityTable', () => {
  it('hands one placeholder per URL, the same every time, and none for no URL', () => {
    const table = new IntegrityTable();
    const main = table.placeholder('/fudic-main-a.js');
    expect(table.placeholder('/fudic-main-a.js')).toBe(main);
    expect(table.placeholder('/fudic-boot.js')).not.toBe(main);
    expect(table.placeholder('')).toBe('');
    expect(table.entries()).toEqual([
      ['/fudic-main-a.js', main],
      ['/fudic-boot.js', placeholderOf(2)],
    ]);
  });
});

describe('fillIntegrity', () => {
  /** An output folder with the entry and the files that name it. */
  function build(): { readonly dir: string; readonly edge: string; readonly table: IntegrityTable; readonly held: string } {
    const dir = mkdtempSync(join(tmpdir(), 'fudic-sri-'));
    const edge = join(dir, 'edge');
    mkdirSync(join(dir, 'docs'), { recursive: true });
    mkdirSync(edge);
    const table = new IntegrityTable();
    const held = table.placeholder('/fudic-main-a.js');
    writeFileSync(join(dir, 'fudic-main-a.js'), 'export {};');
    writeFileSync(join(dir, 'index.html'), `<script src="/fudic-main-a.js" integrity="${held}"></script>`);
    writeFileSync(join(dir, 'docs', 'page.html'), `<script integrity="${held}"></script>`);
    writeFileSync(join(edge, 'page.mjs'), `const RUNTIME = {"mainIntegrity":"${held}"};`);
    writeFileSync(join(dir, 'style.css'), held);
    writeFileSync(join(dir, 'plain.js'), 'nothing here');
    return { dir, edge, table, held };
  }

  it('writes the integrity of each entry over its placeholder, in pages and chunks, nested and in the edge', () => {
    const { dir, edge, table, held } = build();
    const missing = fillIntegrity([dir, edge, join(dir, 'absent')], table, (url) => join(dir, url));
    expect(missing).toEqual([]);
    const real = sha384('export {};');
    expect(readFileSync(join(dir, 'index.html'), 'utf8')).toBe(`<script src="/fudic-main-a.js" integrity="${real}"></script>`);
    expect(readFileSync(join(dir, 'docs', 'page.html'), 'utf8')).toBe(`<script integrity="${real}"></script>`);
    expect(readFileSync(join(edge, 'page.mjs'), 'utf8')).toBe(`const RUNTIME = {"mainIntegrity":"${real}"};`);
    // Only pages and chunks: a stylesheet is no place for one.
    expect(readFileSync(join(dir, 'style.css'), 'utf8')).toBe(held);
    expect(readFileSync(join(dir, 'plain.js'), 'utf8')).toBe('nothing here');
  });

  it('reports an entry that was not written and leaves its placeholder; one it does not know stays too', () => {
    const { dir, table, held } = build();
    const other = table.placeholder('/fudic-boot-x.js');
    writeFileSync(join(dir, 'boot.html'), `${other} ${placeholderOf(9)}`);
    const missing = fillIntegrity([dir], table, (url) => join(dir, url));
    expect(missing).toEqual(['/fudic-boot-x.js']);
    expect(readFileSync(join(dir, 'boot.html'), 'utf8')).toBe(`${other} ${placeholderOf(9)}`);
    expect(readFileSync(join(dir, 'index.html'), 'utf8')).not.toContain(held);
  });

  it('touches nothing when no entry was written', () => {
    const { dir, table, held } = build();
    expect(fillIntegrity([dir], table, () => join(dir, 'nowhere.js'))).toEqual(['/fudic-main-a.js']);
    expect(readFileSync(join(dir, 'index.html'), 'utf8')).toContain(held);
  });
});
