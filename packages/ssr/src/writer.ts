/**
 * The writer a render paints into (SDD-95). The compiler writes a page as static pieces, encoded
 * once per isolate by `statics`, and holes; the writer copies the pieces into buffers, escapes and
 * encodes the holes into the same buffers, and hands the bytes on only at the points where the
 * render yields: the end of the `<head>`, each `@await`, and the end.
 *
 * Between two of those points a render is synchronous and nothing leaves, which is what lets the
 * block of a part — its state is only complete once the part is painted — go IN FRONT of it
 * (`mark`/`insert`).
 */

import { STREAM_BUFFER } from '@fudic/conventions';
import { escapeAttr, escapeText, guardUrl, htmlOf, iconUrl } from '@fudic/dom';
import { liveText, textareaText } from './attr-ops.js';
import { HydrationSlices, type CellDecl, type HydrationPart, type HydrationState } from './slices.js';
import { encoder, statics } from './statics.js';
import { StartTagImpl, type StartTag } from './start-tag.js';
import { optionChosen, shadowOpenHtml, type ShadowInit } from './tags.js';

export interface WriterOptions {
  /** The size of each buffer; `0` makes every write a chunk of its own. Default `STREAM_BUFFER`. */
  readonly highWaterMark?: number;
}

/** Where a render writes. One per request. */
export interface HtmlWriter {
  /** A static piece, as `statics` encoded it. */
  s(piece: Uint8Array): void;
  /** Text that goes out as it is: a `<style>` or `<script>` body, a sheet, a JSON block. */
  raw(text: string): void;
  /** A value in text context, escaped as `escapeText` does. */
  text(value: string): void;
  /** A value inside an attribute's quotes, escaped as `escapeAttr` does. */
  attr(value: string): void;
  /** A URL attribute's value, through `guardUrl(tag, name, value)` and then escaped. */
  url(tag: string, name: string, value: unknown): void;
  /** Trusted HTML, as `htmlOf` decides: markup when trusted, escaped text when not. */
  html(value: unknown): void;
  /**
   * A start tag whose attributes were only known when painting. An `<option>` inside `select()`
   * is chosen by its value; one with no `value` attribute is held until `endOption`, which knows
   * its text.
   */
  start(tag: StartTag): void;
  /** `<template shadowrootmode="open" …>` for `host`, and the `<link>`s of its sheets as files. */
  shadow(host: StartTag, init?: ShadowInit): void;
  /** `</template>`. */
  endShadow(): void;
  /** The content of a `<textarea>` with a live value. */
  textarea(value: unknown): void;
  /** The live value of the `<select>` whose start tag was just written: a list, for one with several. */
  select(value: unknown): void;
  /** `</select>`, and the value is forgotten. */
  endSelect(): void;
  /** `</option>`, writing first an option held by `start`. */
  endOption(): void;
  /**
   * The components of this page that stay as they are painted, though another page may move them.
   * Said once, before the body: without it, every one that could come up does.
   */
  keep(tags: readonly string[]): void;
  /** Whether an instance of `tag` comes up in this page, and so has to be claimed. */
  comesUp(tag: string): boolean;
  /** The next `data-fud-id`, with its slice reserved. */
  claim(): number;
  /**
   * The slice of instance `id`, or of the host whose tag carries it; an instance never claimed
   * (`undefined`, a host with no `data-fud-id`) has none.
   */
  state(id: number | StartTag | undefined, values: readonly unknown[], cells?: readonly CellDecl[], ioc?: number): void;
  /** The state claimed so far. */
  hydrationState(): HydrationState;
  /** The state claimed since the last part. */
  hydrationPart(): HydrationPart;
  /** Where the next `insert` goes; by default, and after every `flush`, the start of what is pending. */
  mark(): void;
  /** Text put at the mark; several go in the order they were called. */
  insert(text: string): void;
  /** The URL of the page's sprite of icons, for every `<use>` written from here on. */
  sprite(url: string): void;
  /** Hand on everything pending. */
  flush(): void;
}

const [END_TEMPLATE, END_SELECT, END_OPTION] = statics('</template>', '</select>', '</option>') as [
  Uint8Array,
  Uint8Array,
  Uint8Array,
];

/** What a render has written and not yet handed on: closed chunks, then the buffer being filled. */
class Chunks {
  readonly #list: Uint8Array[] = [];
  #buf: Uint8Array | undefined;
  #len = 0;
  #mark = 0;
  #offset = 0;

  constructor(readonly hwm: number) {}

  /** Static bytes: copied into the buffer, or — as large as a buffer — handed on as they are. */
  piece(bytes: Uint8Array): void {
    if (bytes.length === 0) return;
    if (this.hwm <= 0 || bytes.length >= this.hwm) {
      this.#close();
      this.#list.push(bytes);
      return;
    }
    if (this.#buf === undefined || bytes.length > this.hwm - this.#len) this.#open();
    this.#buf!.set(bytes, this.#len);
    this.#len += bytes.length;
  }

  /** Text encoded into the buffer; `encodeInto` writes whole code points, so none is split. */
  text(text: string): void {
    if (text === '') return;
    if (this.hwm <= 0) {
      this.#list.push(encoder.encode(text));
      return;
    }
    let rest = text;
    while (rest !== '') {
      if (this.#buf === undefined || this.#len === this.hwm) this.#open();
      const { read, written } = encoder.encodeInto(rest, this.#buf!.subarray(this.#len));
      if (read === 0) {
        if (this.#len > 0) {
          this.#open();
          continue;
        }
        // A code point wider than a whole buffer: a chunk of its own.
        const point = String.fromCodePoint(rest.codePointAt(0)!);
        this.#list.push(encoder.encode(point));
        rest = rest.slice(point.length);
        continue;
      }
      this.#len += written;
      rest = rest.slice(read);
    }
  }

  /**
   * The mark is a place in the sequence of chunks — the closed ones, then the buffer — and a byte
   * offset in that chunk. Nothing is split until something is inserted there.
   */
  mark(): void {
    this.#mark = this.#list.length;
    this.#offset = this.#len;
  }

  insert(text: string): void {
    if (text === '') return;
    if (this.#offset > 0) this.#split();
    this.#list.splice(this.#mark, 0, encoder.encode(text));
    this.#mark++;
  }

  /** Everything written, in order; the mark goes back to the start. */
  drain(): Uint8Array[] {
    this.#close();
    this.#mark = 0;
    this.#offset = 0;
    return this.#list.splice(0);
  }

  /** Cut the chunk the mark falls inside of, so the mark sits between two chunks. */
  #split(): void {
    const at = this.#offset;
    this.#offset = 0;
    const closed = this.#list[this.#mark];
    if (closed !== undefined) {
      // A mark at the very end of a chunk needs no cut: it is the boundary with the next one.
      if (at < closed.length) this.#list.splice(this.#mark, 1, closed.subarray(0, at), closed.subarray(at));
      this.#mark++;
      return;
    }
    // Inside the buffer being filled: what precedes the mark is closed, the rest moves to a new one.
    const rest = this.#buf!.slice(at, this.#len);
    this.#list.push(this.#buf!.subarray(0, at));
    this.#buf = new Uint8Array(this.hwm);
    this.#buf.set(rest);
    this.#len = rest.length;
    this.#mark = this.#list.length;
  }

  #open(): void {
    this.#close();
    this.#buf = new Uint8Array(this.hwm);
  }

  #close(): void {
    if (this.#buf !== undefined && this.#len > 0) this.#list.push(this.#buf.subarray(0, this.#len));
    this.#buf = undefined;
    this.#len = 0;
  }
}

/** An `<option>` held until its text is known: its tag, its text so far, and where it goes back. */
interface HeldOption {
  readonly tag: StartTagImpl;
  readonly outer: Chunks;
  text: string;
}

const decoder = new TextDecoder();

/** The text a static piece holds, as an option's value reads it: no comments, no escapes. */
function pieceText(bytes: Uint8Array): string {
  return decoder
    .decode(bytes)
    .replace(/<!--[\s\S]*?-->/gu, '')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&amp;/gu, '&');
}

class Writer implements HtmlWriter {
  readonly #sink: (chunk: Uint8Array) => void;
  readonly #hwm: number;
  readonly #slices = new HydrationSlices();
  #chunks: Chunks;
  #kept: ReadonlySet<string> = new Set();
  #select: readonly string[] | undefined;
  #sprite = '';
  #held: HeldOption | undefined;

  constructor(sink: (chunk: Uint8Array) => void, options: WriterOptions) {
    this.#sink = sink;
    this.#hwm = options.highWaterMark ?? STREAM_BUFFER;
    this.#chunks = new Chunks(this.#hwm);
  }

  s(piece: Uint8Array): void {
    this.#chunks.piece(piece);
    if (this.#held !== undefined) this.#held.text += pieceText(piece);
  }
  raw(text: string): void {
    this.#chunks.text(text);
    if (this.#held !== undefined) this.#held.text += text;
  }
  text(value: string): void {
    this.#chunks.text(escapeText(value));
    if (this.#held !== undefined) this.#held.text += value;
  }
  attr(value: string): void {
    this.#chunks.text(escapeAttr(value));
  }
  url(tag: string, name: string, value: unknown): void {
    const url = guardUrl(tag, name, value);
    this.attr(tag === 'use' ? iconUrl(url, this.#sprite) : url);
  }
  html(value: unknown): void {
    this.#chunks.text(htmlOf(value));
  }

  start(tag: StartTag): void {
    const t = tag as StartTagImpl;
    const href = t.tag === 'use' ? t.get('href') : undefined;
    if (href !== undefined) t.set('href', iconUrl(href, this.#sprite));
    if (this.#select === undefined || t.tag.toLowerCase() !== 'option') {
      this.#chunks.text(t.html());
      return;
    }
    const value = t.get('value');
    if (value !== undefined) {
      this.#chunks.text(t.html(optionChosen(value, '', this.#select)));
      return;
    }
    this.#held = { tag: t, outer: this.#chunks, text: '' };
    this.#chunks = new Chunks(this.#hwm);
  }

  endOption(): void {
    const held = this.#held;
    if (held !== undefined) {
      this.#held = undefined;
      const content = this.#chunks.drain();
      this.#chunks = held.outer;
      this.#chunks.text(held.tag.html(optionChosen(undefined, held.text, this.#select!)));
      for (const bytes of content) this.#chunks.piece(bytes);
    }
    this.#chunks.piece(END_OPTION);
  }

  shadow(host: StartTag, init?: ShadowInit): void {
    this.#chunks.text(shadowOpenHtml((host as StartTagImpl).attrs, init));
  }
  endShadow(): void {
    this.#chunks.piece(END_TEMPLATE);
  }

  textarea(value: unknown): void {
    this.text(textareaText(value));
  }
  select(value: unknown): void {
    this.#select = (Array.isArray(value) ? value : [value]).map((one) => liveText(one) ?? '');
  }
  endSelect(): void {
    this.#select = undefined;
    this.#chunks.piece(END_SELECT);
  }

  keep(tags: readonly string[]): void {
    this.#kept = new Set(tags);
  }
  comesUp(tag: string): boolean {
    return !this.#kept.has(tag);
  }
  claim(): number {
    return this.#slices.claim();
  }
  state(of: number | StartTag | undefined, values: readonly unknown[], cells?: readonly CellDecl[], ioc?: number): void {
    const id = typeof of === 'object' ? of.get('data-fud-id') : of;
    if (id === undefined) return;
    this.#slices.fill(+id, values, cells, ioc);
  }
  hydrationState(): HydrationState {
    return this.#slices.state();
  }
  hydrationPart(): HydrationPart {
    return this.#slices.part();
  }

  sprite(url: string): void {
    this.#sprite = url;
  }

  mark(): void {
    this.#chunks.mark();
  }
  insert(text: string): void {
    this.#chunks.insert(text);
  }
  flush(): void {
    for (const chunk of this.#chunks.drain()) this.#sink(chunk);
  }
}

/** A writer handing its bytes to `sink`. The final `flush` is the caller's. */
export function htmlWriter(sink: (chunk: Uint8Array) => void, options: WriterOptions = {}): HtmlWriter {
  return new Writer(sink, options);
}

/**
 * The bytes of a render as a stream: `run` paints into a writer, every `flush` hands on what it
 * wrote, and its end closes the stream. What `run` throws errors the stream once the chunks
 * already handed on have been read. A stream cancelled midway drops what is written after.
 */
export function htmlStream(
  run: (w: HtmlWriter) => void | Promise<void>,
  options: WriterOptions = {},
): ReadableStream<Uint8Array> {
  const queue: Uint8Array[] = [];
  let end: { readonly error?: unknown } | undefined;
  let cancelled = false;
  let wake: (() => void) | undefined;
  const signal = (): void => {
    const resume = wake;
    wake = undefined;
    resume?.();
  };
  const w = htmlWriter((chunk) => {
    if (cancelled) return;
    queue.push(chunk);
    signal();
  }, options);
  const finish = (state: { readonly error?: unknown }): void => {
    end = state;
    signal();
  };
  try {
    Promise.resolve(run(w)).then(
      () => {
        w.flush();
        finish({});
      },
      (error: unknown) => finish({ error }),
    );
  } catch (error) {
    finish({ error });
  }
  return new ReadableStream<Uint8Array>({
    async pull(controller): Promise<void> {
      while (queue.length === 0 && end === undefined) await new Promise<void>((resolve) => (wake = resolve));
      if (queue.length > 0) {
        for (const chunk of queue.splice(0)) controller.enqueue(chunk);
        return;
      }
      if ('error' in end!) controller.error(end!.error);
      else controller.close();
    },
    cancel(): void {
      cancelled = true;
      queue.length = 0;
    },
  });
}
