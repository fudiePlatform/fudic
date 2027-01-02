/**
 * The HTML writer: static pieces encoded once, holes escaped into a buffer, bytes delivered only
 * where the render yields control, and the stream a render becomes.
 */

import { describe, expect, it } from 'vitest';
import { STREAM_BUFFER } from '@fudic/conventions';
import { escapeAttr, escapeText, guardUrl, trustedHtml } from '@fudic/dom';
import { htmlStream, htmlWriter, startTag, statics, type HtmlWriter, type WriterOptions } from '../src/index.js';

const decode = (chunks: readonly Uint8Array[]): string => {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(out);
};

/** A writer whose deliveries are recorded, chunk by chunk. */
function recorder(options?: WriterOptions): { w: HtmlWriter; chunks: Uint8Array[] } {
  const chunks: Uint8Array[] = [];
  return { w: htmlWriter((c) => chunks.push(c), options), chunks };
}

function written(run: (w: HtmlWriter) => void, options?: WriterOptions): string {
  const { w, chunks } = recorder(options);
  run(w);
  w.flush();
  return decode(chunks);
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Uint8Array[]> {
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const step = await reader.read();
    if (step.done) return chunks;
    chunks.push(step.value);
  }
}

describe('statics', () => {
  it('encodes each piece to UTF-8, in order', () => {
    const pieces = statics('<p class="', '">año ✓ 𝄞</p>', '');
    expect(pieces).toHaveLength(3);
    expect(pieces.map((p) => new TextDecoder().decode(p))).toEqual(['<p class="', '">año ✓ 𝄞</p>', '']);
    expect(pieces[1]!.length).toBe(new TextEncoder().encode('">año ✓ 𝄞</p>').length);
  });

  it('with no piece is empty', () => {
    expect(statics()).toEqual([]);
  });

  it('two renders over the same pieces write the same bytes and leave the pieces untouched', () => {
    const [a, b] = statics('<h2 id="outputs">', '</h2>');
    const copyA = Uint8Array.from(a!);
    const render = (name: string): string => written((w) => {
      w.s(a!);
      w.text(name);
      w.s(b!);
    });
    expect(render('One & two')).toBe('<h2 id="outputs">One &amp; two</h2>');
    expect(render('One & two')).toBe('<h2 id="outputs">One &amp; two</h2>');
    expect(a).toEqual(copyA);
  });
});

describe('holes', () => {
  const samples = ['', 'plain', 'a & b < c > d " e \' f', 'año ✓ 𝄞', '&amp; already', '\u0000\n\t'];

  it.each(samples)('text %j is escaped as escapeText does', (value) => {
    expect(written((w) => w.text(value))).toBe(escapeText(value));
  });

  it.each(samples)('attr %j is escaped as escapeAttr does', (value) => {
    expect(written((w) => w.attr(value))).toBe(escapeAttr(value));
  });

  it.each(samples)('raw %j goes out as it is', (value) => {
    expect(written((w) => w.raw(value))).toBe(value);
  });

  it.each<[string, string, unknown]>([
    ['a', 'href', '/docs?a=1&b="2"'],
    ['a', 'href', 'javascript:alert(1)'],
    ['img', 'src', 'data:text/html,<x>'],
    ['img', 'src', 42],
    ['a', 'href', null],
    ['a', 'title', 'javascript:not-a-url-attribute'],
  ])('url on <%s %s> of %j goes through guardUrl, then escapeAttr', (tag, name, value) => {
    expect(written((w) => w.url(tag, name, value))).toBe(escapeAttr(guardUrl(tag, name, value)));
  });

  it('the icon a <use> names is of the sprite of the page, and of no file without one', () => {
    const ref = 'fudic:icons#close';
    expect(written((w) => w.url('use', 'href', ref))).toBe('#close');
    expect(written((w) => {
      w.sprite('/assets/icons.svg');
      w.url('use', 'href', ref);
      w.raw(' ');
      w.url('use', 'href', '/other.svg#a');
      w.raw(' ');
      w.url('a', 'href', ref);
    })).toBe('/assets/icons.svg#close /other.svg#a about:blank');
  });

  it('the same on a start tag whose attributes are only known when painting', () => {
    expect(written((w) => {
      w.sprite('/assets/icons.svg');
      const use = startTag('use');
      use.url('href', 'fudic:icons#close');
      w.start(use);
      w.start(startTag('use'));
    })).toBe('<use href="/assets/icons.svg#close"><use>');
  });

  it.each<[string, unknown, string]>([
    ['trusted html is markup', trustedHtml('<em>hola</em> & co'), '<em>hola</em> & co'],
    ['a plain string is escaped text', '<em>x</em> & y', '&lt;em&gt;x&lt;/em&gt; &amp; y'],
    ['null is nothing', null, ''],
    ['undefined is nothing', undefined, ''],
    ['a number is its text', 7, '7'],
  ])('html: %s', (_name, value, html) => {
    expect(written((w) => w.html(value))).toBe(html);
  });

  it('pieces and holes come out in the order they were written', () => {
    const [open, mid, close] = statics('<p class="', '">', '</p>');
    expect(written((w) => {
      w.s(open!);
      w.attr('a"b');
      w.s(mid!);
      w.text('x<y');
      w.raw('<!---->');
      w.s(close!);
    })).toBe('<p class="a&quot;b">x&lt;y<!----></p>');
  });

  it('inside a held option, raw text and a static comment count as its text the way the parser reads it', () => {
    const [comment] = statics('<!---->');
    expect(written((w) => {
      w.start(startTag('select'));
      w.select('a b');
      w.start(startTag('option'));
      w.raw('a');
      w.s(comment!);
      w.text(' b');
      w.endOption();
      w.endSelect();
    })).toBe('<select><option selected="">a<!----> b</option></select>');
  });

  it('start writes a start tag built when painting', () => {
    const t = startTag('div');
    t.set('id', 'a');
    expect(written((w) => w.start(t))).toBe('<div id="a">');
  });
});

describe('delivery', () => {
  it('nothing is delivered before flush', () => {
    const { w, chunks } = recorder();
    w.raw('x'.repeat(STREAM_BUFFER * 3));
    w.text('y');
    expect(chunks).toHaveLength(0);
    w.flush();
    expect(decode(chunks)).toBe(`${'x'.repeat(STREAM_BUFFER * 3)}y`);
  });

  it('a flush with nothing pending does not call the sink', () => {
    const { w, chunks } = recorder();
    w.flush();
    w.raw('a');
    w.flush();
    w.flush();
    expect(chunks).toHaveLength(1);
  });

  it('chunks are of STREAM_BUFFER at most by default', () => {
    const { w, chunks } = recorder();
    w.raw('x'.repeat(STREAM_BUFFER * 2 + 10));
    w.flush();
    expect(chunks.every((c) => c.length <= STREAM_BUFFER)).toBe(true);
    expect(chunks.reduce((n, c) => n + c.length, 0)).toBe(STREAM_BUFFER * 2 + 10);
  });

  it('small writes are coalesced up to highWaterMark', () => {
    const { w, chunks } = recorder({ highWaterMark: 8 });
    for (let i = 0; i < 20; i++) w.text('a');
    w.flush();
    expect(chunks.map((c) => c.length)).toEqual([8, 8, 4]);
  });

  it('a hole larger than highWaterMark is spread over chunks, every byte in order', () => {
    const value = 'año ✓ 𝄞 & <'.repeat(10);
    const { w, chunks } = recorder({ highWaterMark: 8 });
    w.text(value);
    w.flush();
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.length <= 8)).toBe(true);
    expect(decode(chunks)).toBe(escapeText(value));
  });

  it('multi-byte text that falls on a buffer edge is written whole', () => {
    for (let pad = 0; pad < 8; pad++) {
      expect(written((w) => {
        w.raw('x'.repeat(pad));
        w.text('𝄞ñ✓');
        w.attr('𝄞"');
      }, { highWaterMark: 8 })).toBe(`${'x'.repeat(pad)}𝄞ñ✓𝄞&quot;`);
    }
  });

  it('a code point wider than a whole buffer goes out in a chunk of its own, whole', () => {
    const { w, chunks } = recorder({ highWaterMark: 3 });
    w.text('a𝄞b𝄞');
    w.flush();
    expect(chunks.map((c) => new TextDecoder('utf-8', { fatal: true }).decode(c))).toEqual(['a', '𝄞', 'b', '𝄞']);
  });

  it('a static piece larger than the free space closes the buffer and goes out as it is', () => {
    const [big] = statics('B'.repeat(20));
    const { w, chunks } = recorder({ highWaterMark: 8 });
    w.raw('abc');
    w.s(big!);
    w.raw('z');
    w.flush();
    expect(chunks).toHaveLength(3);
    expect(decode([chunks[0]!])).toBe('abc');
    expect(chunks[1]).toBe(big);
    expect(decode([chunks[2]!])).toBe('z');
  });

  it('a static piece of exactly highWaterMark goes out by reference', () => {
    const [piece] = statics('12345678');
    const { w, chunks } = recorder({ highWaterMark: 8 });
    w.raw('a');
    w.s(piece!);
    w.flush();
    expect(chunks.map((c) => c.length)).toEqual([1, 8]);
    expect(chunks[1]).toBe(piece);
  });

  it('a smaller static piece that does not fit the free space closes the buffer and is copied into a new one', () => {
    const [piece] = statics('12345');
    const { w, chunks } = recorder({ highWaterMark: 8 });
    w.raw('abcd');
    w.s(piece!);
    w.raw('xyz');
    w.flush();
    expect(chunks.map((c) => new TextDecoder().decode(c))).toEqual(['abcd', '12345xyz']);
    expect(chunks[1]).not.toBe(piece);
  });

  it('with highWaterMark 0 every write is its own chunk, static pieces by reference', () => {
    const [piece] = statics('<p>');
    const { w, chunks } = recorder({ highWaterMark: 0 });
    w.s(piece!);
    w.text('a&b');
    w.raw('</p>');
    w.flush();
    expect(chunks.map((c) => new TextDecoder().decode(c))).toEqual(['<p>', 'a&amp;b', '</p>']);
    expect(chunks[0]).toBe(piece);
  });

  it('no chunk splits a code point', () => {
    const { w, chunks } = recorder({ highWaterMark: 5 });
    w.raw('x');
    w.text('𝄞ñ✓'.repeat(20));
    w.attr('a𝄞"b'.repeat(10));
    w.flush();
    for (const c of chunks) expect(() => new TextDecoder('utf-8', { fatal: true }).decode(c)).not.toThrow();
    expect(chunks.every((c) => c.length <= 5)).toBe(true);
  });

  it('a static piece that fits is copied into the buffer', () => {
    const [piece] = statics('123');
    const { w, chunks } = recorder({ highWaterMark: 8 });
    w.raw('ab');
    w.s(piece!);
    w.flush();
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).not.toBe(piece);
    expect(decode(chunks)).toBe('ab123');
  });

  it('a static piece into an empty buffer larger than it goes out uncopied too', () => {
    const [big] = statics('B'.repeat(20));
    const { w, chunks } = recorder({ highWaterMark: 8 });
    w.s(big!);
    w.flush();
    expect(chunks).toEqual([big]);
  });

  it('every flush delivers what is pending, and the next part starts fresh', () => {
    const { w, chunks } = recorder();
    w.raw('<head></head>');
    w.flush();
    expect(decode(chunks)).toBe('<head></head>');
    w.raw('<body>');
    w.flush();
    expect(chunks.map((c) => new TextDecoder().decode(c))).toEqual(['<head></head>', '<body>']);
  });

  it('a delivered chunk is not reused by later writes', () => {
    const { w, chunks } = recorder({ highWaterMark: 8 });
    w.raw('aaaa');
    w.flush();
    w.raw('bbbb');
    w.flush();
    expect(chunks.map((c) => new TextDecoder().decode(c))).toEqual(['aaaa', 'bbbb']);
  });
});

describe('mark and insert', () => {
  it('insert puts text at the mark, behind what was written before it', () => {
    expect(written((w) => {
      w.raw('<body>');
      w.mark();
      w.raw('<main>…</main>');
      w.insert('<script>B</script>');
    })).toBe('<body><script>B</script><main>…</main>');
  });

  it('several inserts at one mark come out in the order they were made', () => {
    expect(written((w) => {
      w.raw('a');
      w.mark();
      w.raw('z');
      w.insert('1');
      w.insert('2');
      w.insert('3');
    })).toBe('a123z');
  });

  it('a new mark replaces the old one; what was inserted stays where it was', () => {
    expect(written((w) => {
      w.raw('a');
      w.mark();
      w.raw('b');
      w.insert('1');
      w.mark();
      w.raw('c');
      w.insert('2');
    })).toBe('a1b2c');
  });

  it('a mark at the very start', () => {
    expect(written((w) => {
      w.mark();
      w.raw('body');
      w.insert('head');
    })).toBe('headbody');
  });

  it('an insert that is multi-byte, across chunk edges and an uncopied static piece', () => {
    const [big] = statics('B'.repeat(20));
    const { w, chunks } = recorder({ highWaterMark: 8 });
    w.raw('abcdef');
    w.mark();
    w.s(big!);
    w.raw('zz');
    w.insert('𝄞ñ✓ insert');
    w.flush();
    expect(decode(chunks)).toBe(`abcdef𝄞ñ✓ insert${'B'.repeat(20)}zz`);
    expect(chunks).toContain(big);
  });

  it('a mark inside a buffer that was closed later, with more after it, still lands in place', () => {
    const [big] = statics('B'.repeat(20));
    const { w, chunks } = recorder({ highWaterMark: 8 });
    w.raw('ab');
    w.mark();
    w.raw('cd');
    w.s(big!);
    w.insert('+');
    w.flush();
    expect(chunks.map((c) => new TextDecoder().decode(c))).toEqual(['ab', '+', 'cd', 'B'.repeat(20)]);
  });

  it('an insert after a flush, with a mark set since, lands at the new mark', () => {
    const { w, chunks } = recorder();
    w.raw('one');
    w.flush();
    w.raw('two');
    w.mark();
    w.raw('three');
    w.insert('+');
    w.flush();
    expect(chunks.map((c) => new TextDecoder().decode(c))).toEqual(['one', 'two', '+', 'three']);
  });

  it('an insert is a chunk of its own, in its place', () => {
    const { w, chunks } = recorder();
    w.raw('<body>');
    w.mark();
    w.raw('<main></main>');
    w.insert('<script>B</script>');
    w.flush();
    expect(chunks.map((c) => new TextDecoder().decode(c))).toEqual(['<body>', '<script>B</script>', '<main></main>']);
  });

  it('with no mark an insert goes to the start of what is pending', () => {
    const { w, chunks } = recorder();
    w.raw('body');
    w.insert('head');
    w.flush();
    expect(decode(chunks)).toBe('headbody');
  });

  it('a flush takes the mark back to the start', () => {
    const { w, chunks } = recorder();
    w.raw('a');
    w.mark();
    w.raw('b');
    w.flush();
    w.raw('c');
    w.insert('+');
    w.flush();
    expect(chunks.map((c) => new TextDecoder().decode(c))).toEqual(['ab', '+', 'c']);
  });

  it('empty writes and an empty insert add nothing, and no empty chunk is ever delivered', () => {
    const [empty] = statics('');
    const { w, chunks } = recorder({ highWaterMark: 0 });
    w.raw('a');
    w.mark();
    w.insert('');
    w.raw('');
    w.text('');
    w.s(empty!);
    w.raw('b');
    w.flush();
    expect(decode(chunks)).toBe('ab');
    expect(chunks.every((c) => c.length > 0)).toBe(true);
  });
});

describe('htmlStream', () => {
  it('a synchronous render becomes the stream of its bytes', async () => {
    const [open, close] = statics('<p>', '</p>');
    const chunks = await readAll(htmlStream((w) => {
      w.s(open!);
      w.text('a & b');
      w.s(close!);
    }));
    expect(decode(chunks)).toBe('<p>a &amp; b</p>');
  });

  it('a render that writes nothing is an empty stream', async () => {
    expect(await readAll(htmlStream(() => {}))).toEqual([]);
  });

  it('honours highWaterMark', async () => {
    const chunks = await readAll(htmlStream((w) => w.raw('x'.repeat(20)), { highWaterMark: 8 }));
    expect(chunks.map((c) => c.length)).toEqual([8, 8, 4]);
  });

  it('a flush reaches the reader before the render goes on', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let finished = false;
    const reader = htmlStream(async (w) => {
      w.raw('<head></head>');
      w.flush();
      await gate;
      w.raw('<body></body>');
      finished = true;
    }).getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toBe('<head></head>');
    expect(finished).toBe(false);
    release();
    const second = await reader.read();
    expect(new TextDecoder().decode(second.value)).toBe('<body></body>');
    expect((await reader.read()).done).toBe(true);
  });

  it('a render that throws errors the stream, after what was already delivered', async () => {
    const boom = new Error('boom');
    const reader = htmlStream(async (w) => {
      w.raw('sent');
      w.flush();
      await Promise.resolve();
      w.raw('lost');
      throw boom;
    }).getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('sent');
    await expect(reader.read()).rejects.toBe(boom);
  });

  it('a synchronous throw errors the stream', async () => {
    const boom = new Error('sync');
    await expect(readAll(htmlStream(() => { throw boom; }))).rejects.toBe(boom);
  });

  it('cancelled, the render runs to its end and its writes go nowhere without throwing', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let done!: () => void;
    const finished = new Promise<void>((resolve) => { done = resolve; });
    let threw: unknown = null;
    const reader = htmlStream(async (w) => {
      w.raw('a');
      w.flush();
      await gate;
      try {
        w.raw('b'.repeat(STREAM_BUFFER * 2));
        w.text('c');
        w.flush();
      } catch (error) {
        threw = error;
      }
      done();
    }).getReader();
    await reader.read();
    await reader.cancel();
    release();
    await finished;
    expect(threw).toBeNull();
  });
});
