/**
 * A tiny indentation-aware line writer for code generation. It exists so the emit
 * produces readable, correctly-indented source without hand-managed whitespace or
 * nested template-literal concatenation — codegen is structured, not string soup.
 *
 * It also carries the output↔source mapping (SDD-13 / SDD-19 §4.6): a line may be
 * built from typed segments, some anchored to a `.fud` source offset. Because the
 * writer is the single place that knows the output layout (indentation + line joins),
 * it is the single place that can turn those anchors into generated offsets — the
 * pairs `SourceMapBuilder` consumes. Plain `line()` calls carry no mapping.
 */

/** A generated↔source offset pair: `generatedOffset` in the emit output, `sourceOffset` in the `.fud`. */
export interface EmitMapping {
  readonly generatedOffset: number;
  readonly sourceOffset: number;
  /**
   * The identifier the author wrote here, when this anchor is on one.
   *
   * It becomes the fifth field of the map segment, and it is what lets a debugger answer
   * `n()` in the console: the minifier renamed `n` to `p`, and a map that carries positions
   * and nothing else has no way to say they are the same name. Without it the console
   * resolves `n` against the GENERATED scope, where it means whatever the minifier put there.
   */
  readonly name?: string;
}

/** A fragment of a line anchored to a `.fud` source offset (a verbatim slice of user code). */
export interface MappedPart {
  readonly text: string;
  /** UTF-16 offset in the `.fud` source this fragment was sliced from. */
  readonly src: number;
  /**
   * Anchors INSIDE `text`: `at` is an offset within the fragment, `src` the `.fud` offset it
   * came from, and `name` the identifier when the anchor sits on one.
   *
   * One anchor per fragment is enough to find the fragment and nothing else. A debugger breaks
   * on a LINE and resolves a variable by NAME, so a fragment with a single anchor has one
   * breakpointable line and no names at all. The caller supplies these because it is the only
   * one that still holds the original source and the splices it made into the copy.
   */
  readonly anchors?: readonly Anchor[];
}

/** One anchor inside a `MappedPart`. */
export interface Anchor {
  /** Offset within the fragment's own text. */
  readonly at: number;
  /** The `.fud` offset it maps to. */
  readonly src: number;
  /** The identifier at this position, when it is one. */
  readonly name?: string;
}

/** A place of the `.fud`, as the start of a line: where a debugger lands for it, and nothing written. */
export const here = (at: number): MappedPart => ({ text: '', src: at });

/**
 * An element a walk adopts. Its variable is worth keeping only when something reads it, or when
 * something inside the element needs the walk to go down into it — and both are known only once
 * the whole module is written. So the walk writes its lines as always, marking which ones are
 * the element's own, and the module drops them at the end (`settle`) if nobody needed them.
 */
export class Adopted {
  /** Whether the variable stays: read by something other than its own walk. Until `settle`, yes. */
  kept = true;
  /** Whether the walk goes down into the element. Until `settle`, yes. */
  descends = true;
  /** Whether its cursor step stays: something after it in its level reads the cursor. Until `settle`, yes. */
  steps = true;
  /** Whether its descent opens a cursor someone steps with. Until `settle`, yes. */
  opens = true;
  #inside = false;

  constructor(
    readonly name: string,
    readonly parent: Adopted | null,
    readonly level: Siblings,
  ) {
    level.members.push(this);
  }

  /** Something that is not an element's adoption was written inside this element's descent. */
  holdsMore(): void {
    this.#inside = true;
  }

  get holds(): boolean {
    return this.#inside;
  }
}

/**
 * The elements of one level, in order. `closed` when nobody reads the level's cursor once its
 * walk is done — a component's own level, not a block body that hands the cursor back nor a hole
 * that shares it with its layout — so the steps after the last element kept are steps to nowhere.
 */
export class Siblings {
  /** The elements, and where something else reads the cursor: a construct adopts from it. */
  readonly members: (Adopted | 'reads')[] = [];
  constructor(
    readonly closed: boolean,
    /** The element whose children these are, or `null` at the root of a walk. */
    readonly owner: Adopted | null,
  ) {}

  /** Something at this point of the level reads the cursor. */
  reads(): void {
    this.members.push('reads');
  }
}

/**
 * An element's adoption: `v = cursor;` while its variable is kept, then the cursor step while
 * something after it reads the cursor — either, both, or nothing and no line at all.
 */
export interface OwnedPart {
  readonly of: Adopted;
  readonly cursor: string;
}

/** A list of names — a `let` header, a release — that leaves out the elements nobody kept. */
export interface ListPart {
  readonly list: readonly (string | Adopted)[];
  readonly sep: string;
}

/** A piece of a line: a literal string, or a source-anchored fragment. */
export type LinePart = string | MappedPart;

/** Which line of an element's descent: `{`, the cursor it opens, `}`, or a call into it from outside. */
export type DescentRole = 'open' | 'head' | 'close' | 'call';

interface Segment {
  readonly text: string;
  readonly src?: number;
  readonly anchors?: readonly Anchor[];
  readonly of?: OwnedPart;
  readonly list?: ListPart;
}

interface Line {
  readonly indent: number;
  readonly segments: readonly Segment[];
  readonly into?: { readonly adopted: Adopted; readonly role: DescentRole };
  /** Omitted when its lists leave no name: a `let` with nothing to declare. */
  readonly unlessEmpty?: true;
}

const toSegment = (part: LinePart | OwnedPart | ListPart): Segment => {
  if (typeof part === 'string') return { text: part };
  if ('list' in part) return { text: '', list: part };
  if ('of' in part) return { text: '', of: part };
  // The field is omitted rather than set to `undefined`: `exactOptionalPropertyTypes`.
  return part.anchors === undefined
    ? { text: part.text, src: part.src }
    : { text: part.text, src: part.src, anchors: part.anchors };
};

const listText = (part: ListPart): string =>
  part.list.flatMap((item) => (typeof item === 'string' ? [item] : item.kept ? [item.name] : [])).join(part.sep);

/** What a segment renders as, once `settle` has decided. */
const segmentText = (seg: Segment): string => {
  if (seg.list !== undefined) return listText(seg.list);
  if (seg.of !== undefined) {
    const { of: a, cursor } = seg.of;
    const step = `${cursor} = $dom.nextElementSibling(${cursor});`;
    if (!a.kept) return step;
    return a.steps ? `${a.name} = ${cursor}; ${step}` : `${a.name} = ${cursor};`;
  }
  return seg.text;
};

/** Whether a line is in the output at all. */
const visible = (l: Line): boolean => {
  if (l.into !== undefined && !l.into.adopted.descends) return false;
  if (l.into?.role === 'head' && !l.into.adopted.opens) return false;
  // The adoption of an element whose parent the walk no longer goes down into, or of one whose
  // cursor step leads nowhere.
  const gone = (a: Adopted): boolean => (!a.kept && !a.steps) || a.parent?.descends === false;
  if (l.segments.some((s) => s.of !== undefined && gone(s.of.of))) return false;
  return l.unlessEmpty !== true || l.segments.some((s) => s.list !== undefined && listText(s.list) !== '');
};

/** Two paths written as one, and whether any line belongs to only one of them. */
export interface MergedPaths {
  readonly writer: CodeWriter;
  readonly split: boolean;
}

/** The longest run of lines two lists have in common, in order, as index pairs. */
function commonLines(a: readonly string[], b: readonly string[]): readonly (readonly [number, number])[] {
  const longest = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      longest[i]![j] = a[i] === b[j] ? longest[i + 1]![j + 1]! + 1 : Math.max(longest[i + 1]![j]!, longest[i]![j + 1]!);
    }
  }
  const out: [number, number][] = [];
  let [i, j] = [0, 0];
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) out.push([i++, j++]);
    else if (longest[i + 1]![j]! >= longest[i]![j + 1]!) i += 1;
    else j += 1;
  }
  return out;
}

/** Strings, templates and regular expressions out of the way of a count of braces. */
const QUOTED = /'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/gu;

/** Whether these lines can go inside an `if`: they close what they open, and declare for nobody else. */
function standsAlone(lines: readonly Line[]): boolean {
  let depth = 0;
  for (const l of lines) {
    const text = l.segments.map((s) => (s.of === undefined && s.list === undefined ? s.text : '')).join('');
    if (depth === 0 && /^\s*(?:let|const|var|function|class)\b/u.test(text)) return false;
    for (const brace of text.replace(QUOTED, '').match(/[{}]/gu) ?? []) {
      depth += brace === '{' ? 1 : -1;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

const wholeName = (name: string): RegExp => new RegExp(`(?<![\\w$])${name.replaceAll('$', '\\$')}(?![\\w$])`, 'u');

export class CodeWriter {
  readonly #lines: Line[] = [];
  #depth = 0;

  /** Append one line at the current indentation. An empty string is a blank line. */
  line(text = ''): this {
    // A blank line stays blank regardless of depth (matches the historical `''` output).
    this.#lines.push(text === '' ? { indent: 0, segments: [] } : { indent: this.#depth, segments: [{ text }] });
    return this;
  }

  /**
   * Append one line built from mixed parts at the current indentation. A plain string
   * part is literal; a `MappedPart` is a verbatim source slice anchored to its offset,
   * recorded as a mapping. The concatenated text is byte-identical to the equivalent
   * `line(concatenation)`.
   */
  mappedLine(...parts: readonly (LinePart | OwnedPart | ListPart)[]): this {
    this.#lines.push({ indent: this.#depth, segments: parts.map(toSegment) });
    return this;
  }

  /** A line of an element's descent: it goes when the walk turns out not to need to go down. */
  descentLine(adopted: Adopted, role: DescentRole, ...parts: readonly LinePart[]): this {
    this.#lines.push({ indent: this.#depth, segments: parts.map(toSegment), into: { adopted, role } });
    return this;
  }

  /** A line around a list of names, left out when the list keeps none. */
  listLine(...parts: readonly (LinePart | ListPart)[]): this {
    this.#lines.push({ indent: this.#depth, segments: parts.map(toSegment), unlessEmpty: true });
    return this;
  }

  /**
   * Decide, for every element adopted in this module, whether its variable and its descent are
   * needed — and so what `toString` and `mappings` write. Called once, on the module's writer,
   * when nothing else will be written into it: its names are unique in the module, so whether
   * one is read is whether it appears anywhere but in the lines that are its own.
   */
  settle(): this {
    const order: Adopted[] = [];
    const seen = new Set<Adopted>();
    const note = (a: Adopted): void => {
      if (!seen.has(a)) order.push(a);
      seen.add(a);
    };
    const read: string[] = [];
    const open: Adopted[] = [];
    for (const l of this.#lines) {
      if (l.into !== undefined) {
        note(l.into.adopted);
        if (l.into.role === 'open') open.push(l.into.adopted);
        if (l.into.role === 'close') open.pop();
        continue;
      }
      let adoption = false;
      for (const s of l.segments) {
        if (s.of !== undefined) {
          note(s.of.of);
          adoption = true;
        } else if (s.list !== undefined) {
          for (const item of s.list.list) if (typeof item !== 'string') note(item);
        } else {
          read.push(s.text);
        }
      }
      // Anything inside a descent that is not the adoption of an element below needs the walk there.
      if (!adoption && l.segments.some((s) => s.text !== '' || s.list !== undefined)) for (const a of open) a.holdsMore();
    }
    const text = read.join('\n');
    const below = new Set<Adopted>();
    // The deepest first, so each element is decided after everything inside it.
    const depth = (a: Adopted): number => (a.parent === null ? 0 : 1 + depth(a.parent));
    for (const a of order.toSorted((x, y) => depth(y) - depth(x))) {
      a.descends = a.holds || below.has(a);
      a.kept = a.descends || wholeName(a.name).test(text);
      if (a.kept && a.parent !== null) below.add(a.parent);
    }
    for (const level of new Set(order.map((a) => a.level))) {
      let ahead = !level.closed;
      for (const a of level.members.toReversed()) {
        if (a === 'reads') {
          ahead = true;
          continue;
        }
        a.steps = ahead;
        ahead ||= a.kept;
      }
      if (level.owner !== null) level.owner.opens = ahead;
    }
    return this;
  }

  /**
   * Splice another writer's lines in at the current indentation, carrying their
   * mappings. Each incoming line is re-indented by the current depth — byte-identical
   * to copying `other.toString().split('\n')` through `line()`, but the source anchors
   * survive the copy (splitting to strings would lose them).
   */
  appendWriter(other: CodeWriter): this {
    for (const l of other.#lines) {
      this.#lines.push({ ...l, indent: l.segments.length === 0 ? 0 : this.#depth + l.indent });
    }
    return this;
  }

  /**
   * Two bodies that walk the same tree, as one: the lines they share once, in their order, and the
   * ones only one of them has behind `flag`, which is true for `self`. Each path still runs exactly
   * its own lines, one after another, so nothing about either changes but where it is written.
   *
   * `null` when that cannot be said of the text: a run of lines that opens a brace it does not close,
   * or declares a name for the lines after it, cannot go inside an `if`.
   */
  mergedWith(other: CodeWriter, flag: string): MergedPaths | null {
    const ids = new Map<object, number>();
    const id = (o: object): number => ids.get(o) ?? (ids.set(o, ids.size), ids.size - 1);
    const keyOf = (l: Line): string =>
      JSON.stringify([
        l.into === undefined ? '' : `${id(l.into.adopted)} ${l.into.role}`,
        // An anchor to the source with no text of its own is no difference between two lines.
        l.segments.flatMap((s) => (s.of !== undefined ? [id(s.of.of), s.of.cursor] : s.list !== undefined ? [id(s.list)] : s.text === '' ? [] : [s.text])),
      ]);
    const [mine, theirs] = [this.#lines, other.#lines];
    const pairs = commonLines(mine.map(keyOf), theirs.map(keyOf));
    const writer = new CodeWriter();
    const put = (lines: readonly Line[], deeper: number): void => {
      for (const l of lines) writer.#lines.push({ ...l, indent: l.indent + deeper });
    };
    let split = false;
    let [i, j] = [0, 0];
    for (const [a, b] of [...pairs, [mine.length, theirs.length] as const]) {
      const [here, there] = [mine.slice(i, a), theirs.slice(j, b)];
      if (here.length + there.length > 0) {
        if (!standsAlone(here) || !standsAlone(there)) return null;
        split = true;
        const depth = (here[0] ?? there[0])!.indent;
        const brace = (text: string): number => writer.#lines.push({ indent: depth, segments: [{ text }] });
        brace(here.length > 0 ? `if (${flag}) {` : `if (!${flag}) {`);
        put(here.length > 0 ? here : there, 1);
        if (here.length > 0 && there.length > 0) {
          brace('} else {');
          put(there, 1);
        }
        brace('}');
      }
      if (a < mine.length) put([mine[a]!], 0);
      [i, j] = [a + 1, b + 1];
    }
    return { writer, split };
  }

  /** Whether nothing has been written yet — an empty body is emitted as `() => {}`. */
  get empty(): boolean {
    return this.#lines.length === 0;
  }

  indent(): this {
    this.#depth += 1;
    return this;
  }

  dedent(): this {
    this.#depth = Math.max(0, this.#depth - 1);
    return this;
  }

  #renderLine(l: Line): string {
    if (l.segments.length === 0) return '';
    return '  '.repeat(l.indent) + l.segments.map(segmentText).join('');
  }

  toString(): string {
    return this.#lines
      .filter(visible)
      .map((l) => this.#renderLine(l))
      .join('\n');
  }

  /**
   * The output↔source mappings anchored so far, with generated offsets computed over
   * the final `toString()` layout. Sorted by nothing here — `SourceMapBuilder` sorts.
   */
  mappings(): readonly EmitMapping[] {
    const out: EmitMapping[] = [];
    let offset = 0;
    const lines = this.#lines.filter(visible);
    lines.forEach((l, i) => {
      const prefixLen = l.segments.length === 0 ? 0 : l.indent * 2;
      let col = prefixLen;
      for (const seg of l.segments) {
        const text = segmentText(seg);
        if (seg.src !== undefined) {
          out.push({ generatedOffset: offset + col, sourceOffset: seg.src });
          // And every anchor the caller put inside the fragment — line starts and identifiers.
          // The generated offset is this fragment's position plus the offset within it; the
          // source offset and the name came from whoever still had the original.
          for (const a of seg.anchors ?? []) {
            out.push(
              a.name === undefined
                ? { generatedOffset: offset + col + a.at, sourceOffset: a.src }
                : { generatedOffset: offset + col + a.at, sourceOffset: a.src, name: a.name },
            );
          }
        }
        col += text.length;
      }
      offset += col; // prefix + all segment text = the rendered line length
      if (i < lines.length - 1) offset += 1; // the '\n' inserted by join
    });
    return out;
  }
}
