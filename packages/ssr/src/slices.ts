/**
 * The hydration payload of one rendered page (SDD-15 §3.1, §3.3): the identity each hydratable
 * instance is given while rendering, and the slice of state each one publishes.
 *
 * Only the server assigns identity: the client READS the `data-fud-id` the parser left in the DOM
 * and never writes one.
 */

/**
 * The state payload of one rendered page: `offsets` of length `n+1` and the flat `data`
 * (SDD-15 §3.3). `offsets[id]` opens the slice of instance `id` and `offsets[id+1]` closes
 * it, so the id IS the index and there is no intermediate table.
 */
export interface HydrationState {
  readonly offsets: readonly number[];
  readonly data: readonly unknown[];
}

/** The state of one part of a page (SDD-70): the slices from instance `first` on. */
export interface HydrationPart extends HydrationState {
  readonly first: number;
}

/**
 * One CELL an instance publishes: something parent and child have to end up holding the very
 * same object of (BUG-24 §4.2).
 *
 * Two fields and the difference between them is the whole of `$` versus `$f`. `of` is the
 * live thing — the signal, or the function — and it is only ever an IDENTITY here: the server
 * never calls it, it registers it, so that anyone who later serialises that same object writes
 * its address instead. `value` is what the slot carries, and a cell that has none is a
 * callback: `@code { @client }` does not run on this side, so there is nothing to write down.
 */
export interface CellDecl {
  readonly of: unknown;
  readonly value?: unknown;
}

/**
 * The marker a consumer's slot carries in place of the value: the address of the cell.
 *
 * It is a WIRE format, not a shared type — `@fudic/core` declares the same two shapes at the
 * reading end and the two packages depend on neither each other nor a third. That is the same
 * arrangement `fud-state` itself already has, and it is what keeps the runtime out of the
 * server's dependency graph.
 */
type CellRef = readonly [owner: number, slot: number];
type CellMark = { readonly $: CellRef } | { readonly $f: CellRef };

/**
 * The marker an INSTANT carries in a slot: its milliseconds since the epoch (SDD-61 §3.12).
 *
 * JSON has no date, and `JSON.stringify` would quietly write one as its ISO text, so the client
 * would read a string where the server held a `Date` — and a `signal(now())` that hydrates would
 * hold text. A number and not the ISO text, because it is exact and an invalid date has one too:
 * `NaN`, which travels as `null`. Like the cell marker, a wire format `@fudic/core` declares at
 * the reading end. Marked at any depth of a list or a plain object: a DTO of the `.fudapi` with a
 * `Date` field, handed to a component that hydrates, has to arrive a `Date` too.
 */
type InstantMark = { readonly $d: number };

/** Whether `value` is an object JSON writes field by field: no class, no `toJSON` of its own. */
const isPlain = (value: object): boolean => {
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
};

/**
 * `value` with every instant in it marked. What holds none is handed back as it is — the same
 * object, not a copy — so a slot with no date costs one walk and nothing more.
 */
function wire(value: unknown): unknown {
  if (value instanceof Date) return { $d: value.getTime() } satisfies InstantMark;
  if (typeof value !== 'object' || value === null || !(Array.isArray(value) || isPlain(value))) return value;
  const entries = Object.entries(value);
  const wired = entries.map(([key, field]) => [key, wire(field)] as const);
  if (wired.every(([, field], i) => field === entries[i]![1])) return value;
  return Array.isArray(value) ? wired.map(([, field]) => field) : Object.fromEntries(wired);
}

export class HydrationSlices {
  /** The slice reserved for each claimed instance: `length` IS the next id. */
  readonly #slices: (readonly unknown[])[] = [];

  /**
   * Every cell published so far, by the live object it is a cell OF.
   *
   * Keyed by identity and not by name, and that is what makes forwarding work for free: a
   * component that hands a prop it received on to a grandchild is holding the very object its
   * own parent held, so the address it serialises is the ORIGINAL owner's. A name would have
   * had to be requalified at every hop, and one hop that forgot would mint a second cell for
   * one signal — the exact bug BUG-24 exists to prevent.
   */
  readonly #cells = new Map<unknown, CellMark>();

  /** Slices already sent by `part`. */
  #sent = 0;

  /**
   * Take the next id and RESERVE its slice.
   *
   * Identity is assigned while RENDERING and not while compiling: a `@foreach` over
   * `data.items` produces N instances that only exist once the data arrives. The id is known by
   * the PARENT, which builds the host; the values are known by the CHILD, in its own `render`.
   * Reserving the slice keeps the two halves square: a hydratable child whose `render` never
   * fills it leaves an empty slice (`offsets[id] === offsets[id+1]`), which is exactly what it
   * means, instead of shifting every following offset by one.
   */
  claim(): number {
    this.#slices.push([]);
    return this.#slices.length - 1;
  }

  /**
   * Fill the slice of instance `id`.
   *
   * ## The cells go BEHIND the props (BUG-24 §4.2)
   *
   *     slice = [ ...values, ...cells, ioc? ]
   *
   * so no index that exists today moves, and a component with no cell serialises exactly the
   * bytes it serialised before. Every cell is REGISTERED here, under the address it occupies;
   * the values are resolved against the registry when the payload is built, because a value may
   * itself BE a cell somebody publishes later — a route owns the `<body>` and fills its slice
   * after the components it handed a signal to.
   */
  fill(id: number, values: readonly unknown[], cells: readonly CellDecl[] = [], ioc?: number): void {
    // An id nobody claimed has no slice, and filling nothing is the honest answer.
    if (id >= this.#slices.length) return;
    cells.forEach((cell, i) => {
      const ref: CellRef = [id, values.length + i];
      // No value to serialise is not a degenerate cell, it is a CALLBACK — and `$f` is what
      // tells the runtime it has to raise the owner before it can hand this slice over.
      this.#cells.set(cell.of, 'value' in cell ? { $: ref } : { $f: ref });
    });
    this.#slices[id] = [
      ...values,
      // JSON has no `undefined`: a callback's reserved slot is written as `null`, which is
      // exactly what «reserved, with nothing in it» has to look like on the wire.
      ...cells.map((cell) => cell.value ?? null),
      // The container's node, LAST — behind the props and behind the cells, so no index
      // that exists today moves (SDD-38 §4.5). A number and not a container: what crosses
      // the wire are values, and the browser rebuilds the tree from the published map.
      ...(ioc === undefined ? [] : [ioc]),
    ];
  }

  /**
   * The payload accumulated so far. The offsets are prefix sums over the slices in id order:
   * a child finishes its `render` before a later sibling claims its own id, so the order slices
   * ARRIVE in is not the order of the ids. The order of the reservations is.
   */
  state(): HydrationState {
    return this.#from(0);
  }

  /**
   * The state of the instances claimed since the last call, for a page that goes out in parts
   * (SDD-70 §3.5): `first` is the id of the first one, and the ids keep counting across parts.
   * Each slice goes out once, in the part that claimed it.
   */
  part(): HydrationPart {
    const first = this.#sent;
    this.#sent = this.#slices.length;
    return { first, ...this.#from(first) };
  }

  #from(from: number): HydrationState {
    const offsets: number[] = [0];
    const data: unknown[] = [];
    for (const slice of this.#slices.slice(from)) {
      // A slot holding the very object somebody published is written as that object's
      // ADDRESS, and the runtime resolves it back before handing the slice over.
      data.push(...slice.map((value) => this.#cells.get(value) ?? wire(value)));
      offsets.push(data.length);
    }
    return { offsets, data };
  }
}
