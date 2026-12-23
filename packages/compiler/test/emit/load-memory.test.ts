/**
 * Each `.fud` is loaded — read, parsed, expanded — once per io, and loaded again only when one of
 * the answers it was built from changed (finding 172): a project of many routes reaches the same
 * layout and the same components from every one of them.
 */

import { describe, expect, it } from 'vitest';
import { localizedIo, parseStructured, resolveDocument, type ResolveIo } from '../../src/index.js';
import { BARE_LAYOUT, memoryIo } from './_support.js';
import { i18nOf } from '../i18n/_compile.js';

const card = (text: string): string => `<x-card>\n  <template shadowrootmode="open"><p>${text}</p></template>\n</x-card>\n`;
const route = (href = './x-card.fud'): string =>
  `<link rel="layout" href="./_layout.fud">\n<link rel="component" href="${href}">\n<x-card></x-card>\n`;

/** A disk whose files the test changes between two walks, counting what is read. */
function disk(files: Record<string, string>): { readonly io: ResolveIo; readonly reads: string[] } {
  const reads: string[] = [];
  const base = memoryIo(files);
  return {
    reads,
    io: {
      read: (path) => {
        reads.push(path);
        return base.read(path);
      },
      resolve: (from, href) => base.resolve(from, href),
    },
  };
}

describe('the memory of a load (finding 172)', () => {
  it('a component reached twice is the same document while its text is the same', () => {
    const files = { '/app/index.fud': route(), '/app/about.fud': route(), '/app/x-card.fud': card('uno'), '/app/_layout.fud': BARE_LAYOUT };
    const { io } = disk(files);
    const one = resolveDocument('/app/index.fud', io).value.components.get('x-card')!;
    const two = resolveDocument('/app/about.fud', io).value.components.get('x-card')!;
    expect(two.doc).toBe(one.doc);
  });

  it('a file saved is loaded again: the next walk sees its new text', () => {
    const files = { '/app/index.fud': route(), '/app/x-card.fud': card('uno'), '/app/_layout.fud': BARE_LAYOUT };
    const { io } = disk(files);
    const before = resolveDocument('/app/index.fud', io).value.components.get('x-card')!;
    files['/app/x-card.fud'] = card('dos');
    const after = resolveDocument('/app/index.fud', io).value.components.get('x-card')!;
    expect(after.doc).not.toBe(before.doc);
    expect(after.source).toContain('dos');
  });

  it('a snippet saved loads again the file that expands it', () => {
    const files = {
      '/app/x-card.fud': '<link rel="snippet" href="./parts.fud">\n<x-card>\n  <template shadowrootmode="open">@render title()</template>\n</x-card>\n',
      '/app/parts.fud': '@snippet title() {\n  <h1>uno</h1>\n}\n',
    };
    const { io } = disk(files);
    expect(resolveDocument('/app/x-card.fud', io).value.entrySource).toContain('uno');
    files['/app/parts.fud'] = '@snippet title() {\n  <h1>dos</h1>\n}\n';
    expect(resolveDocument('/app/x-card.fud', io).value.entrySource).toContain('dos');
  });

  it('an href that leads somewhere else loads the file again', () => {
    const files = { '/app/x-card.fud': '<link rel="snippet" href="./parts.fud">\n<x-card>\n  <template shadowrootmode="open">@render title()</template>\n</x-card>\n', '/app/parts.fud': '@snippet title() {\n  <h1>uno</h1>\n}\n', '/lib/parts.fud': '@snippet title() {\n  <h1>libro</h1>\n}\n' };
    const base = memoryIo(files);
    let elsewhere = false;
    const io: ResolveIo = { read: (path) => base.read(path), resolve: (from, href) => (elsewhere ? '/lib/parts.fud' : base.resolve(from, href)) };
    expect(resolveDocument('/app/x-card.fud', io).value.entrySource).toContain('uno');
    elsewhere = true;
    expect(resolveDocument('/app/x-card.fud', io).value.entrySource).toContain('libro');
  });

  it('a file read the same is not parsed again: only the reads that check it', () => {
    const files = { '/app/index.fud': route(), '/app/x-card.fud': card('uno'), '/app/_layout.fud': BARE_LAYOUT };
    const { io, reads } = disk(files);
    resolveDocument('/app/index.fud', io);
    const first = reads.length;
    reads.length = 0;
    resolveDocument('/app/index.fud', io);
    // Every file is asked once again to know it did not change, and not read for a parse.
    expect(reads.length).toBeLessThanOrEqual(first);
    expect(new Set(reads)).toEqual(new Set(['/app/index.fud', '/app/x-card.fud', '/app/_layout.fud']));
  });

  it('a snippet that was missing and appears is expanded the next time', () => {
    const files: Record<string, string> = {
      '/app/x-card.fud': '<link rel="snippet" href="./parts.fud">\n<x-card>\n  <template shadowrootmode="open">@render title()</template>\n</x-card>\n',
    };
    const { io } = disk(files);
    const missing = resolveDocument('/app/x-card.fud', io).value.entrySource;
    expect(missing).not.toContain('<h1>');
    // Still missing: the same answer, a throw, and the same document.
    expect(resolveDocument('/app/x-card.fud', io).value.entry).toBe(resolveDocument('/app/x-card.fud', io).value.entry);
    files['/app/parts.fud'] = '@snippet title() {\n  <h1>ya</h1>\n}\n';
    expect(resolveDocument('/app/x-card.fud', io).value.entrySource).toContain('<h1>ya</h1>');
  });

  it('an entry that cannot be read any more is not handed out from memory', () => {
    const files: Record<string, string> = { '/app/x-card.fud': card('uno') };
    const { io } = disk(files);
    resolveDocument('/app/x-card.fud', io);
    delete files['/app/x-card.fud'];
    expect(() => resolveDocument('/app/x-card.fud', io)).toThrow('no in-memory file: /app/x-card.fud');
  });

  it('a host that knows the contracts still answers through the memory', () => {
    const files = { '/app/x-card.fud': card('uno') };
    const io: ResolveIo = { ...memoryIo(files), api: () => undefined };
    expect(resolveDocument('/app/x-card.fud', io).value.entrySource).toContain('uno');
  });
});

describe('parseStructured: one parse per text (finding 172)', () => {
  it('the same text is the same document; another text, another', () => {
    const one = parseStructured(card('uno'));
    expect(parseStructured(card('uno'))).toBe(one);
    expect(parseStructured(card('dos'))).not.toBe(one);
  });

  it('keeps what the passes had to say', () => {
    expect(parseStructured('<x-card><template shadowrootmode="open"><div></span></div></template></x-card>').diagnostics.length).toBeGreaterThan(0);
    expect(parseStructured(card('limpio')).diagnostics).toEqual([]);
  });

  it('forgets the oldest text once it keeps two thousand', () => {
    const first = parseStructured(card('el primero'));
    for (let n = 0; n < 2000; n += 1) parseStructured(card(`relleno ${n}`));
    expect(parseStructured(card('el primero'))).not.toBe(first);
  });
});

describe('a locale io kept alive: each file translated again when its text changed (finding 172)', () => {
  it('a save is seen through the same localized io', () => {
    const files = { '/c/x.fud': '<app-x><template shadowrootmode="open"><p>Hola</p></template></app-x>' };
    const io = localizedIo(memoryIo(files), i18nOf({ Hola: 'Hello', Adiós: 'Bye' }), { changing: true });
    expect(io.read('/c/x.fud')).toContain('Hello');
    expect(io.read('/c/x.fud')).toContain('Hello');
    files['/c/x.fud'] = '<app-x><template shadowrootmode="open"><p>Adiós</p></template></app-x>';
    expect(io.read('/c/x.fud')).toContain('Bye');
  });

  it('without it, the file read once is the one it keeps, as a build wants', () => {
    const files = { '/c/x.fud': '<app-x><template shadowrootmode="open"><p>Hola</p></template></app-x>' };
    const io = localizedIo(memoryIo(files), i18nOf({ Hola: 'Hello' }));
    expect(io.read('/c/x.fud')).toContain('Hello');
    files['/c/x.fud'] = '<app-x><template shadowrootmode="open"><p>Otro</p></template></app-x>';
    expect(io.read('/c/x.fud')).toContain('Hello');
  });
});
