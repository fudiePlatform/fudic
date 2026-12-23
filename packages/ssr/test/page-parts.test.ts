import { describe, it, expect } from 'vitest';
import { publishIn, token } from '@fudic/di';
import { iocRoot } from '../src/ioc.js';
import { htmlStream, htmlWriter, startTag, type HtmlWriter } from '../src/index.js';
import { PageParts, PART_END, type PagePartsOptions } from '../src/page-parts.js';

/**
 * A page in parts (SDD-70 §3.5, criterion 12): each part carries ONE block in front of it and
 * the marker behind it; the block holds only what that part produced, and the ids keep counting
 * across parts. The page writes in order, so the marker lands where the part ends.
 */

const BLOCK = /<script type="application\/json" data-fud-part="(\d+)">(.*?)<\/script>/gu;

/** The blocks of a document, by part. */
function blocks(html: string): Map<number, Record<string, unknown>> {
  return new Map([...html.matchAll(BLOCK)].map((m) => [Number(m[1]), JSON.parse(m[2]!) as Record<string, unknown>]));
}

const decoder = new TextDecoder();

/**
 * A page whose `<body>` is open and whose parts are marked: `out()` is what was delivered since
 * the last call to it, so a test reads part by part.
 */
function page(options: PagePartsOptions): { w: HtmlWriter; parts: PageParts; out: () => string } {
  const delivered: string[] = [];
  const w = htmlWriter((chunk) => delivered.push(decoder.decode(chunk)));
  w.raw('<body>');
  const parts = new PageParts(w, options);
  parts.begin();
  return {
    w,
    parts,
    out: () => {
      const text = delivered.join('');
      delivered.length = 0;
      return text;
    },
  };
}

/** A host claimed by the page, with its slice filled. */
function host(w: HtmlWriter, tag: string, values: readonly unknown[]): void {
  const t = startTag(tag);
  const id = w.claim();
  t.set('data-fud-id', String(id));
  w.start(t);
  w.state(id, values);
  w.raw(`</${tag}>`);
}

describe('PageParts — the format of a part (criterion 12)', () => {
  it('part 0 opens the body, then its block, then what it painted, then the marker; a cut delivers it', () => {
    const { w, parts, out } = page({ first: { route: 'r' }, fields: false });
    w.raw('<main>a');
    expect(out()).toBe('');
    parts.cut();
    expect(out()).toBe(`<body><script type="application/json" data-fud-part="0">{"route":"r"}</script><main>a${PART_END}`);
  });

  it('the parts and the end, joined, are the whole body, with one marker per part', () => {
    const { w, parts, out } = page({ first: {}, fields: false });
    w.raw('<main>a');
    parts.cut();
    const first = out();
    w.raw('<p>b</p></main>');
    parts.end();
    w.raw('</body>');
    w.flush();
    const last = out();
    expect(first).toBe(`<body><main>a${PART_END}`);
    expect(last).toBe(`<p>b</p></main>${PART_END}</body>`);
  });

  it('the end does not deliver: the closing tags the page writes after it go out with it', () => {
    const { w, parts, out } = page({ first: {}, fields: false });
    w.raw('x');
    parts.end();
    expect(out()).toBe('');
    w.raw('</body></html>');
    w.flush();
    expect(out()).toBe(`<body>x${PART_END}</body></html>`);
  });

  it('a page with no cut is one part: part 0 with its block inside the body', () => {
    const { w, parts, out } = page({ first: { route: 'r' }, fields: false });
    host(w, 'x-a', [1]);
    parts.end();
    w.raw('</body>');
    w.flush();
    expect(out()).toBe(
      '<body><script type="application/json" data-fud-part="0">{"route":"r","state":[0,[0,1],[1]]}</script>' +
        `<x-a data-fud-id="0"></x-a>${PART_END}</body>`,
    );
  });

  it('a part with nothing to say writes no block, and only part 0 carries the static maps', () => {
    const { w, parts, out } = page({ first: { tree: [1], route: 'r' }, fields: true });
    parts.cut();
    expect([...blocks(out()).keys()]).toEqual([0]);
    w.raw('<i></i>');
    parts.cut();
    parts.end();
    w.flush();
    const html = out();
    expect(html).not.toContain('data-fud-part');
    expect(html.match(/<!--fud-end-->/gu)).toHaveLength(2);
  });

  it('the block of a later part goes at its start, in front of what it painted', () => {
    const { w, parts, out } = page({ first: {}, fields: false });
    parts.cut();
    out();
    w.raw('<p>');
    host(w, 'x-a', ['a']);
    w.raw('</p>');
    parts.cut();
    expect(out()).toBe(
      '<script type="application/json" data-fud-part="1">{"state":[0,[0,1],["a"]]}</script>' +
        `<p><x-a data-fud-id="0"></x-a></p>${PART_END}`,
    );
  });

  it('each block holds the state of what its part claimed, and the ids keep counting', () => {
    const { w, parts, out } = page({ first: {}, fields: false });
    host(w, 'x-a', [1, 2]);
    parts.cut();
    const p0 = out();
    host(w, 'x-b', ['b']);
    host(w, 'x-c', []);
    parts.cut();
    const p1 = out();
    parts.end();
    w.flush();
    const p2 = out();

    expect(blocks(p0).get(0)).toEqual({ state: [0, [0, 2], [1, 2]] });
    expect(blocks(p1).get(1)).toEqual({ state: [1, [0, 1, 1], ['b']] });
    expect(blocks(p2).size).toBe(0);
    expect(p1).toContain('<x-b data-fud-id="1">');
    expect(p1).toContain('<x-c data-fud-id="2">');
  });

  it('the fields go in the block of the part that awaited them, and only there', () => {
    const { w, parts, out } = page({ first: {}, fields: true });
    parts.cut();
    out();
    parts.field('users', { ok: ['Ana'] });
    parts.field('stats', { error: { status: 404, title: 'Not Found' }, cause: new Error('gone') });
    parts.cut();
    const p1 = out();
    parts.end();
    w.flush();
    const p2 = out();
    // The cause stays on the server: only the `Problem` travels.
    expect(blocks(p1).get(1)).toEqual({
      fields: { users: { ok: ['Ana'] }, stats: { error: { status: 404, title: 'Not Found' } } },
    });
    expect(p2).not.toContain('data-fud-part');
  });

  it('a route that does not publish its data publishes no fields either', () => {
    const { w, parts, out } = page({ first: {}, fields: false });
    parts.cut();
    out();
    parts.field('users', { ok: ['Ana'] });
    parts.end();
    w.flush();
    expect(out()).not.toContain('data-fud-part');
  });

  it('a block that would close the script is escaped', () => {
    const { parts, out } = page({ first: { data: '</script>' }, fields: false });
    parts.cut();
    expect(out()).not.toContain('"</script>"');
  });
});

describe('PageParts — the container, part by part (§3.5)', () => {
  it('writes the map when it grew, whole; and the seed with only its new keys', () => {
    const root = iocRoot();
    const { w, parts, out } = page({ first: {}, fields: false, ioc: root });
    // Nothing below the root and nothing published: no `ioc`, no `di`, no block at all.
    parts.cut();
    expect(out()).not.toContain('data-fud-part');

    root.child('x-a');
    publishIn(root, token<string>('locale'), 'es');
    parts.cut();
    expect(blocks(out()).get(1)).toEqual({ ioc: [[-1, 0], ['', 'x-a']], di: { locale: 'es' } });

    // The same map and the same seed: nothing again.
    parts.cut();
    expect(out()).not.toContain('data-fud-part');

    root.child('x-b');
    publishIn(root, token<number>('n'), 3);
    parts.end();
    w.flush();
    expect(blocks(out()).get(3)).toEqual({ ioc: [[-1, 0, 0], ['', 'x-a', 'x-b']], di: { n: 3 } });
  });
});

describe('PageParts through htmlStream (criterion 9)', () => {
  it('a cut leaves before the page waits, well under 8 KB', async () => {
    let release!: () => void;
    const later = new Promise<void>((r) => {
      release = r;
    });
    let waited = false;
    const stream = htmlStream(async (w) => {
      w.raw('<!DOCTYPE html><html><head></head>');
      w.flush();
      w.raw('<body>');
      const parts = new PageParts(w, { first: {}, fields: false });
      parts.begin();
      w.raw('first');
      parts.cut();
      await later;
      waited = true;
      w.raw('second');
      parts.end();
      w.raw('</body></html>');
    });
    const reader = stream.getReader();
    /** Reads until what arrived ends with `end` (a flush may deliver more than one chunk). */
    const until = async (end: string): Promise<string> => {
      let text = '';
      while (!text.endsWith(end)) {
        const step = await reader.read();
        if (step.done) return text;
        text += decoder.decode(step.value);
      }
      return text;
    };
    expect(await until('</head>')).toBe('<!DOCTYPE html><html><head></head>');
    expect(await until(PART_END)).toBe(`<body>first${PART_END}`);
    expect(waited).toBe(false);
    release();
    expect(await until('</html>')).toBe(`second${PART_END}</body></html>`);
    expect((await reader.read()).done).toBe(true);
  });
});
