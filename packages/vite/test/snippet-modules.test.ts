/**
 * SDD-95 §3.3–§3.4: the modules named by their content — a snippet's server function and a
 * sheet's text. The name is the content, so two pages that wrote the same code import the same
 * module and the bundler leaves it in one chunk.
 */
import { describe, expect, it } from 'vitest';
import type { SourceMapV3 } from '@fudic/compiler';
import {
  SHEET_PREFIX,
  SNIPPET_PREFIX,
  isSnippetId,
  loadSnippet,
  resolveSnippet,
  sheetModule,
  snippetModule,
  snippetPlugin,
} from '../src/snippet-modules.js';

/** A code no other test of this process writes: the table is shared by the whole process. */
const unique = (what: string): string => `export default ${JSON.stringify(`${what}-${Math.random()}`)};\n`;

describe('the name of a module', () => {
  it('is its prefix and a hash of its code: the same code, the same name', () => {
    const code = unique('same');
    const spec = snippetModule(code);
    expect(spec).toMatch(new RegExp(`^${SNIPPET_PREFIX}[0-9a-f]{16}$`, 'u'));
    expect(snippetModule(code)).toBe(spec);
    expect(snippetModule(unique('other'))).not.toBe(spec);
  });

  it('a sheet is named under its own prefix, so a sheet and a snippet never share one', () => {
    const code = unique('both');
    const sheet = sheetModule(code);
    expect(sheet).toMatch(new RegExp(`^${SHEET_PREFIX}[0-9a-f]{16}$`, 'u'));
    expect(sheet.slice(SHEET_PREFIX.length)).toBe(snippetModule(code).slice(SNIPPET_PREFIX.length));
  });
});

describe('resolving and loading', () => {
  it('resolves a named module outside the file system, and nothing else', () => {
    const spec = sheetModule(unique('resolve'));
    expect(resolveSnippet(spec)).toBe(`\0${spec}`);
    expect(isSnippetId(`\0${spec}`)).toBe(true);
    // Unresolved, or never named: not one of these.
    expect(isSnippetId(spec)).toBe(false);
    expect(resolveSnippet(`${SHEET_PREFIX}0000000000000000`)).toBeNull();
    expect(isSnippetId(`\0${SHEET_PREFIX}0000000000000000`)).toBe(false);
  });

  it('loads a sheet module as the code it was named for', async () => {
    const spec = sheetModule('export default `a{color:red}`;\n');
    const loaded = await loadSnippet(resolveSnippet(spec)!);
    expect(loaded!.code).toContain('export default `a{color:red}`;');
    expect(loaded!.map.mappings.length).toBeGreaterThan(0);
  });

  it('strips the types a snippet function carries, and keeps its map to the snippet file', async () => {
    const code = `export default function $snippet($w, label: string) {\n  $w.text(label as string);\n}\n// ${Math.random()}\n`;
    const map: SourceMapV3 = {
      version: 3,
      file: 'x.js',
      sources: ['/src/ui.fud'],
      sourcesContent: ['@snippet action(label: string) { <b>@label</b> }'],
      names: [],
      mappings: 'AAAA',
    };
    const loaded = await loadSnippet(resolveSnippet(snippetModule(code, map))!);
    expect(loaded!.code).not.toContain(': string');
    expect(loaded!.code).not.toContain(' as string');
    expect(loaded!.code).toContain('$w.text(label);');
    expect(loaded!.map.sources).toEqual(['/src/ui.fud']);
  });

  it('the first map of a name stays, as its code does', async () => {
    const code = `export default 1;\n// ${Math.random()}\n`;
    const first: SourceMapV3 = { version: 3, file: 'a', sources: ['/first.fud'], sourcesContent: [''], names: [], mappings: 'AAAA' };
    const second: SourceMapV3 = { ...first, sources: ['/second.fud'] };
    const spec = snippetModule(code, first);
    expect(snippetModule(code, second)).toBe(spec);
    expect((await loadSnippet(resolveSnippet(spec)!))!.map.sources).toEqual(['/first.fud']);
  });

  it('loads nothing for an id that is not one of these modules', async () => {
    expect(await loadSnippet('/src/page.fud')).toBeNull();
  });
});

describe('snippetPlugin', () => {
  it('resolves and loads through the same table, before the other plugins', async () => {
    const plugin = snippetPlugin();
    expect(plugin.name).toBe('fudic:snippet');
    expect(plugin.enforce).toBe('pre');
    const spec = sheetModule(unique('plugin'));
    const resolveId = plugin.resolveId as (id: string) => string | null;
    const load = plugin.load as (id: string) => Promise<{ code: string } | null>;
    expect(resolveId(spec)).toBe(`\0${spec}`);
    expect(resolveId('./other.js')).toBeNull();
    expect((await load(`\0${spec}`))!.code).toContain('export default');
    expect(await load('./other.js')).toBeNull();
  });
});
