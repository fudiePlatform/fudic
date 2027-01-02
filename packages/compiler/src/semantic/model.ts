/**
 * Public contracts of the semantic pass (SDD-12 §3). Kept in their own module so the
 * analyzers and the `analyze()` runner both depend on the interfaces without importing
 * each other (no cycle through `analyze.ts`).
 */

import type { Node } from '../types/index.js';
import type { Diagnostic, ParseResult } from '../types/index.js';
import type { StructuredDocument } from '../document/index.js';
import type { JsBatchResult, FragmentId } from '../oxc/index.js';
import type { BaselineContext } from './baseline.js';

/** Everything an analyzer needs. Assembled by the pipeline (fragment collection is SDD-11 §7). */
export interface SemanticInput {
  readonly source: string;
  readonly document: StructuredDocument;
  /** Batched JS AST (SDD-11). */
  readonly js: JsBatchResult;
  /**
   * The Oxc fragment a JS-bearing node was registered as. Keyed by the node that OWNS the
   * JS span: the `RazorExpression` for interpolations/headers, the chunk node
   * (`NeutralJs`) for `@code` parts. `undefined` when the node
   * was never registered or its fragment failed to parse (FUD0170 already covered it).
   */
  fragmentId(node: Node): FragmentId | undefined;
  /** Declared component tags (from `<link rel="component">`). Injected; see §7 for its origin. */
  readonly components: ComponentRegistry;
  /**
   * What the linked `.fudapi` bring into the view without an import (SDD-60 §3.14): whether one
   * gives `data` (it declares `load`), and the names of their functions and forms. ABSENT when
   * the caller cannot know: `data` then follows the role, as before.
   */
  readonly apis?: {
    readonly data: boolean;
    readonly names: ReadonlySet<string>;
    /** The fields of `load` marked `later` (SDD-70): what an `@await` may wait for. Absent: none. */
    readonly later?: ReadonlySet<string>;
  };
  /**
   * Absolute path of the document, when the host knows it: the importer of its `@code`'s own
   * imports, and where a diagnostic reported in another file (a store, SDD-61 §3.9) points back.
   */
  readonly path?: string;
  /**
   * The source of a module of the PROJECT that `importer` imports as `specifier` (SDD-61 §4.1):
   * what lets the server cut follow a store or a data module. `undefined` when the specifier is
   * not a module of the project, or cannot be read. ABSENT: the host cannot read modules, and
   * the project's imports are not checked.
   *
   * The cache is the host's: the same object back while the text is the same is what keeps the
   * module parsed once per version.
   */
  readModule?(specifier: string, importer: string): ProjectModule | undefined;
  /**
   * What the project asks of the browser (SDD-83 §3.4): its Baseline and what it allows. ABSENT:
   * the host cannot say, and the markup and the `<style>` are not judged.
   */
  readonly baseline?: BaselineContext;
}

/** A module of the project, read by the host (SDD-61 §4.1). */
export interface ProjectModule {
  /** Absolute path: the file a diagnostic inside it is reported on. */
  readonly path: string;
  readonly source: string;
  /**
   * Whether it is in its project's folder of pipes (SDD-71 §3.5, decision 172): its `export
   * default` is a pipe the view may import. The host knows the folder; the compiler does not.
   */
  readonly pipe?: boolean;
  /**
   * Whether it was reached by a package specifier and lives in a fudic library: a package with a
   * `fudic.json` (SDD-66 §4.2, amending SDD-61 §3.9). Its `export default` is data under the same
   * rules as a module of the project; any other package is not the project's, and is `FUD1150`.
   */
  readonly library?: boolean;
}

/**
 * What the child declares about one prop. Declared in `binding/crossing.ts` and re-exported
 * from here: a rule the emit and this pass both read cannot live inside either of them.
 */
import type { ComponentDeclaredProps, ComponentValue } from '../binding/index.js';
export type { ComponentDeclaredProps } from '../binding/index.js';

/**
 * Resolves whether a custom tag is a declared component (decision 41). Cross-file; injected (DIP).
 *
 * The contract questions are OPTIONAL, and `undefined` from any is a legitimate answer meaning
 * «I cannot know». The build serves them off the resolved graph, which holds the child's own
 * document; a host that cannot read the child leaves them out, and the rules that need them
 * stay silent instead of guessing (BUG-23 §4.4).
 *
 * There is no question about a child's slots, nor a rule for a prop the child does not declare
 * or a required one nobody passes: TypeScript reports all three over the projection, in the
 * editor and — since SDD-35 — in the build, so `FUD0197`–`FUD0199` were retired.
 */
export interface ComponentRegistry {
  has(tag: string): boolean;
  /** What the tag declares as props, or `undefined` when it cannot be known. */
  propsOf?(tag: string): readonly ComponentDeclaredProps[] | undefined;
  /**
   * Whether the tag HYDRATES, or `undefined` when it cannot be known.
   *
   * A fact about the whole GRAPH and not about one file — a component that is level 1 alone
   * becomes level 3 the moment an ancestor hands it a reactive prop — so only a caller holding
   * the resolved graph can answer it. It is what makes `FUD0202` decidable at build time
   * instead of a `TypeError` in the browser.
   */
  hydratable?(tag: string): boolean | undefined;
  /** Whether the tag WRITES that prop (`prop.set(…)`), or `undefined` when unknowable. */
  writes?(tag: string, prop: string): boolean | undefined;
  /**
   * Whether the tag is a control-component (`formassociated`, decision 111), or `undefined`
   * when it cannot be known. What lets an `error` marker describe it from outside (BUG-42 §4.9).
   */
  formAssociated?(tag: string): boolean | undefined;
  /** What `$value` reads off the tag, when it is a control-component with a field of its own. */
  readonly fieldValue?: ComponentValue;
}

/**
 * What a name of the component being checked can cross AS (BUG-24 §4.9).
 *
 * Its own reactives, its `@client` functions, and the props it received as cells — a component
 * that FORWARDS a callback is feeding a channel with something that is not a function of its
 * own, and reading that as an error would break the one thing props-spec decision 153 exists to
 * allow.
 */
export type CrossingKind = 'signal' | 'computed' | 'fn';

/** What a rule about the FORM of a crossing needs: the tree, the child's contract, and this. */
export type ChannelInput = Pick<SemanticInput, 'source' | 'document'> & {
  /** What the rule asks about a child: its props, and the two graph facts only a build knows. */
  readonly components: Pick<ComponentRegistry, 'propsOf' | 'hydratable' | 'writes'>;
  readonly names: ReadonlyMap<string, CrossingKind>;
  /** The names whose kind the file cannot tell — its imports: TypeScript checks what they are. */
  readonly opaque?: ReadonlySet<string>;
};

/**
 * Resolved semantic facts the emit consumes. Empty in v1 by design: the facts §1 anticipates
 * (effective level, component catalog, bus map) are all deferred — the bus map is out of v1
 * (§8.4), the catalog enters via the injected `ComponentRegistry`, and no analyzer computes a
 * level yet. The shape exists so `analyze()` can grow facts without changing its signature.
 */
export interface SemanticModel {
  readonly _empty?: never;
}

/**
 * What a rule about MARKUP alone needs: the tree and the registry, no JavaScript.
 *
 * It exists so the two contract rules of BUG-23 §4.4 have exactly one implementation with
 * two callers — the semantic pass, which passes a whole `SemanticInput`, and the build, which
 * has a resolved graph and no Oxc batch of the entry to hand over. A rule that both the
 * editor and the build apply cannot be written twice.
 */
export type MarkupInput = Pick<SemanticInput, 'document' | 'components'>;

/** What an analyzer is handed to report with. */
export type Report = (diagnostic: Diagnostic) => void;

/** One semantic rule. Reports diagnostics and may contribute to the model. */
export interface Analyzer {
  readonly name: string;
  run(input: SemanticInput, report: (d: Diagnostic) => void): void;
}

/** The result an analyzer runner returns. */
export type SemanticResult = ParseResult<SemanticModel>;
