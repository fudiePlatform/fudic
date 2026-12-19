/**
 * A page built as a tree that goes out in parts (SDD-70 §3.5, §4.2): the blocks of `PageParts`,
 * around what `partSerializer` writes of the tree at each cut.
 *
 * The block is text yielded in FRONT of the part, and not a node of the tree: when a part is
 * written its content is already built, and its state only exists once it is. Part 0's goes
 * right after the `<body>` start tag, so the browser reads it inside the body.
 */

import type { SsrNode } from './tree.js';
import type { SsrDom } from './ssr-dom.js';
import { partSerializer, type PartSerializer } from './parts.js';
import { PART_END, PartBlocks, type PagePartsOptions, type Settled } from './page-parts.js';
import { FLUSH, type HtmlPiece } from './stream.js';

export class TreePageParts {
  readonly #body: SsrNode;
  readonly #parts: PartSerializer;
  readonly #blocks: PartBlocks;
  #first = true;

  constructor(dom: SsrDom, body: SsrNode, options: PagePartsOptions) {
    this.#body = body;
    this.#parts = partSerializer(body);
    this.#blocks = new PartBlocks(options, () => dom.hydrationPart());
  }

  /** What a `later` field came to, for the block of the part being painted. */
  field(name: string, settled: Settled): void {
    this.#blocks.field(name, settled);
  }

  /**
   * The part built so far, and `FLUSH`: it leaves before the page waits. `at` is where the
   * page goes on appending: it and its ancestors stay open, and everything else is closed
   * before the marker, so the marker lands right where the part ends.
   */
  *cut(at: SsrNode): Generator<HtmlPiece> {
    yield* this.#write(at);
    yield FLUSH;
  }

  /** The last part, and the rest of the body: the marker goes before the closing tags. */
  *end(): Generator<HtmlPiece> {
    yield* this.#write(this.#body);
    yield* this.#parts.end();
  }

  *#write(at: SsrNode): Generator<string> {
    const pieces = this.#parts.part(at);
    // Part 0 opens the `<body>`, and its block goes inside it.
    if (this.#first) yield pieces.next().value as string;
    this.#first = false;
    const block = this.#blocks.next();
    if (block !== '') yield block;
    yield* pieces;
    yield PART_END;
  }
}
