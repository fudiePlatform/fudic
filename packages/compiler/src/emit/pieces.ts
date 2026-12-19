/**
 * The static HTML of a server module (SDD-95 §4.1): what the server writes as bytes it encoded
 * once, between the holes it computes.
 *
 * The walk appends HTML to the piece in progress; anything else it writes — a hole, a statement,
 * a block of control flow — closes the piece first, so a piece is always written where the walk
 * wrote it. Every piece of a module is a constant of `$S`, and two equal pieces are one.
 */

import { CodeWriter, type LinePart, type ListPart, type OwnedPart } from './writer.js';

/** The pieces of one module, in the order they were first written. */
export class StaticTable {
  readonly #index = new Map<string, number>();
  readonly #pieces: string[] = [];

  /** The index of `piece` in `$S`. */
  at(piece: string): number {
    let i = this.#index.get(piece);
    if (i === undefined) {
      i = this.#pieces.length;
      this.#pieces.push(piece);
      this.#index.set(piece, i);
    }
    return i;
  }

  get empty(): boolean {
    return this.#pieces.length === 0;
  }

  /** The module's `$S`, encoded once when the module loads. */
  declaration(): string {
    return `const $S = statics(${this.#pieces.map((p) => JSON.stringify(p)).join(', ')});`;
  }
}

/** A code writer that also holds the static HTML written since the last statement. */
export class PieceWriter extends CodeWriter {
  readonly table: StaticTable;
  #piece = '';

  constructor(table: StaticTable) {
    super();
    this.table = table;
  }

  /** HTML, already escaped: it goes out as these bytes. */
  html(text: string): this {
    this.#piece += text;
    return this;
  }

  /** Write the piece in progress, if any. */
  flush(): this {
    if (this.#piece === '') return this;
    const piece = this.#piece;
    this.#piece = '';
    super.line(`$w.s($S[${this.table.at(piece)}]);`);
    return this;
  }

  override line(text = ''): this {
    this.flush();
    return super.line(text);
  }
  override mappedLine(...parts: readonly (LinePart | OwnedPart | ListPart)[]): this {
    this.flush();
    return super.mappedLine(...parts);
  }
  override appendWriter(other: CodeWriter): this {
    this.flush();
    if (other instanceof PieceWriter) other.flush();
    return super.appendWriter(other);
  }
  override indent(): this {
    this.flush();
    return super.indent();
  }
  override dedent(): this {
    this.flush();
    return super.dedent();
  }
}
