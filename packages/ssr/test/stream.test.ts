import { describe, it, expect } from 'vitest';
import { FLUSH, flushHead, htmlToByteStream, type HtmlPiece } from '../src/stream.js';

async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array[]> {
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return chunks;
    }
    chunks.push(value);
  }
}

function decodeAll(chunks: Uint8Array[]): string {
  const decoder = new TextDecoder();
  return chunks.map((c) => decoder.decode(c, { stream: true })).join('') + decoder.decode();
}

interface SourceState {
  consumed: number;
  finished: boolean;
}

function* countingPieces(pieces: string[], state: SourceState): Generator<string> {
  try {
    for (const piece of pieces) {
      state.consumed += 1;
      yield piece;
    }
  } finally {
    state.finished = true;
  }
}

const tick = async (): Promise<void> => {
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
};

describe('htmlToByteStream (SDD-16 §6.5)', () => {
  it('respects backpressure: a slow consumer does not exhaust the source at once', async () => {
    const pieces = Array.from({ length: 20 }, (_, i) => `<i>${i}</i>`);
    const state: SourceState = { consumed: 0, finished: false };
    const stream = htmlToByteStream(countingPieces(pieces, state), { highWaterMark: 16 });
    const reader = stream.getReader();
    await tick(); // let the initial pull settle
    expect(state.consumed).toBeLessThan(pieces.length); // paused at desiredSize <= 0

    let text = '';
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      text += decoder.decode(value, { stream: true });
    }
    expect(text + decoder.decode()).toBe(pieces.join(''));
    expect(state.consumed).toBe(pieces.length);
    expect(state.finished).toBe(true);
  });

  it('cancel() closes the source iterator via return()', async () => {
    const pieces = Array.from({ length: 20 }, (_, i) => `piece-${i}`);
    const state: SourceState = { consumed: 0, finished: false };
    const stream = htmlToByteStream(countingPieces(pieces, state), { highWaterMark: 16 });
    const reader = stream.getReader();
    await reader.read();
    await reader.cancel();
    expect(state.finished).toBe(true);
    expect(state.consumed).toBeLessThan(pieces.length);
  });

  it('accepts an AsyncIterable (the seam the emit inherits)', async () => {
    async function* asyncPieces(): AsyncGenerator<string> {
      yield '<p>';
      await Promise.resolve();
      yield 'async';
      yield '</p>';
    }
    const chunks = await collect(htmlToByteStream(asyncPieces()));
    expect(decodeAll(chunks)).toBe('<p>async</p>');
  });

  it('an empty source produces an empty, closed stream', async () => {
    const chunks = await collect(htmlToByteStream([]));
    expect(chunks).toHaveLength(0);
  });
});

describe('htmlToByteStream — FLUSH (SDD-70 §3.6)', () => {
  const texts = (chunks: Uint8Array[]): string[] => chunks.map((c) => new TextDecoder().decode(c));

  it('a piece under 8 KB followed by FLUSH is its own chunk before the next piece is awaited', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let passedGate = false;
    async function* source(): AsyncGenerator<HtmlPiece> {
      yield '<head></head>';
      yield '<body>';
      yield FLUSH;
      await gate; // the field the page waits for
      passedGate = true;
      yield 'late</body>';
    }
    const reader = htmlToByteStream(source()).getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);
    expect(new TextDecoder().decode(first.value)).toBe('<head></head><body>');
    expect(passedGate).toBe(false); // delivered while the source still waits
    release();
    const second = await reader.read();
    expect(new TextDecoder().decode(second.value)).toBe('late</body>');
    expect(passedGate).toBe(true);
    expect((await reader.read()).done).toBe(true);
  });

  it('FLUSH with an empty buffer enqueues nothing', async () => {
    expect(await collect(htmlToByteStream([FLUSH]))).toHaveLength(0);
    const chunks = await collect(htmlToByteStream([FLUSH, 'a', FLUSH, FLUSH, 'b', FLUSH]));
    expect(texts(chunks)).toEqual(['a', 'b']);
  });

  it('works with a sync iterable: FLUSH cuts where coalescing would not', async () => {
    function* pieces(): Generator<HtmlPiece> {
      yield '<a>';
      yield FLUSH;
      yield '<b>';
      yield '<c>';
    }
    expect(texts(await collect(htmlToByteStream(pieces())))).toEqual(['<a>', '<b><c>']);
  });

  it('is the shared symbol, so another copy of the module speaks to this one', () => {
    expect(FLUSH).toBe(Symbol.for('fudic.ssr.flush'));
  });

  it('without FLUSH, coalescing is unchanged: one chunk under the mark, a cut at it', async () => {
    expect(texts(await collect(htmlToByteStream(['<a>', '<b>', '<c>'])))).toEqual(['<a><b><c>']);
    expect(
      texts(await collect(htmlToByteStream(['12', '345', '6', '78'], { highWaterMark: 4 }))),
    ).toEqual(['12345', '678']);
  });
});

describe('UTF-8 chunking (SDD-16 §6.6)', () => {
  it('never splits a multi-byte code point across chunks', async () => {
    const pieces = ['<div>', 'a🌍b', '🚀', 'ñ€𝄞', '🇪🇸', '</div>'];
    const chunks = await collect(htmlToByteStream(pieces, { highWaterMark: 4 }));
    expect(chunks.length).toBeGreaterThan(1);
    // A fatal, non-streaming decoder throws on any partial sequence.
    const fatal = new TextDecoder('utf-8', { fatal: true });
    const text = chunks.map((c) => fatal.decode(c)).join('');
    expect(text).toBe(pieces.join(''));
  });
});

describe('the buffer of a page (SDD-70 §3.9)', () => {
  const texts = (chunks: Uint8Array[]): string[] => chunks.map((c) => new TextDecoder().decode(c));

  it('flushHead: the first piece leaves on its own, the rest coalesces as before', async () => {
    const head = '<!DOCTYPE html><html><head><title>x</title></head>';
    const chunks = texts(await collect(htmlToByteStream(flushHead([head, '<body>', '</body>', '</html>']))));
    expect(chunks).toEqual([head, '<body></body></html>']);
  });

  it('flushHead reads an async render and a FLUSH of its own passes through', async () => {
    async function* page(): AsyncGenerator<HtmlPiece> {
      yield '<head></head>';
      yield '<p>';
      yield FLUSH;
      yield '</p>';
    }
    const pieces: HtmlPiece[] = [];
    for await (const piece of flushHead(page())) pieces.push(piece);
    expect(pieces).toEqual(['<head></head>', FLUSH, '<p>', FLUSH, '</p>']);
  });

  it('flushHead of an empty render yields nothing', async () => {
    const pieces: HtmlPiece[] = [];
    for await (const piece of flushHead([])) pieces.push(piece);
    expect(pieces).toEqual([]);
  });

  it('highWaterMark 0 sends every piece as it comes', async () => {
    expect(texts(await collect(htmlToByteStream(['<a>', '', '<b>', '<c>'], { highWaterMark: 0 })))).toEqual([
      '<a>',
      '<b>',
      '<c>',
    ]);
  });

  it('without options the mark is STREAM_BUFFER: 8192 bytes', async () => {
    const big = 'x'.repeat(8191);
    expect(texts(await collect(htmlToByteStream([big, 'y', 'z']))).map((t) => t.length)).toEqual([8192, 1]);
  });
});
