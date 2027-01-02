/**
 * The host filesystem, injected (SDD-15 §3).
 *
 * The compiler never touches `node:fs` or `node:path`: it is a library the Vite plugin, the
 * CLI and the language server each drive with their own I/O, and two of those three do not
 * have a filesystem at all in the sense the third means. Every pass that follows a `href` —
 * the component graph, the layout chain, the snippet scope — takes this and nothing else.
 *
 * It lives in `types/` rather than beside its first caller because it now has several, and
 * the one that came second cannot import the one that came first without a cycle.
 */
import type { OffsetMap } from '../expand/offsets.js';

export interface ResolveIo extends ApiIo {
  /** Read a `.fud` file's text by absolute path. */
  read(path: string): string;
  /**
   * Resolve an `href` written in `fromPath`.
   *
   * Relative (`./x.fud`, `../y.fud`) resolves against the file, as it always did. A BARE
   * specifier (`@acme/ui/card.fud`, `ui-kit/card.fud`) resolves as a package specifier from
   * that file's directory — the same algorithm an `import` would use, so the answer agrees
   * with what the bundler, `node` and the editor each already believe (SDD-43 §3.1).
   */
  resolve(fromPath: string, href: string): string;
  /**
   * When `read` returns a REWRITTEN text — the file compiled for one locale (SDD-58 §4.6) — the
   * text on disk and the map from the one to the other. Absent, or `undefined` for a file, and
   * what `read` returned is what is on disk.
   */
  origin?(path: string): { readonly source: string; readonly map: OffsetMap } | undefined;
}

/**
 * What the compiler needs to know about a linked `.fudapi` (SDD-60 §3.14), answered by the host.
 *
 * The compiler does not read contracts: it stays free of `@fudic/api` as it is free of the
 * filesystem. The host parses the file and hands over its facts. Structural, so a host may
 * build it from anything.
 */
export interface LinkedApi {
  /** `<id>` of the file: `routes/usuarios`. Its module is `fudic:<id>`. */
  readonly id: string;
  /** It declares `load` (and so gives the page its `data`). */
  readonly load: boolean;
  readonly paths: boolean;
  readonly layout: boolean;
  /** The names of its functions. */
  readonly functions: readonly string[];
  /** Its own forms, and the ones its functions take and its `load` fills: the names the view gets. */
  readonly forms: readonly string[];
  /** The forms its `load` fills: `data` holds the value of each, by its name. Absent: none. */
  readonly fills?: readonly string[];
  /** The `.fud` it is the sibling of, when it sits next to a route; absolute. */
  readonly route?: string;
  /**
   * The shape of `data`, when it declares `load` and the host can say it: what the page writes
   * `fud-data` with, and its chunk reads it back with, without one key on the wire (BUG-60 §3).
   */
  readonly data?: DataShape;
  /** The fields of its `load` marked `later` (SDD-70), in declaration order. Absent: none. */
  readonly later?: readonly string[];
  /**
   * The fields of each of its `forms`, by form and then by path (`data.proof`): what tells a
   * `<input type="file">` bound to a `file` from one bound to a `str`, and which `accept` it gets
   * (SDD-81 §3.7). Absent: the host cannot say, and those checks stay silent.
   */
  readonly fields?: Readonly<Record<string, Readonly<Record<string, LinkedField>>>>;
}

/** One field of a linked form (SDD-81 §3.7). */
export interface LinkedField {
  /** As written in the `.fudapi`, without `?`: `str`, `file`, `file[]`. */
  readonly type: string;
  /** The types of its `accept` rule: `image/png, image/jpeg`. */
  readonly accept?: string;
  /** What its rules say to the component that edits it, by the prop that takes it: `{ required: true, max: 8 }`. */
  readonly limits?: Readonly<Record<string, string | number | true>>;
}

/** A type of `data`: a primitive by its name, or one of the shapes around it (BUG-60 §3). */
export type DataTy =
  | string
  | { readonly list: DataTy }
  | { readonly opt: DataTy }
  | { readonly map: readonly [DataTy, DataTy] }
  | { readonly oneOf: readonly string[] }
  | { readonly ref: string };

/** The fields of `load`, and every `type` they reach by its name. Plain JSON. */
export interface DataShape {
  readonly fields: Readonly<Record<string, DataTy>>;
  readonly types: Readonly<Record<string, Readonly<Record<string, DataTy>>>>;
}

export interface ApiIo {
  /**
   * The facts of the `.fudapi` at `path`, or `undefined` when there is none. A host without
   * the method cannot know, and every rule that would need it stays silent.
   */
  api?(path: string): LinkedApi | undefined;
}
