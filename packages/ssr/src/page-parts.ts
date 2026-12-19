/**
 * A page that goes out in parts (SDD-70 §3.5, §4.2).
 *
 * Part 0 is the body up to the first `@await`; each `@await` starts a new one. Every part
 * carries ONE data block in front of it and a marker behind it:
 *
 *     <script type="application/json" data-fud-part="1">{…}</script>
 *     …what part 1 painted…
 *     <!--fud-end-->
 *
 * The block holds what that part produced and nothing else: the state of the instances it
 * claimed (the ids keep counting), the `later` fields it awaited, what it published to the
 * container; and in part 0, what the page publishes once — its static maps, its route, its
 * `data`. The marker tells the browser the parser has read the part whole. A comment, so it
 * renders nothing and is legal anywhere, inside a `<table>` as much as a `<ul>`.
 *
 * A part is painted without yielding, so nothing of it has left when it ends, and its block —
 * which only exists once the part is painted — is inserted IN FRONT of it. Part 0's goes right
 * after the `<body>` start tag, so the browser reads it inside the body.
 */

import { escapeJson } from './json-block.js';
import { publishedSeed } from './seed.js';
import { statics } from './statics.js';
import type { HydrationPart } from './slices.js';
import type { IocNode } from './ioc.js';
import type { HtmlWriter } from './writer.js';

/** The marker that closes every part. */
export const PART_END = '<!--fud-end-->';

const [PART_END_BYTES] = statics(PART_END) as [Uint8Array];

/** What a `later` field came to, as the wrapper settled it (SDD-70 §3.4). */
export type Settled = { readonly ok: unknown } | { readonly error: unknown; readonly cause?: unknown };

export interface PagePartsOptions {
  /** What part 0 publishes once, by key: `tree`, `bus`, `eager`, `route`, `data`. */
  readonly first: Readonly<Record<string, unknown>>;
  /** Whether the `later` fields travel: only when the route publishes its `data`. */
  readonly fields: boolean;
  /** The request's container, when the page injects: its map and its published seed. */
  readonly ioc?: IocNode;
}

/** The block of each part, one after the other. */
export class PartBlocks {
  readonly #options: PagePartsOptions;
  readonly #state: () => HydrationPart;
  #index = 0;
  #fields: Record<string, Settled> = {};
  /** The container map last written: it is written again only when it grew. */
  #ioc = '';
  /** The keys of the seed already published. */
  readonly #seeded = new Set<string>();

  constructor(options: PagePartsOptions, state: () => HydrationPart) {
    this.#options = options;
    this.#state = state;
  }

  /** What a `later` field came to, for the block of the part being painted. */
  field(name: string, settled: Settled): void {
    if (!this.#options.fields) return;
    this.#fields[name] = 'ok' in settled ? { ok: settled.ok } : { error: settled.error };
  }

  /** The block of the part that ends now — `''` when it has nothing to say — and the next one starts. */
  next(): string {
    const block = this.#block();
    const index = this.#index++;
    if (Object.keys(block).length === 0) return '';
    return `<script type="application/json" data-fud-part="${index}">${escapeJson(JSON.stringify(block))}</script>`;
  }

  #block(): Record<string, unknown> {
    const block: Record<string, unknown> = this.#index === 0 ? { ...this.#options.first } : {};
    const state = this.#state();
    if (state.offsets.length > 1) block['state'] = [state.first, state.offsets, state.data];
    if (Object.keys(this.#fields).length > 0) block['fields'] = this.#fields;
    this.#fields = {};
    const ioc = this.#options.ioc;
    if (ioc !== undefined) this.#container(ioc, block);
    return block;
  }

  /**
   * The container tree as rendered so far, when it grew — the whole map, which the browser
   * replaces — and the entries of the seed published since the last part.
   */
  #container(ioc: IocNode, block: Record<string, unknown>): void {
    const map = ioc.map();
    const text = JSON.stringify(map);
    if (map[0].length > 1 && text !== this.#ioc) {
      block['ioc'] = map;
      this.#ioc = text;
    }
    const seed = publishedSeed(ioc) ?? {};
    const fresh = Object.entries(seed).filter(([key]) => !this.#seeded.has(key));
    for (const [key] of fresh) this.#seeded.add(key);
    if (fresh.length > 0) block['di'] = Object.fromEntries(fresh);
  }
}

/** The parts of a page, written into its writer. */
export class PageParts {
  readonly #w: HtmlWriter;
  readonly #blocks: PartBlocks;

  constructor(w: HtmlWriter, options: PagePartsOptions) {
    this.#w = w;
    this.#blocks = new PartBlocks(options, () => w.hydrationPart());
  }

  /** Where part 0's block goes: called right after the `<body …>` start tag is written. */
  begin(): void {
    this.#w.mark();
  }

  /** What a `later` field came to, for the block of the part being painted. */
  field(name: string, settled: Settled): void {
    this.#blocks.field(name, settled);
  }

  /** The part painted so far leaves, with its block and its marker, before the page waits. */
  cut(): void {
    this.#close();
    this.#w.flush();
  }

  /** The last part: its block and its marker. The closing tags the emit writes follow. */
  end(): void {
    this.#close();
  }

  #close(): void {
    this.#w.insert(this.#blocks.next());
    this.#w.s(PART_END_BYTES);
  }
}
