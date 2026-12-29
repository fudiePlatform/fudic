/**
 * Public contracts of the virtual emitter (SDD-23 §3.1).
 *
 * Types only, no behaviour: the emitter, the server and the tests all depend on these
 * shapes without depending on each other.
 */

import type { ComponentValue, Span } from '@fudic/compiler';

/**
 * A synthetic file handed to a language service, plus the mapping back to the `.fud`.
 *
 * The client `.fud.ts` and one `.fud.<n>.css` per `<style>` (§4.1). What the server runs is a
 * `.fudapi`, typed by its own module (SDD-60 §4.7).
 */
export interface VirtualFile {
  /** Virtual path, derived from the `.fud` path (§4.1). */
  readonly fileName: string;
  readonly languageId: 'typescript' | 'css';
  readonly text: string;
  readonly mappings: readonly Mapping[];
}

/** One stretch of generated text and the source stretch it stands for. */
export interface Mapping {
  /** Offset in the `.fud`. */
  readonly sourceOffset: number;
  /** Offset in the generated virtual file. */
  readonly generatedOffset: number;
  /** Length in the generated file. */
  readonly length: number;
  /**
   * Length in the `.fud`. Equal to `length` for verbatim copies, which is the overwhelming
   * majority — user text is copied 1:1 precisely so that columns survive.
   *
   * The two differ only where a stretch *stands for* source it does not reproduce: a tag
   * projected as `$C_app_missing` is 14 characters standing for the 11 of `app-missing`.
   * Carrying one length for both sides would make that diagnostic underline three
   * characters of whatever follows the tag. Volar models the two sides separately for the
   * same reason.
   */
  readonly sourceLength: number;
  readonly caps: MappingCaps;
}

/**
 * Which LSP capabilities travel through this stretch of mapping.
 *
 * These are exactly Volar's six `CodeInformation` flags, under their own names: the server
 * forwards them as-is, with no translation. Inventing a private vocabulary here (`hover`,
 * `rename`, `definition`) would force a lossy 6→6 mapping at the boundary, and the loss
 * always falls on the same side — scaffolding becoming visible to the user.
 *
 * A stretch emitted from user code carries every flag `true` (except `format`); a stretch
 * of scaffolding — `function $tpl() {`, the synthetic `import type`s, `declare const data`
 * — carries them all `false` and is therefore invisible: no rename, no diagnostic, no
 * hover. This is the piece that separates a correct LSP from one that offers to rename
 * `$tpl`.
 */
export interface MappingCaps {
  /**
   * Completion inside the stretch.
   *
   * `{ isAdditional: true }` means «completions here are one voice, not the only one». Volar
   * runs a winner-takes-all merge: the first embedded code that answers a position claims it
   * and every other code is skipped — and since the root code is visited LAST, a projection
   * that answers would silence the server's own list (SDD-28). Marking a stretch additional
   * keeps TypeScript's answer and lets the others through beside it.
   */
  readonly completion: boolean | { readonly isAdditional: true };
  /** Diagnostics: reported back onto the source, or dropped. */
  readonly verification: boolean;
  /**
   * Hover, inlay hints, signature help, semantic tokens. `{ highlight: false }` keeps every one
   * of them but the colour, which the server gives instead (SDD-48).
   */
  readonly semantic: boolean | { readonly highlight: false };
  /** Definition, references, rename, highlight. */
  readonly navigation: boolean;
  /** Document symbols, folding, linked editing. */
  readonly structure: boolean;
  /**
   * Whether the stretch takes part in formatting. Always `false`: formatting is SDD-26,
   * over the source. A virtual file is never formatted — its layout *is* the mapping.
   */
  readonly format: boolean;
}

/**
 * Resolves what the current file's `<link>` elements point at (SDD-23 §2).
 *
 * A narrow port with no I/O, deliberately: the emitter must not read the filesystem, and
 * the semantic pass's `ComponentRegistry` (`has(tag)`) only answers yes/no. The workspace
 * index that feeds this lives in the language server (SDD-24 §4.5); in tests it is a map.
 */
export interface FileRegistry {
  /** Path of the `.fud` a tag resolves to, or `undefined` when it is not declared. */
  component(tag: string): string | undefined;
  /** Path of this file's layout, when it declares `<link rel="layout">`. */
  layout(): string | undefined;
  /**
   * This file's `<link rel="snippet">`, in source order (SDD-29 §4.11).
   *
   * By LINK and not by name, because the import is by file: a snippet file's whole
   * declaration list comes in at once, and which names those are is a question for the
   * TypeScript program, not for this registry.
   */
  snippets(): readonly SnippetImport[];
  /**
   * The `.fudapi` this file links with `<link rel="server">`, read (SDD-60 §4.7). Absent on a
   * host that cannot read them: the file then gets nothing from its links.
   */
  servers?(): readonly ServerImport[];
  /** What `$value` reads off a component tag, when it is a control with a field of its own. */
  readonly fieldValue?: ComponentValue;
}

/** One linked `.fudapi`, as the projection needs it (SDD-60 §3.14). */
export interface ServerImport {
  /** `<id>` of the file: its module is `fudic:<id>`. */
  readonly id: string;
  /** It declares `load`, which gives the page its `data`. */
  readonly load: boolean;
  /** Its functions and its forms: the names the file gets without importing them. */
  readonly names: readonly string[];
  /** The fields of its `load` marked `later` (SDD-70): what `@await` takes. Absent: none. */
  readonly later?: readonly LaterField[];
  /**
   * The fields of the forms it gives, by form and then by path (`data.proof`), with their type
   * as written: what tells a file input bound to a `file` from one bound to a `str` (SDD-81
   * §3.7). A form the host could not find is left out, and its controls go unchecked.
   */
  readonly fields?: Readonly<Record<string, Readonly<Record<string, FormFieldType>>>>;
}

/** One field of a linked form: its type as the `.fudapi` writes it, without `?` (`file[]`). */
export interface FormFieldType {
  readonly type: string;
  /** The types of its `accept` rule. */
  readonly accept?: string;
}

/** A field of `load` marked `later`, as the editor offers it after `@await data.` (SDD-70). */
export interface LaterField {
  readonly name: string;
  /** The type as the `.fudapi` writes it: `Person[]`. What it resolves to. */
  readonly type: string;
}

/** One `<link rel="snippet">`, as the projection needs it. */
export interface SnippetImport {
  /** The `href` AS THE AUTHOR WROTE IT, so the virtual file imports what the editor shows. */
  readonly href: string;
  /** The `as` namespace, with its span, when the link declares one. */
  readonly namespace?: { readonly name: string; readonly span: Span };
}
