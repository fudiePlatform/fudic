/**
 * The start tag of one element whose attributes are only known when painting: a spread, a
 * `class:`/`style:` over a literal, an attribute written twice, a component's host, an `<option>`
 * of a `<select>` with a live value.
 *
 * The attributes live in an ordered map with the operations the browser applies, and the tag is
 * written with the serializer's rules once it is complete.
 */

import { guardUrl, type LiveProperty } from '@fudic/dom';
import {
  liveText,
  setAttrsOn,
  setStyleOn,
  swapClassOn,
  toggleClassOn,
  type AttrMap,
} from './attr-ops.js';
import { startTagHtml } from './tags.js';

export interface StartTag {
  readonly tag: string;
  get(name: string): string | undefined;
  set(name: string, value: string): void;
  /** A URL attribute, through the same guard the browser applies. */
  url(name: string, value: unknown): void;
  setAttrs(next: readonly unknown[], prev: readonly unknown[] | undefined, except: readonly string[]): void;
  toggleClass(token: string, on: boolean): void;
  setStyle(property: string, value: unknown): void;
  swapClass(next: unknown, prev: unknown): void;
  remove(name: string): void;
  /** A live property of an `<input>` or an `<option>`: the attribute it writes, or none. */
  live(name: LiveProperty, value: unknown): void;
  /**
   * An attribute set after everything else is: the `slot` a parent gives a component host,
   * which the host's own `render` writes after adding its attributes.
   */
  last(name: string, value: string): void;
  /** The tag as HTML, for a `<head>` composed as text. */
  html(): string;
}

/** The writer's side of a start tag: what it holds, and how it is written. */
export class StartTagImpl implements StartTag {
  readonly attrs: AttrMap = new Map();

  constructor(readonly tag: string) {}

  get(name: string): string | undefined {
    return this.attrs.get(name);
  }
  set(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  url(name: string, value: unknown): void {
    this.attrs.set(name, guardUrl(this.tag, name, value));
  }
  setAttrs(next: readonly unknown[], prev: readonly unknown[] | undefined, except: readonly string[]): void {
    setAttrsOn(this.attrs, this.tag, next, prev, except);
  }
  toggleClass(token: string, on: boolean): void {
    toggleClassOn(this.attrs, token, on);
  }
  setStyle(property: string, value: unknown): void {
    setStyleOn(this.attrs, property, value);
  }
  swapClass(next: unknown, prev: unknown): void {
    swapClassOn(this.attrs, next, prev);
  }
  remove(name: string): void {
    this.attrs.delete(name);
  }
  live(name: LiveProperty, value: unknown): void {
    const text = liveText(value);
    if (text === undefined) this.attrs.delete(name);
    else this.attrs.set(name, text);
  }
  last(name: string, value: string): void {
    this.#last.push([name, value]);
  }
  /** What `last` set, applied when the tag is written. */
  readonly #last: (readonly [string, string])[] = [];

  /** The tag as HTML; `chosen` is what a `<select>`'s value decided for an `<option>`. */
  html(chosen?: boolean): string {
    if (this.#last.length === 0) return startTagHtml(this.tag, this.attrs, chosen);
    // Set after everything else, as a map sets: a name already there keeps its place.
    const attrs = new Map(this.attrs);
    for (const [name, value] of this.#last) attrs.set(name, value);
    return startTagHtml(this.tag, attrs, chosen);
  }
}

/** A start tag to fill and then write with `HtmlWriter.start`. */
export function startTag(tag: string): StartTag {
  return new StartTagImpl(tag);
}
