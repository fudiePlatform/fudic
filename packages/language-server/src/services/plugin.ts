/**
 * The server's own Volar service (SDD-24 §4.2–§4.4).
 *
 * Everything here answers over the `.fud` itself, never over an embedded document: these are the
 * features whose knowledge is this package's — what a `<link>` means, which tags are in scope,
 * what the layout declares, and the two rules of §4.4. Types, HTML and CSS are answered by their
 * own services, through the mapping.
 *
 * Every handler goes through `RequestStats.run`, which asks the cancellation token before doing
 * any work. That is the invariant of §5 made mechanical rather than remembered.
 */

import {
  CompletionItemKind,
  DiagnosticSeverity,
  InsertTextFormat,
} from 'vscode-languageserver-protocol';
import type {
  CodeAction,
  CompletionItem,
  CompletionList,
  Diagnostic as LspDiagnostic,
  DocumentLink,
  LanguageServiceContext,
  LanguageServicePlugin,
  Range,
  SemanticToken,
} from '@volar/language-service';
import {
  CLASS_PREFIX,
  DELEGATE_PREFIX,
  CONTROL_NAME,
  CONTROL_PROP,
  ERROR_NAME,
  FIELDS_NAME,
  SUMMARY_NAME,
  commentSyntaxAt,
  regionAt,
  span,
  type Diagnostic,
  type ElementNode,
  type Severity,
  type Span,
} from '@fudic/compiler';
import { docsUrl, type SourceDiagnostic } from '@fudic/diagnostics';
import type { TextDocument } from 'vscode-languageserver-textdocument';
import { URI } from 'vscode-uri';
import { COMPLETION_TRIGGER_CHARACTERS, SEMANTIC_TOKENS_LEGEND } from '../capabilities.js';
import type { CachedDocument } from '../document-cache.js';
import {
  fudBaselineDiagnostics,
  fudicDiagnostics,
  fudTrustedTypesDiagnostics,
  governFile,
  iconProblems,
  portableTypeDiagnostics,
  ROOT_CODE_ID,
  type FudicVirtualCode,
} from '@fudic/typecheck';
import { isFudSourceUri } from '../uri.js';
import { rangeOf as fileRangeOf } from '../fudapi/document.js';
import { iconItems } from './icons.js';
import type { WorkspaceIndex } from '../workspace-index.js';
import type { ProjectConfigs } from '../project-config.js';
import { translationsMarkdown, type Translations } from '../translations.js';
import type { RequestStats } from '../stats.js';
import { reindentLine } from '@fudic/formatter';
import { emmetCompletions } from './emmet.js';
import { formattedText } from './formatting.js';
import { apiHrefCompletions, hrefCompletions, relCompletions, type ApiFiles } from './href.js';
import { codeActions, explainAction } from './actions.js';
import { signalActions, trustedTypesActions } from './typed-actions.js';
import { baselineFeatureActions, supportsFixes } from './baseline-actions.js';
import {
  codeCompletionList,
  codeHover,
  CSS_COMMENT,
  nearbyCodes,
  RAZOR_COMMENT,
  SCRIPT_COMMENT,
  suppressionActions,
  type CommentDelimiters,
  type ShownDiagnostic,
  type SilenceTarget,
} from './suppressions.js';
import {
  attributeValueBindingAt,
  brokenValueContextAt,
  classContextAt,
  delegateContextAt,
  delegateValueContextAt,
  classValueContextAt,
  controlNameAt,
  controlValueAt,
  directiveContextAt,
  expressionValueContextAt,
  handlerContextAt,
  hrefContextAt,
  linkValueAt,
  type LinkValue,
  valueBegun,
  nativeGapContextAt,
  ownedByProjection,
  sectionContextAt,
  tagContextAt,
  wordContextAt,
  type NodeValue,
  type PartialName,
} from './position.js';
import {
  controlWants,
  componentFrame,
  formAttributeOffers,
  nodeMembersAt,
  nodesInScope,
  projectedOffset,
  reaches,
  summaryNodesOf,
  type FormAttributeOffer,
} from './forms.js';
import {
  adoptedStyleAt,
  adoptedStyleDiagnostics,
  adoptedStylesAt,
  guidePieceDiagnostics,
  referenceTargetIdsAt,
  templateAttributeAt,
  templateAttributeOffers,
} from './template-attrs.js';
import { copyToComponentActions, copyToPageActions } from './guide-actions.js';
import type { FileSystemScanner } from '../types.js';
import { typeScriptService } from './ts-service.js';
import { interpolates, scopeNames, templateScope } from './template-scope.js';
import { styleClassNames } from './classes.js';
import { delegateEvents, delegateNames, handlerHover } from './delegate.js';
import { sectionCompletions } from './sections.js';
import { contractFunctionsAt, linkedFunctions } from './contract-functions.js';
import { HOLE_TRIGGER_CHARACTERS, holeArgumentContextAt, slotsAround } from './hole-args.js';
import { parameterNames, renderArgContextAt, renderContextAt, renderOffers, signatureOf } from './render.js';
import { scopeAt, snippetsAt } from './snippets.js';
import { laterFields } from './await.js';
import {
  componentTags,
  documentLinks,
  linkInsertionFor,
  tagDefinitionAt,
  type TagCompletion,
} from './tags.js';
import { semanticTokens } from './semantic-tokens.js';
import { cardMarkdown, propDetails, tagCardAt } from './tag-card.js';
import { typedContract } from '@fudic/typecheck/contract';
import { tagReferencesAt } from './references.js';

/** What opens an expression, and therefore what every name in scope is written with. */
const EXPRESSION_PREFIX = '@';

/** What the service needs from the server around it. */
export interface FudicServiceContext {
  readonly index: WorkspaceIndex;
  /** The disk, for the actions that copy a piece of the guide (SDD-89 §3.9). Without it, none. */
  readonly fs?: FileSystemScanner;
  readonly stats: RequestStats;
  /**
   * Whether a TypeScript service is mounted alongside this one.
   *
   * It decides ONE thing: who answers at a binding value and at a `@` in markup. Both lists
   * are the template's scope, and both this service and the decorator over TypeScript can
   * produce it — so with TypeScript mounted this one must stay quiet or the developer sees
   * every name twice. Volar cannot arbitrate it: the mappings there are `isAdditional`, so
   * nothing claims the position and every plugin is asked.
   *
   * Absent means mounted, which is the safe default — the duplicate is the visible failure.
   */
  readonly typescript?: boolean;
  /**
   * What each workspace folder declares about itself (SDD-41). Used for ONE thing: the tag
   * the `component` skeleton proposes. Absent means the literal this server always wrote.
   */
  readonly configs?: ProjectConfigs;
  /** The icons the `.fud` at a path may use. Absent, or none to say, and neither offered nor checked. */
  readonly iconNames?: (path: string) => readonly string[] | undefined;
  /**
   * The catalogs of each app (SDD-58 §4.11), for the hover over a message. Absent means no
   * translation hover.
   */
  readonly translations?: Translations;
  /**
   * The `.fudapi` of each app (SDD-60 §4.7): the `href` of a `<link rel="server">` and the
   * route's contract the layout bulb writes into. Absent means neither.
   */
  readonly apis?: ApiFiles;
}

const SEVERITY: Readonly<Record<Severity, DiagnosticSeverity>> = {
  error: DiagnosticSeverity.Error,
  warning: DiagnosticSeverity.Warning,
  info: DiagnosticSeverity.Information,
  hint: DiagnosticSeverity.Hint,
};

/** A `.fud` span as an LSP range. */
export function rangeOf(document: TextDocument, span: Span): Range {
  return { start: document.positionAt(span.start), end: document.positionAt(span.end) };
}

/**
 * A compiler diagnostic as an LSP one. Same span, same code: nothing is translated. The code
 * carries its public explanation as `codeDescription`, so the editor shows it as a link.
 *
 * A related location in ANOTHER file travels as related information, its text read by `read`:
 * the place in a store a diagnostic of the view comes from (SDD-61 §3.9).
 */
export function toLspDiagnostic(
  document: TextDocument,
  diagnostic: Diagnostic,
  read?: (path: string) => string | undefined,
): LspDiagnostic {
  const related = (diagnostic.related ?? []).flatMap((r) => {
    const text = r.file === undefined ? undefined : read?.(r.file);
    if (r.file === undefined || text === undefined) return [];
    return [{ location: { uri: URI.file(r.file).toString(), range: fileRangeOf(r.file, text, r.span) }, message: r.message }];
  });
  return {
    range: rangeOf(document, diagnostic.span),
    severity: SEVERITY[diagnostic.severity],
    code: diagnostic.code,
    codeDescription: { href: docsUrl(diagnostic.code) },
    source: 'fudic',
    message: diagnostic.message,
    ...(related.length > 0 ? { relatedInformation: related } : {}),
  };
}

/**
 * The diagnostics of the document at `path`, each placed IN it.
 *
 * One reported in another file — a store the server cut of the view reached (SDD-61 §3.9) — is
 * shown at its use here, the related location in this file, and its own place becomes the
 * related one: pull diagnostics answer for the document asked about, and the use is what links
 * the two. One with no use here has nowhere to be shown in this document, and is left out.
 */
export function placedDiagnostics(path: string, diagnostics: readonly Diagnostic[]): readonly Diagnostic[] {
  return diagnostics.flatMap((diagnostic): Diagnostic[] => {
    if (diagnostic.file === undefined || diagnostic.file === path) return [diagnostic];
    const use = diagnostic.related?.find((r) => r.file === path);
    if (use === undefined) return [];
    const { severity, code, message, file } = diagnostic;
    return [{ severity, code, message, span: use.span, related: [{ span: diagnostic.span, file, message: REPORTED_HERE }] }];
  });
}

/** The related message of a diagnostic shown at its use: where it is reported. */
const REPORTED_HERE = 'reported here';

/**
 * The parse behind a document, or `undefined` when this document is not ours.
 *
 * The `CachedDocument` travels attached to the root virtual code, so asking for it costs nothing
 * and cannot disagree with what TypeScript was shown.
 *
 * The URI needs decoding first: Volar hands even the ROOT code over as an embedded document —
 * `volar-embedded-content://root/<encoded source uri>` — because the root is a virtual code like
 * any other. Its text and offsets are the source's, one to one, so once the real URI is
 * recovered everything downstream works in `.fud` coordinates.
 *
 * "Ours" is decided by the URI and the code id, never by `languageId`. Formatting and on-type
 * formatting are handed the SOURCE document, whose id is whatever the editor registered `.fud`
 * under — `fudic` in VS Code (SDD-25 §3.1), not the `fud` this server uses internally. Comparing
 * the two names silently hands `.fud` files to Volar's built-in TypeScript formatter, which is a
 * different formatter with different output: the same file then comes out of the editor and out
 * of `fudic format` with different quotes.
 *
 * The other embedded codes are excluded by id, for the same reason in reverse: the client and
 * server projections decode back to this very `.fud`, so a URI check alone accepts them — and
 * then every diagnostic of ours is reported twice, the second time on whatever span the
 * projection's own mapping table happens to point at.
 */
export function fudicDocumentOf(
  context: LanguageServiceContext,
  document: TextDocument,
): CachedDocument | undefined {
  const uri = URI.parse(document.uri);
  const decoded = context.decodeEmbeddedDocumentUri(uri);
  if (decoded !== undefined && decoded[1] !== ROOT_CODE_ID) return undefined;

  const source = decoded?.[0] ?? uri;
  if (!isFudSourceUri(source)) return undefined;

  const root = context.language.scripts.get(source)?.generated?.root as
    | FudicVirtualCode<CachedDocument>
    | undefined;
  return root?.document;
}

/**
 * The parsed `.fud` at `file`, through the same root code `fudicDocumentOf` reads — for a file
 * that is not the one being edited, such as the component a card is about.
 */
function fudicDocumentAt(context: LanguageServiceContext, file: string): CachedDocument | undefined {
  const root = context.language.scripts.get(URI.file(file))?.generated?.root as
    | FudicVirtualCode<CachedDocument>
    | undefined;
  return root?.document;
}

/** Whether two ranges of the same document overlap at all. */
function overlaps(a: Range, b: Range): boolean {
  const before = a.end.line < b.start.line ||
    (a.end.line === b.start.line && a.end.character < b.start.character);
  const after = b.end.line < a.start.line ||
    (b.end.line === a.start.line && b.end.character < a.start.character);
  return !before && !after;
}

/**
 * The diagnostics of `diagnostics` that are about the file at `path`: a comment bulb writes in the
 * file it was asked about, and one reported in another file is that file's to silence.
 */
export function ownDiagnostics(path: string, diagnostics: readonly SourceDiagnostic[]): SourceDiagnostic[] {
  return diagnostics.filter((d) => d.file === undefined || d.file === path);
}

/** The code of a feature newer than the project's Baseline, whose bulbs are this service's. */
const BASELINE_CODE = 'FUD1524';

/** How a comment is written on a line of its own before `offset` of a `.fud`: the comment of the region it starts in. */
function fudDelimiters(cached: CachedDocument, offset: number): CommentDelimiters {
  const syntax = commentSyntaxAt(cached.source, cached.html, offset);
  if (syntax.line !== undefined) return SCRIPT_COMMENT;
  return syntax.block[0] === RAZOR_COMMENT.open ? RAZOR_COMMENT : CSS_COMMENT;
}

/** «Move to `@supports`» and «Wrap in `@supports selector(…)`» for a `FUD1524` inside a `<style>`. */
function styleSupportsActions(cached: CachedDocument, document: TextDocument, diagnostic: ShownDiagnostic): CodeAction[] {
  const region = regionAt(cached.source, cached.html, diagnostic.span.start);
  if (region.kind !== 'css') return [];
  const body = region.span.start;
  const css = cached.source.slice(body, region.span.end);
  const local = { start: diagnostic.span.start - body, end: diagnostic.span.end - body };
  return supportsFixes(css, local).map((fix) => ({
    title: fix.title,
    kind: 'quickfix',
    diagnostics: [],
    edit: {
      changes: {
        [document.uri]: fix.edits.map((edit) => ({
          range: rangeOf(document, span(edit.span.start + body, edit.span.end + body)),
          newText: edit.newText,
        })),
      },
    },
  }));
}

/**
 * The tag after a `<`, as a plugin of its own (BUG-15 §4.6).
 *
 * A second plugin for one branch looks like too much until you see what decides the question in
 * Volar. The first plugin that returns non-empty items with a completion capability that is not
 * ADDITIONAL sets `mainCompletionUri`, and from then on every non-additional plugin over the
 * same document is skipped. That flag is a property of the PLUGIN, never of the position — so
 * one plugin cannot shadow Emmet inside an `href` and step aside inside a `<` at the same time.
 * Removing the early `return` from the tag branch changes nothing at all: measured, `<di` still
 * came back with the two workspace components and not one native tag.
 *
 * So the branch that has to merge moves to a plugin that is additional, and the ones that have
 * to answer alone stay in the one that is not. What that buys is the list a `.html` gives:
 * `app-badge` sorted ahead by its `sortText` (§6.4 of SDD-24), and behind it the hundred and
 * fifty native tags the HTML service owns. The server knows things the HTML service does not,
 * and not one of them is a reason to cover up the things it does.
 *
 * `href`, `@section ` and `class:` are untouched by this and stay exclusive: there a reply from
 * HTML is not one more voice, it is noise over a position whose answers are closed and local.
 *
 * The directive was to join it with BUG-23 §2.5 and does NOT: moving the branch here is not
 * enough, and the reason is a rule of Volar the BUG did not have in front of it. An additional
 * plugin only runs on the FIRST mapping of a request (`isFirstMapping`), and the embedded codes
 * are walked before the root — so as soon as the position also maps into the projection, which
 * is exactly what `@fore` does, this plugin is skipped and its snippets never reach the list.
 * The branch stays in `createFudicService` until that is decided; see the BUG's task 13.
 */
export function createFudicTagService(deps: FudicServiceContext): LanguageServicePlugin {
  const { index, stats } = deps;

  return {
    name: 'fudic-tags',
    capabilities: {
      completionProvider: { triggerCharacters: [...COMPLETION_TRIGGER_CHARACTERS] },
    },
    create(context) {
      return {
        // The whole reason this plugin exists, and it goes on the INSTANCE: Volar reads the
        // flag off what `create()` returns, never off the plugin around it. It also sorts this
        // one last, which is where a voice that adds to another one belongs.
        isAdditionalCompletion: true,

        provideCompletionItems(document, position, completionContext, token) {
          return stats.run(
            'tagCompletion',
            token,
            () => {
              const cached = fudicDocumentOf(context, document);
              if (cached === undefined) return undefined;
              // A hole's `(` or `,` (SDD-48) is the root service's alone; this one adds nothing.
              if (HOLE_TRIGGER_CHARACTERS.includes(completionContext.triggerCharacter ?? '')) return undefined;

              const offset = document.offsetAt(position);
              const tag = tagContextAt(cached.source, offset);
              if (tag !== undefined) {
                // The `<` is already written, so the tag name completes into what follows it.
                return list(
                  tagItems(cached, index, document, tag, (name, body) => `${name}${body}`),
                );
              }

              const region = regionAt(cached.source, cached.html, offset);

              // `.name=.` is `FUD0056`, and this plugin is ADDITIONAL — nothing silences it for
              // us, so it declines the position itself.
              if (brokenValueContextAt(cached.source, offset, region)) return undefined;

              // An empty position inside a NATIVE start tag: `<div |>`, `<div cla|>`.
              //
              // `class:red` is the grammar's, not a component's (decision 28), and a `<div>` was
              // the one place it could not be reached by asking: the list there is the HTML
              // service's, which has never heard of it. On a component the very same binding
              // arrives with `$gap`, so the two tags answered differently for no reason the
              // author could learn.
              //
              // Here, and not in `createFudicService`, for the reason the tag branch is here:
              // it has to MERGE. HTML's 151 attributes are right and stay; these go in front of
              // them, sorted `0_`.
              const native = nativeGapContextAt(cached.source, offset, region);
              if (native !== undefined) {
                const items = [
                  // `control` before the classes: inside a form it is the reason the tag is
                  // being written at all, and the classes of the file are always there.
                  ...controlItems(
                    formAttributeOffers(cached, native.element, false),
                    document,
                    native.name,
                  ),
                  // The root `<template>` of a component and its attributes (BUG-42 §4.11).
                  ...templateAttributeItems(cached, native.element, document, native.name),
                  // Not on the component's own tag or its root `<template>`: a class of this file
                  // styles nothing there (`FUD0720` on the host).
                  ...(componentFrame(cached.document).has(native.element)
                    ? []
                    : classBindingItems(cached, document, native.name)),
                  ...delegateBindingItems(cached, document, native.name, offset),
                ];
                return items.length === 0 ? undefined : list(items);
              }

              // Inside an attribute's value, with no `@` opened: the names the template can see,
              // each one writing the `@` that reaches them.
              //
              // Here rather than in `createFudicService` because this one has to MERGE. A value
              // is HTML's too — `role` has an enumeration, `href` has paths — and replacing that
              // list with ours would be trading one half of the answer for the other. The same
              // reason the tag branch lives here.
              //
              // And it works precisely because nothing else claims the position: an additional
              // plugin runs on the FIRST mapping alone, and a value with no `@` in it is
              // projected as a literal, which carries no completion. The moment a `@` is typed
              // there IS a projection to ask, this plugin is skipped, and the answer comes from
              // `ts-completion.ts` — the same names, with the types behind them.
              const binding = attributeValueBindingAt(cached.source, offset, region);
              if (binding === undefined) return undefined;
              // The value of a `delegate:` is a list of event names, answered whole by the root
              // service (`delegateEvents`): no name of the view can go there, with `@` or without.
              if (delegateValueContextAt(cached.source, offset, region) !== undefined) return undefined;

              // `shadowrootadoptedstylesheets="|"` on the root template: the `styles` of the
              // project's fudic.json that are not written yet. The list is space-separated, so
              // each item is a word and the editor replaces only the word under the caret.
              const written = adoptedStylesAt(cached, region);
              if (written !== undefined) {
                const names = deps.configs?.choosableStylesFor(cached.path) ?? [];
                const range = rangeOf(document, binding.span);
                const items = names
                  .filter((name) => !written.includes(name))
                  .map((name) => ({
                    label: name,
                    kind: CompletionItemKind.Color,
                    detail: 'styles of fudic.json',
                    sortText: `0_${name}`,
                    labelDetails: { description: 'fudic' },
                    // The word under the caret only: the value is a space-separated list.
                    textEdit: { range, newText: name },
                  }));
                return items.length === 0 ? undefined : list(items);
              }

              // `shadowrootreferencetarget="|"` on the root template: the ids of the template,
              // the only thing the bridge can point at (BUG-42 §4.11, `FUD0605`).
              const ids = referenceTargetIdsAt(cached, region);
              if (ids !== undefined) {
                const range = rangeOf(document, binding.span);
                const items = ids.map((id) => ({
                  label: id,
                  kind: CompletionItemKind.Reference,
                  detail: 'an id of this template',
                  sortText: `0_${id}`,
                  labelDetails: { description: 'fudic' },
                  textEdit: { range, newText: id },
                }));
                return items.length === 0 ? undefined : list(items);
              }

              // The values of a `<link>` — any of them, fudic's or not — are no template.
              //
              // Its `href` is a PATH the build resolves: an interpolation there cannot be
              // followed to a file, and decision 81 says as much for the layout. On a fudic link
              // the list is exact and closed and `createFudicService` answers it; on any other
              // one (`rel="stylesheet"`, or no `rel` yet) the HTML service's paths are the whole
              // answer. Putting the template's names beside either offers a way to write
              // something that will never resolve.
              //
              // Its `rel` is a keyword, and the three that make the link fudic's are what the
              // author came for: no other service has heard of them.
              const link = linkValueAt(region);
              if (link !== undefined) {
                return link.attribute.name === 'rel' ? relList(cached, document, link) : undefined;
              }

              // `.name="arr|"` of a prop of type `Icon`: a name begun is one of the icons. An empty
              // value has a projection to ask, and `ts-completion.ts` answers it.
              const drawn = iconItems(cached, offset, region, document, document.positionAt(offset), { index, names: (path) => deps.iconNames?.(path) });
              if (drawn?.begun === true) return list([...drawn.items]);

              // Begun by hand, so the value is the author's and no name can finish it: the same
              // rule the projection's side applies, and for the same reason — a list left open
              // over a written value turns every Tab into an accept.
              if (valueBegun(binding.text)) return undefined;

              // `control=|`, before the `@` is there. The value is a form NODE and not any
              // expression, so the whole scope is the wrong list here exactly as it is one
              // character later — where `ts-completion.ts` narrows it against the checker.
              //
              // The names come from the MODULE scope of the projection rather than from the
              // caret, and that is the one thing this position cannot have: nothing is projected
              // at a value the grammar could not read, so there is no offset to ask at. What it
              // costs is a form pulled out of a `@foreach`, which is in scope at the caret and
              // in no module; what it buys is that the position answers at all. The moment the
              // `@` lands the exact list takes over.
              const controlOn = controlValueAt(cached.source, offset, region);
              if (controlOn !== undefined) {
                return controlNodeList(
                  typeScriptService(context),
                  cached,
                  controlOn,
                  document,
                  binding,
                );
              }

              // `form:=|`: the contract's functions, which the root service lists (BUG-59).
              if (deps.apis !== undefined && contractFunctionsAt(cached, offset, deps.apis) !== undefined) return undefined;

              const items = scopeItems(cached, linkedFunctions(cached, deps.apis), document, binding, false, false);
              // Never empty, as `t` is in every scope. Incomplete: the next character decides
              // between these names and silence.
              return list(items, true);
            },
            undefined,
          );
        },
      };
    },
  };
}

/** The service. */
export function createFudicService(deps: FudicServiceContext): LanguageServicePlugin {
  const { index, stats, translations } = deps;
  // Mounted unless the server says otherwise; see `FudicServiceContext.typescript`.
  const alone = deps.typescript === false;

  return {
    name: 'fudic',
    capabilities: {
      // The trigger characters of §3.2 that this service is the one to answer: `"` and `/` inside
      // an href, `<` for a tag, and the space after `@section`. Plus Emmet's, which are what
      // keep the editor asking while an abbreviation grows.
      completionProvider: { triggerCharacters: [...COMPLETION_TRIGGER_CHARACTERS] },
      documentLinkProvider: { resolveProvider: false },
      // Only the tag: everything inside it is answered by TypeScript over the projection.
      definitionProvider: true,
      // The uses of a component tag, across the project and its libraries (SDD-63 §3.5).
      referencesProvider: true,
      // Same boundary, for the same reason: a component's contract is knowledge this package
      // has and TypeScript does not — the tag is projected as a type name nobody can hover.
      hoverProvider: true,
      semanticTokensProvider: { legend: SEMANTIC_TOKENS_LEGEND },
      diagnosticProvider: { interFileDependencies: true, workspaceDiagnostics: false },
      codeActionProvider: {},
      // Declared here at last: SDD-24 §3.2 announced formatting to the client from the first
      // commit and answered empty, so that nothing had to be reconfigured when SDD-26 landed.
      documentFormattingProvider: true,
      // `}` and `>` are the two characters of §4.7, and the only two.
      documentOnTypeFormattingProvider: { triggerCharacters: ['}', '>'] },
    },

    create(context) {
      /** Everything said about a `.fud` before its policy and its comments: what the build reports. */
      const found = (cached: CachedDocument): readonly Diagnostic[] => {
        // The names the root template chooses, against the nearest fudic.json. With no
        // fudic.json governing the file there is nothing to check them against.
        const choosable = deps.configs?.choosableStylesFor(cached.path) ?? null;
        // The typed pass over the program the editor already holds: the same function the
        // build calls, so the same spans (SDD-61 §4.2).
        const program = typeScriptService(context)?.getProgram();
        // What the project asks of the browser, as the build reads it (SDD-83 §3.4).
        const baseline = deps.configs?.baselineFor(cached.path);
        return [
          ...placedDiagnostics(cached.path, fudicDiagnostics(cached, index, baseline)),
          ...(program === undefined ? [] : placedDiagnostics(cached.path, portableTypeDiagnostics(program, cached))),
          ...(program === undefined || baseline === undefined ? [] : fudBaselineDiagnostics(program, cached, baseline)),
          // A string handed to a sink Trusted Types guards, when the project's pages require them (SDD-84 §4.6).
          ...(program !== undefined && deps.configs?.requiresTrustedTypesFor(cached.path) === true ? fudTrustedTypesDiagnostics(program, cached) : []),
          ...(choosable === null ? [] : adoptedStyleDiagnostics(cached, choosable)),
          // `FUD1640`/`FUD1642`, as the check says them.
          ...iconProblems(cached, index, deps.iconNames?.(cached.path)),
          ...guidePieceDiagnostics(cached, deps.configs?.guidePiecesFor(cached.path) ?? []),
        ];
      };

      /** What is shown about a `.fud`: under the project's policy and the file's own comments, as the build reports it. */
      const shown = (cached: CachedDocument) =>
        governFile(cached.path, cached.source, found(cached), deps.configs?.policyFor(cached.path) ?? null, {
          parsed: cached,
          complete: true,
        });

      /** The codes a `fud-disable` comment can name, when the cursor is writing one (SDD-83 §3.11). */
      const suppressionCodes = (document: TextDocument, position: { line: number; character: number }): CompletionList | undefined => {
        const cached = fudicDocumentOf(context, document);
        if (cached === undefined) return undefined;
        return codeCompletionList(document, document.offsetAt(position), (slot) => nearbyCodes(slot, cached.source, found(cached)));
      };

      /** Where the comment bulbs of a `.fud` write: the comment of each region, the fudic.json the file obeys. */
      const silenceTarget = (cached: CachedDocument, document: TextDocument): SilenceTarget => {
        const config = deps.configs?.configFileFor(cached.path);
        return {
          uri: document.uri,
          path: cached.path,
          text: cached.source,
          lineDelimiters: (offset) => fudDelimiters(cached, offset),
          fileDelimiters: RAZOR_COMMENT,
          ...(config === undefined ? {} : { config }),
        };
      };

      /** The bulbs of a `FUD1524`: its feature allowed, on webstatus.dev and, in a `<style>`, under `@supports`. */
      const baselineActions = (cached: CachedDocument, document: TextDocument, here: readonly ShownDiagnostic[]): CodeAction[] => {
        const config = deps.configs?.configFileFor(cached.path);
        return here
          .filter((d) => d.code === BASELINE_CODE)
          .flatMap((d) => [...styleSupportsActions(cached, document, d), ...baselineFeatureActions(d, config)]);
      };

      return {
        provideCompletionItems(document, position, completionContext, token) {
          return stats.run(
            'completion',
            token,
            () =>
              suppressionCodes(document, position) ??
              completions(
                context,
                document,
                position,
                index,
                alone,
                deps.configs,
                completionContext.triggerCharacter,
                deps.apis,
              ),
            undefined,
          );
        },

        provideDefinition(document, position, token) {
          return stats.run(
            'definition',
            token,
            () => {
              const cached = fudicDocumentOf(context, document);
              if (cached === undefined) return undefined;
              // The top of the file: a component's identity is the whole file, and the index
              // holds its role and its tag, not the span of its root element. Opening it where
              // it starts is the honest answer, and it costs no second parse.
              const top: Range = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
              const offset = document.offsetAt(position);

              // A piece of the guide named in `shadowrootadoptedstylesheets`: the file that wins
              // for this component, an extracted one when the chain has it (SDD-89 §4.4).
              const adopted = adoptedStyleAt(cached, offset);
              const piece =
                adopted === undefined
                  ? undefined
                  : deps.configs?.guidePiecesFor(cached.path).find((p) => p.name === adopted.name);
              if (adopted !== undefined && piece !== undefined) {
                return [
                  {
                    targetUri: URI.file(piece.path).toString(),
                    targetRange: top,
                    targetSelectionRange: top,
                    originSelectionRange: rangeOf(document, adopted.span),
                  },
                ];
              }

              const found = tagDefinitionAt(cached, index, offset);
              if (found === undefined) return undefined;

              return [
                {
                  targetUri: URI.file(found.target).toString(),
                  targetRange: top,
                  targetSelectionRange: top,
                  originSelectionRange: rangeOf(document, found.span),
                },
              ];
            },
            undefined,
          );
        },

        provideReferences(document, position, _referenceContext, token) {
          return stats.run(
            'references',
            token,
            () => {
              const cached = fudicDocumentOf(context, document);
              if (cached === undefined) return undefined;
              return tagReferencesAt(cached, index, document.offsetAt(position))?.map((use) => ({
                uri: URI.file(use.path).toString(),
                range: fileRangeOf(use.path, use.text, use.span),
              }));
            },
            undefined,
          );
        },

        provideDocumentFormattingEdits(document, range, options, _embedded, token) {
          return stats.run(
            'formatting',
            token,
            async () => {
              if (fudicDocumentOf(context, document) === undefined) return undefined;

              const source = document.getText();
              const selection: Span = {
                start: document.offsetAt(range.start),
                end: document.offsetAt(range.end),
              };
              // A selection that covers the file IS the file: `formatRange` would splice a
              // node back in and skip the single terminating newline the whole-file path adds.
              const whole = selection.start === 0 && selection.end === source.length;
              const text = await formattedText(
                source,
                { tabSize: options.tabSize, insertSpaces: options.insertSpaces },
                whole ? undefined : selection,
              );
              // An EMPTY list, not `undefined`, when there is nothing to do. Volar walks the
              // services in order and moves to the next one on a nullish answer — so a `.fud`
              // that is already formatted, or that does not parse, would be handed to the HTML
              // service, which has its own idea of layout and no idea of `@if`. Answering
              // "nothing to change" is what stops the walk.
              if (text === undefined) return [];

              // One edit over the whole document. The formatter returns a document, not a
              // diff, and inventing a minimal diff here would be a second layout algorithm.
              return [{ range: rangeOf(document, { start: 0, end: source.length }), newText: text }];
            },
            undefined,
          );
        },

        provideOnTypeFormattingEdits(document, position, _key, _options, _embedded, token) {
          return stats.run(
            'onTypeFormatting',
            token,
            () => {
              if (fudicDocumentOf(context, document) === undefined) return undefined;

              const edit = reindentLine(document.getText(), document.offsetAt(position));
              // Empty rather than nullish, for the same reason as above.
              if (edit === undefined) return [];
              return [{ range: rangeOf(document, edit.span), newText: edit.text }];
            },
            undefined,
          );
        },

        provideDocumentLinks(document, token) {
          return stats.run(
            'documentLinks',
            token,
            () => {
              const cached = fudicDocumentOf(context, document);
              if (cached === undefined) return undefined;

              return documentLinks(cached, index).map(
                (link): DocumentLink => ({
                  range: rangeOf(document, link.span),
                  target: URI.file(link.target).toString(),
                }),
              );
            },
            undefined,
          );
        },

        provideDiagnostics(document, token) {
          return stats.run(
            'diagnostics',
            token,
            () => {
              const cached = fudicDocumentOf(context, document);
              if (cached === undefined) return undefined;

              return shown(cached).map((diagnostic) => toLspDiagnostic(document, diagnostic, index.read.bind(index)));
            },
            undefined,
          );
        },

        provideDocumentSemanticTokens(document, _range, legend, token) {
          return stats.run(
            'semanticTokens',
            token,
            () => {
              const cached = fudicDocumentOf(context, document);
              if (cached === undefined) return undefined;

              return semanticTokens(cached).map((item): SemanticToken => {
                const start = document.positionAt(item.span.start);
                return [
                  start.line,
                  start.character,
                  item.span.end - item.span.start,
                  legend.tokenTypes.indexOf(item.type),
                  0,
                ];
              });
            },
            undefined,
          );
        },

        provideHover(document, position, token) {
          return stats.run(
            'hover',
            token,
            () => {
              const cached = fudicDocumentOf(context, document);
              if (cached === undefined) return undefined;

              const offset = document.offsetAt(position);

              // A code written in a `fud-disable` comment: its title, and how this project reports it.
              const code = codeHover(document, offset, deps.configs?.policyFor(cached.path) ?? null);
              if (code !== undefined) return code;

              // The `control` attribute NAME, which no other voice can explain: it is not
              // HTML's, so the HTML service has never heard of it, and it is not a prop, so the
              // projection has no member to hover. What it says is the one thing the author
              // cannot read off the tag — WHICH of the three kinds this element takes.
              const region = regionAt(cached.source, cached.html, offset);
              const control = controlNameAt(cached.source, offset, region);
              if (control !== undefined) {
                const wants = controlWants(control.element, control.element.name.includes('-'));
                // `error`, `summary` and `fields` say the same whatever the tag (BUG-42 §4.1).
                const text = control.attr === CONTROL_NAME ? (wants === undefined ? undefined : controlHover(wants)) : markerHover(control.attr);
                if (text !== undefined) {
                  return {
                    contents: { kind: 'markdown' as const, value: text },
                    range: rangeOf(document, control.span),
                  };
                }
              }

              // `` in a handler's arguments and the name of a named handler (SDD-80 §4.8):
              // words of the compiler's, which only the delegation's plan can explain.
              const handler = handlerHover(cached, offset, region);
              if (handler !== undefined) {
                return { contents: { kind: 'markdown' as const, value: handler.value }, range: rangeOf(document, handler.span) };
              }

              // The attributes of a component's root `<template>` (BUG-42 §4.11).
              const template = templateAttributeAt(cached, offset, region);
              if (template !== undefined) {
                return {
                  contents: { kind: 'markdown' as const, value: template.hover },
                  range: rangeOf(document, template.span),
                };
              }

              // A message's text in every locale (SDD-58 §4.11). Its spans are text, attribute
              // values and literals, never a tag name, so it cannot hide the card below.
              const message = translations?.at(cached.path, cached.source, offset);
              if (message !== undefined) {
                return {
                  contents: { kind: 'markdown' as const, value: translationsMarkdown(message) },
                  range: rangeOf(document, message.message.span),
                };
              }

              const card = tagCardAt(cached, index, offset);
              if (card === undefined) return undefined;

              // The second half, and the only one that may not arrive: it comes from the
              // projection of the file the card is ABOUT, which is a different file from the
              // one being hovered. The card is complete without it (SDD-36 §4.4).
              return {
                contents: {
                  kind: 'markdown',
                  value: cardMarkdown(
                    card,
                    typedContract(card.contract, typeScriptService(context), card.file, (at) => {
                      // The detail of an event is an expression of the component's file, so it
                      // is that file's projection the offset crosses into.
                      const component = fudicDocumentAt(context, card.file);
                      return component === undefined ? undefined : projectedOffset(component, at);
                    }),
                  ),
                },
                range: rangeOf(document, card.span),
              };
            },
            undefined,
          );
        },

        provideCodeActions(document, range, _codeActionContext, token) {
          return stats.run(
            'codeActions',
            token,
            () => {
              const cached = fudicDocumentOf(context, document);
              if (cached === undefined) return undefined;

              // The server's OWN diagnostics, not the ones the client sent in the context: a
              // client sends what it last rendered, and a repair computed against a stale span
              // edits the wrong stretch. Recomputing is free — the parse and the Oxc batch are
              // the cache's.
              const typescript = typeScriptService(context);
              const pieces = deps.configs?.guidePiecesFor(cached.path) ?? [];
              const repairs = codeActions({
                cached,
                index,
                document,
                range,
                diagnostics: [
                  ...placedDiagnostics(cached.path, fudicDiagnostics(cached, index, deps.configs?.baselineFor(cached.path))),
                  ...guidePieceDiagnostics(cached, pieces),
                ],
                rangeOf,
                overlaps,
                // The same reader the card uses, for the same reason: what a prop TAKES is not
                // in the index, and a repair that writes `.id=""` into a `number` is a repair
                // that leaves an error behind (decision 19).
                propsOf: (file) => propDetails(typeScriptService(context), file),
                // The two readings the `control` bulb needs, both over the client projection —
                // the module scope for the nodes a file declares, and the type of one written
                // expression for its fields. `projectedOffset` is what carries a `.fud` offset
                // across; an offset the projection never copied simply has no fields, which is
                // the same silence every other degradation here produces.
                formNodes: {
                  inScope: () => nodesInScope(typeScriptService(context), cached.path, 0),
                  fieldsAt: (at) =>
                    nodeMembersAt(
                      typeScriptService(context),
                      cached.path,
                      projectedOffset(cached, at),
                    ),
                },
                ...(deps.apis === undefined ? {} : { apis: deps.apis }),
                // What a loop's element can be keyed by is the checker's to say.
                ...(typescript === undefined ? {} : { typescript }),
                // The guide's pieces, which its two repairs add and remove.
                pieces,
              });
              // The comments and Baseline (SDD-83 §3.11), over what is SHOWN here: a comment that
              // silences nothing, a warning the project raised, a code the comment refuses.
              const here = ownDiagnostics(cached.path, shown(cached)).filter((d) => overlaps(rangeOf(document, d.span), range));
              // Every code shown here explains itself, also the ones the repairs above were not
              // handed: the typed pass's, Baseline's, Trusted Types'.
              const explained = new Set(repairs.map((action) => action.title));
              const explains = [...new Set(here.map((d) => d.code))].map(explainAction).filter((action) => !explained.has(action.title));
              // Make a piece of the guide the page's or the component's own (SDD-89 §3.9).
              const at = document.offsetAt(range.start);
              const copies =
                deps.fs === undefined
                  ? []
                  : [
                      ...copyToPageActions(cached, document, at, pieces, deps.fs),
                      ...copyToComponentActions(cached, document, at, pieces, deps.fs),
                    ];
              return [
                ...copies,
                ...trustedTypesActions(cached.source, document, here, rangeOf),
                ...signalActions(cached.source, document, here, rangeOf),
                ...repairs,
                ...explains,
                ...baselineActions(cached, document, here),
                ...suppressionActions(silenceTarget(cached, document), here),
              ];
            },
            undefined,
          );
        },
      };
    },
  };
}

/**
 * The completions the server owns, in the order they can apply (SDD-24 §4.2, SDD-28 §5.5).
 *
 * The contexts here are EXACT — inside an `href`, after `@section `, after `class:` — and each
 * answers alone: in those positions a word cannot mean anything else, so shadowing Emmet is
 * the right thing to do. The tag after a `<` is deliberately NOT one of them; see
 * `createFudicTagService`.
 *
 * The last one is not exact. A bare word in markup may be a component tag, a snippet, or an
 * Emmet abbreviation, and there is no way to tell which from the text. So it MERGES: our items
 * are added to Emmet's rather than replacing them. Returning early there would silently kill
 * every abbreviation the user has ever typed — `div`, `ul>li*3` — which is the regression
 * SDD-28 §5.3 exists to prevent.
 */
function completions(
  context: LanguageServiceContext,
  document: TextDocument,
  position: { line: number; character: number },
  index: WorkspaceIndex,
  alone: boolean,
  configs?: ProjectConfigs,
  trigger?: string,
  apis?: ApiFiles,
): CompletionList | undefined {
  const cached = fudicDocumentOf(context, document);
  if (cached === undefined) return undefined;

  const offset = document.offsetAt(position);
  // A `task(` or a `form:=`: the functions of the contract, typed `(` included (BUG-59).
  const functions = apis === undefined ? undefined : contractFunctionsAt(cached, offset, apis);
  if (functions !== undefined) {
    const range = rangeOf(document, functions.span);
    return list(
      [...functions.names].map((name) => ({
        label: `${functions.prefix}${name}`,
        kind: CompletionItemKind.Function,
        detail: 'server function',
        textEdit: { range, newText: `${functions.prefix}${name}` },
      })),
    );
  }

  const hole = cached.document.type === 'layout-document' ? holeArgumentContextAt(cached.source, offset) : undefined;
  const renderArg = hole === undefined ? renderArgContextAt(cached.source, offset) : undefined;
  // `(` and `,` are triggers for the arguments of a hole or a `@render` and for nothing else
  // (SDD-48): typed anywhere else, the server stays out of the way rather than open a list
  // nobody asked for.
  if (hole === undefined && renderArg === undefined && HOLE_TRIGGER_CHARACTERS.includes(trigger ?? '')) {
    return undefined;
  }

  // Exact: an argument of a `@render` is a value of the scope, behind its `@` — only what this
  // view can see — or the name of a parameter the call has not given yet (SDD-48).
  if (renderArg !== undefined) {
    const range = rangeOf(document, renderArg.span);
    const items: CompletionItem[] = [...templateScope(cached, offset, linkedFunctions(cached, apis)).keys()].map((name) => ({
      label: `@${name}`,
      kind: CompletionItemKind.Variable,
      detail: 'value of this view',
      textEdit: { range, newText: `@${name}` },
    }));
    const signature = renderArg.afterLabel ? undefined : signatureOf(cached, index, renderArg);
    if (signature !== undefined) {
      for (const param of parameterNames(signature).filter((p) => !renderArg.labels.includes(p))) {
        items.push({
          label: `${param}:`,
          kind: CompletionItemKind.Property,
          detail: `parameter of ${renderArg.name}${signature}`,
          textEdit: { range, newText: `${param}: ` },
          command: { title: 'Suggest', command: 'editor.action.triggerSuggest' },
        });
      }
    }
    return list(items);
  }
  // Asked once and handed to every context below: one traversal per completion request, and
  // one answer, so two contexts can never disagree about where the cursor is (BUG-22).
  const region = regionAt(cached.source, cached.html, offset);

  const href = hrefContextAt(cached.source, cached.document, offset);
  if (href?.rel === 'server') {
    // The contracts of the app (SDD-60 §4.7): a `.fudapi`, never a `.fud`.
    return list(
      (apis === undefined ? [] : apiHrefCompletions(cached, apis)).map((item) => ({
        label: item.href,
        kind: CompletionItemKind.File,
        detail: 'server contract',
        textEdit: { range: rangeOf(document, href.value), newText: item.href },
      })),
    );
  }
  if (href !== undefined) {
    return list(
      hrefCompletions(cached, index, href).map((item) => ({
        label: item.href,
        kind: CompletionItemKind.File,
        detail: item.tag === '' ? item.role : `${item.role} · <${item.tag}>`,
        textEdit: { range: rangeOf(document, href.value), newText: item.href },
      })),
    );
  }

  const section = sectionContextAt(cached.source, offset);
  if (section !== undefined) {
    return list(
      sectionCompletions(cached, index).map((name) => ({
        label: name,
        kind: CompletionItemKind.EnumMember,
        detail: 'section of the layout',
        textEdit: { range: rangeOf(document, section.span), newText: name },
      })),
    );
  }

  // Exact: after `@render ` a word names a snippet or a namespace of them, nothing else. The
  // snippet writes its parentheses and leaves the caret inside; the namespace writes its dot
  // and asks again.
  const render = renderContextAt(cached.source, offset);
  if (render !== undefined) {
    const range = rangeOf(document, render.span);
    return list(
      renderOffers(cached, index, render).map((offer): CompletionItem =>
        offer.kind === 'namespace'
          ? {
              label: offer.name,
              kind: CompletionItemKind.Module,
              detail: 'snippets imported with `as`',
              textEdit: { range, newText: `${offer.name}.` },
              command: { title: 'Suggest', command: 'editor.action.triggerSuggest' },
            }
          : {
              label: offer.name,
              kind: CompletionItemKind.Function,
              detail: `${offer.name}${offer.signature}`,
              insertTextFormat: InsertTextFormat.Snippet,
              textEdit: { range, newText: `${offer.name}($0)` },
            },
      ),
    );
  }

  // Exact: inside the parentheses of a hole a word is one of its arguments (SDD-48). Each slot
  // of the component around it comes as a whole `slot: "…"`, so the slot is picked, not typed.
  if (hole !== undefined) {
    const slots = slotsAround(cached, index, offset);
    const range = rangeOf(document, hole.span);
    if (hole.kind === 'slot') {
      return list(
        slots.map((name) => ({
          label: name,
          kind: CompletionItemKind.EnumMember,
          detail: 'slot of the component around this hole',
          textEdit: { range, newText: name },
        })),
      );
    }
    if (hole.kind === 'value') {
      const values = hole.key === 'slot' ? slots.map((name) => `"${name}"`) : ['true', 'false'];
      return list(
        values.map((value) => ({
          label: value,
          kind: CompletionItemKind.EnumMember,
          detail: hole.key === 'slot' ? 'slot of the component around this hole' : 'whether every route must declare it',
          // The space after the colon is the house style; written only when it is missing.
          textEdit: { range, newText: cached.source.charAt(offset - 1) === ':' ? ` ${value}` : value },
        })),
      );
    }
    const items: CompletionItem[] = [];
    if (hole.keys.includes('required')) {
      items.push({
        label: 'required: true',
        kind: CompletionItemKind.Property,
        detail: 'every route of this layout must declare the section',
        textEdit: { range, newText: 'required: true' },
      });
    }
    if (hole.keys.includes('slot')) {
      for (const name of slots) {
        items.push({
          label: `slot: "${name}"`,
          kind: CompletionItemKind.Property,
          detail: 'the roots the route writes here go into this slot',
          textEdit: { range, newText: `slot: "${name}"` },
        });
      }
    }
    return list(items);
  }

  // Exact too: after those two colons a word can be neither an Emmet abbreviation nor a tag.
  // With the condition the `@` branch already uses — a file with no `<style>` has nothing to
  // say, and an empty list would silence Emmet without putting anything in its place (§4.3).
  const classes = classContextAt(cached.source, offset, region);
  if (classes !== undefined) {
    const items = styleClassNames(cached).map(
      (name): CompletionItem => ({
        label: name,
        // The same kind the gap list gives them: one thing, one icon, wherever it is asked for.
        kind: CompletionItemKind.EnumMember,
        detail: 'class of this file',
        // `=@` and ask again, the same as the gap list: one thing, one behaviour, wherever it is
        // asked for. Only the name is replaced here — the `class:` is already in the source.
        textEdit: { range: rangeOf(document, classes.span), newText: `${name}=@` },
        command: { title: 'Suggest', command: 'editor.action.triggerSuggest' },
      }),
    );
    if (items.length > 0) return list(items);
  }

  // Exact for the same reason `class:` is: after that colon a word is the name of a loop
  // binding and can be nothing else. What it offers is the header of the loop the attribute
  // sits in — which is what turns `FUD0662` from an error into a typo that never happened.
  //
  // No `=@` and no second list, unlike `class:red`: a marker takes no value (decision 117),
  // so the name is the whole of what the author has left to write.
  const delegate = delegateContextAt(cached.source, offset, region);
  if (delegate !== undefined) {
    const items = delegateNames(cached, offset).map(
      (name): CompletionItem => ({
        label: name,
        kind: CompletionItemKind.Variable,
        detail: 'binding of the loop',
        textEdit: { range: rangeOf(document, delegate.span), newText: name },
      }),
    );
    if (items.length > 0) return list(items);
  }

  // Inside the value of a marker: the events it may serve, and nothing else — not HTML's event
  // attributes with their `@`, which is what answered here before anyone did. Exact even when
  // empty: a marker no ancestor reads has no event to offer, and anything offered would be a
  // `FUD1381` the author is invited to write.
  const delegateValue = delegateValueContextAt(cached.source, offset, region);
  if (delegateValue !== undefined) {
    return list(
      delegateEvents(cached, delegateValue).map(
        (event): CompletionItem => ({
          label: event,
          kind: CompletionItemKind.Event,
          detail: `handled above, reads ${delegateValue.name}`,
          textEdit: { range: rangeOf(document, delegateValue.span), newText: event },
        }),
      ),
    );
  }

  // Inside the value of a plain `class`: the same names, at the other place the grammar spells a
  // class. Exact like the two above — inside those quotes a word is a class name and can be
  // nothing else — and with their same condition: a file with no `<style>` has nothing to say,
  // and an empty list would silence Emmet without putting anything in its place (§4.3).
  //
  // The value is a LIST, so only the word under the cursor is replaced and `class="red ye|"`
  // keeps its `red`. And no `=@` and no second list here, unlike `class:red`: this attribute
  // takes literal names, not an expression.
  const classValue = classValueContextAt(cached.source, offset, region);
  if (classValue !== undefined) {
    const items = styleClassNames(cached).map(
      (name): CompletionItem => ({
        label: name,
        kind: CompletionItemKind.EnumMember,
        detail: 'class of this file',
        textEdit: { range: rangeOf(document, classValue.span), newText: name },
      }),
    );
    if (items.length > 0) return list(items);
  }

  // The closed positions of the grammar: the ones this server answers by saying NOTHING.
  //
  // A property after `.`, an event after `@`, a member after a `.` in an expression, and the
  // value of a binding opened with `@`. Every one of those lists belongs to TypeScript over the
  // projection — the component's contract, the DOM's event map, the members of `data`, the
  // names in the template's scope. What the server has to do there is get out of the way: no
  // Emmet, no tags, no snippets. Returning `undefined` is exactly that.
  //
  // Not returning it is what made `@data.` offer nothing: the position fell all the way to
  // `return emmet` at the bottom of this function, and a non-empty reply from the root CLAIMS
  // the position in Volar, so the projection was never asked.
  //
  // The `@()` snippet that belongs at a binding value is contributed from
  // `createFudicTagService`, which is additional — it adds a voice there instead of taking the
  // position away from TypeScript.
  //
  // With ONE exception, and it is the lesson of the editor disagreeing with the suite. At a
  // binding value the list is the template's SCOPE, and this server computes that scope from
  // the parse — no TypeScript program is involved. So when the walk reaches the root here it
  // means TypeScript did not answer, and "get out of the way" is the wrong move: there is
  // nobody left to get out of the way FOR. The names are offered from here instead, and they
  // are the same names, because both callers ask `templateScope`.
  const value = alone ? expressionValueContextAt(cached.source, offset, region) : undefined;
  if (value !== undefined) {
    const callableOnly = handlerContextAt(cached.source, offset, region) !== undefined;
    // Incomplete: the next character decides between these names and silence, and a complete
    // list is one VS Code never asks about again. See `list`.
    return list(scopeItems(cached, linkedFunctions(cached, apis), document, value, callableOnly), true);
  }
  if (ownedByProjection(cached.source, offset, region)) return undefined;

  // The tag after a `<` is NOT here: it merges instead of claiming, and in Volar that is a
  // property of a plugin rather than of a branch. It lives in `createFudicTagService`.

  // A `@` is unambiguous too, but it can come up empty — in an empty file nothing starts with
  // one — and an empty list would suppress what Emmet has to say. So it only wins when it has
  // something.
  const directive = directiveContextAt(cached.source, offset, region);
  if (directive !== undefined) {
    // The constructs a `@` may open, the names the template can see, and the way out to any
    // expression at all.
    //
    // Both halves are gated, and by the same fact: in MARKUP with TypeScript mounted, the
    // reply that carries them is TypeScript's — `ts-completion.ts` puts the scope, the `@()`
    // and the snippets in the one list Volar allows there. The root is reached ANYWAY, which
    // is what nobody had measured: at `@d|` the editor rendered `@if`, `@foreach` and the rest
    // twice over, once with the `@` inside the replaced range and once without. A voice that
    // repeats another is not a second answer.
    //
    // Outside markup it is the root's alone: inside a `<style>` a `@` opens `@media`, inside
    // `@code` nothing (SDD-60 retired its regions), and `ts-completion.ts` declines both — so
    // offering `data` or `@()` there would be wrong, and the block snippets are the only answer.
    const scope = scopeAt(cached, directive.span.start);
    const inMarkup = scope === 'markup';
    const items = [
      ...(alone || !inMarkup
        ? snippetItems(cached, document, directive, (label) => label.startsWith('@'))
        : []),
      ...(alone && inMarkup ? scopeItems(cached, linkedFunctions(cached, apis), document, directive, false) : []),
    ];
    if (items.length > 0) return list(items);
  }

  const emmet = emmetCompletions(cached, document, position);
  const word = wordContextAt(cached.source, offset, region);

  // A plain Ctrl+Space in markup TEXT, with no `@` typed: the same list a `@` opens.
  //
  // The constructs (`@if`, `@foreach`), the names the template can see, and the way out to any
  // expression — all of them written WITH the `@`, since the author has not typed one. A
  // developer who does not yet know that a `@` is how fudic reaches its data cannot ask for the
  // list by typing the one character they are missing; this is the position where that gets
  // taught, and it costs the list nothing to be there.
  //
  // Not from TypeScript, and not a duplicate of the directive branch of `ts-completion.ts`
  // either: that one needs a `@` to fire, and plain text maps into no projection at all, so
  // nobody else is asked here.
  //
  // Never after a `<`, and that is BUG-15 §4.6 again: the tag list is the ADDITIONAL plugin's
  // so that the HTML service still gets to add the native elements, and an item from this one
  // sets Volar's `mainCompletionUri` and takes them off the screen. A `<` with nothing behind
  // it is markup like any other position, so only the context tells them apart.
  // And never where a `@` is already typed. That position is the directive branch's, and with
  // TypeScript mounted it defers — so answering from here is not a second answer, it is the
  // first one said twice: `@t` rendered `@title`, `@handlerClick`, `@data` and `@()` once from
  // TypeScript's reply and once again from this list.
  const text =
    region.kind === 'markup' &&
    directive === undefined &&
    scopeAt(cached, offset) === 'markup' &&
    tagContextAt(cached.source, offset) === undefined
      ? (word ?? { span: span(offset, offset), text: '' })
      : undefined;
  // Inside `@code` a plain Ctrl+Space with nothing typed is a question too: «what goes here?».
  // In a component or a layout the answer is `props`, and a developer who does not yet know its
  // name cannot ask for it by typing its first letter.
  //
  // Only where a STATEMENT starts, though — first thing on its line. Every `@code` snippet is a
  // whole declaration, and offering one after `ctx.` or inside a `return { }` put it on top of
  // the members and the props that position is actually about.
  const inCode = directive === undefined && scopeAt(cached, offset) === 'code-block';
  const empty = { span: span(offset, offset), text: '' };
  const named = inCode
    ? statementStart(cached.source, (word ?? empty).span.start)
      ? (word ?? empty)
      : undefined
    : word;
  if (named === undefined && text === undefined) return emmet;

  const ours = [
    // The snippet scope, not the region: in a file that has nothing in it yet the region is
    // markup like any other, and there the only sensible list is the four skeletons.
    //
    // And never where a `@` is open. `@fore` is a construct being written, not a tag: with
    // TypeScript mounted the branch above declines it — the list is TypeScript's, and saying
    // it twice is what `alone` exists to prevent — and without this guard the position fell
    // through to here and was answered with the components of the workspace.
    ...(word !== undefined && directive === undefined && scopeAt(cached, offset) === 'markup'
      ? tagItems(cached, index, document, word, (name, body) => `<${name}${body}`)
      : []),
    ...(named === undefined
      ? []
      : snippetItems(
          cached,
          document,
          named,
          (label) => !label.startsWith('@'),
          // Where the document skeletons come from, and the one place the project's prefix
          // reaches the editor at all.
          configs?.componentTagFor(cached.path),
        )),
    ...(text === undefined
      ? []
      : [
          // The bodies are stored with their `@`, and here that is exactly right: there is none
          // in the source to keep, so the snippet brings its own.
          ...snippetItems(cached, document, text, (label) => label.startsWith('@')),
          // Unconditionally, and not behind `alone` like the branches above: literal text is
          // projected NOWHERE — only an interpolation and a dangling `@` are — so TypeScript is
          // never asked at this offset and there is nobody to defer to.
          ...scopeItems(cached, linkedFunctions(cached, apis), document, text, false, false),
        ]),
  ];
  if (ours.length === 0) return emmet;

  // Ours first, and Emmet's kept whole: an abbreviation grows with characters no local filter
  // would keep, which is why `isIncomplete` has to survive the merge.
  return { isIncomplete: emmet?.isIncomplete ?? false, items: [...ours, ...(emmet?.items ?? [])] };
}

/**
 * Everything after the tag NAME when a tag is expanded: a tabstop per required prop, then
 * the one inside the element (BUG-23 §6, criterion 21.b).
 *
 *     <app-button .label="$1">$0</app-button>
 *
 * The optional props are deliberately not here. A component with a dozen of them would expand
 * into a dozen tabstops the author has to <kbd>Tab</kbd> past, which is worse than none — and
 * the `.` reaches every one of them, with its type, the moment they are wanted. Where the
 * required ones cannot be known — the component is not in the index, or its `props<T>()` names
 * a type instead of a literal — the list is empty and the expansion is the one from before:
 * degrading is offering LESS, never offering something invented.
 */
function tagBody(item: TagCompletion): string {
  // No quotes on any of them, whatever the prop's type. What follows a `.prop=` is whatever is
  // assignable to it — a bare scalar (decision 105), an `@` expression (103), a quoted string —
  // and choosing one of the three for the author is choosing wrong two times out of three:
  // `"$1"` around a `number` hands them a type error the moment they tab through it.
  const props = item.requiredProps.map((name, i) => ` .${name}=$${i + 1}`).join('');
  return `${props}>$0</${item.tag}>`;
}

/**
 * Open the list on the value the author has just been left standing on.
 *
 * Only on the FIRST prop of an expanded tag, and that limit is not an omission — it is what
 * VS Code allows. An open list focuses an item, and a focused item makes <kbd>Tab</kbd> an
 * accept rather than a jump to the next tabstop; the editor offers exactly one lever over
 * that, `editor.suggest.selectionMode`, and it is per LANGUAGE, so turning it off to protect
 * the Tab also unfocuses Emmet and every HTML list in the file. Neither half is worth the
 * other, so the list opens where the author is going to type anyway and nowhere else. On the
 * props after it, Ctrl+Space — or a `@`, which is a trigger character and opens it too.
 */
const SUGGEST = { title: 'Suggest', command: 'editor.action.triggerSuggest' };

/**
 * The component tags of this file as completion items.
 *
 * Two groups: the ones already linked, and the ones that exist in the workspace and are not.
 * Accepting one of the second kind carries its `<link>` in `additionalTextEdits`, so the tag
 * and the declaration that makes it legal land in the same keystroke (SDD-28 §5.3).
 */
function tagItems(
  cached: CachedDocument,
  index: WorkspaceIndex,
  document: TextDocument,
  context: PartialName,
  write: (tag: string, body: string) => string,
): readonly CompletionItem[] {
  return componentTags(cached, index).map((item): CompletionItem => {
    const insertion = item.linked ? undefined : linkInsertionFor(cached, item.href);
    return {
      label: item.tag,
      kind: CompletionItemKind.Class,
      detail: item.href,
      // Sorted ahead of the native tags the HTML service contributes, and labelled, so the
      // groups are told apart in the list (§6.4). The unlinked ones come after the linked
      // ones: they cost an edit the others do not.
      sortText: `${item.linked ? '0' : '1'}_${item.tag}`,
      labelDetails: { description: item.linked ? 'fudic component' : 'fudic component · adds <link>' },
      insertTextFormat: InsertTextFormat.Snippet,
      textEdit: { range: rangeOf(document, context.span), newText: write(item.tag, tagBody(item)) },
      // With props to fill, the cursor lands on the first `.prop=` and the list opens by
      // itself — see `SUGGEST` for why only that one.
      ...(item.requiredProps.length === 0 ? {} : { command: SUGGEST }),
      ...(insertion === undefined
        ? {}
        : {
            additionalTextEdits: [
              { range: rangeOf(document, insertion.span), newText: insertion.newText },
            ],
          }),
    };
  });
}

/**
 * `class:red`, `class:yellow` — the conditional classes of this file, at a gap in a native tag.
 *
 * The same items the projection puts in a component's `$gap`, written here because a native tag
 * has no `$gap` to put anything in: HTML answers that position and this plugin adds to its
 * answer. One thing, one icon, one insertion — `class:red=@` and ask again — wherever it is
 * asked for.
 *
 * Empty when the file declares no class, and empty is the right answer then: `class:` with no
 * name behind it completes nothing, and an item that inserts a half-written binding is worse
 * than no item.
 */
/**
 * What hovering a `control` says, which is what the element takes and why.
 *
 * One card per kind, and the whole point is that they DIFFER: the same six characters mean
 * three things depending on the tag under them (decision 109), and that is precisely the fact
 * an author cannot read off the source. A component gets the fourth, which is honest about
 * where the answer lives — in the child's own contract (decision 112).
 */
function controlHover(wants: ReturnType<typeof controlWants> & {}): string {
  const head = '**`control`** · fudic';

  switch (wants) {
    case 'form':
      return `${head}\n\nBinds this \`<form>\` to the form: \`control=@userForm\`.\n\nIt validates on submit and moves the focus to the first field with an error.`;
    case 'control':
      return `${head}\n\nBinds this field to a control of the form: \`control=@userForm.alias\`.\n\nThe element chooses the binding: \`type\`, \`multiple\` and the tag decide which of the six.`;
    case 'group':
      return `${head}\n\nGroups part of the form in this element: \`control=@userForm.address\`.\n\nIt takes a group or the whole form, never a single control.`;
    default:
      return `${head}\n\nPasses the node to the component through its \`${CONTROL_PROP}\` prop: \`control=@userForm.alias\`.\n\nWhat fits is what the \`${CONTROL_PROP}\` the component declares says.`;
  }
}

/**
 * The attributes of a component's root `<template>` at a gap (BUG-42 §4.11): the standard's and
 * `formassociated`, the ones it does not carry yet. Nothing on any other element.
 */
function templateAttributeItems(
  cached: CachedDocument,
  element: ElementNode,
  document: TextDocument,
  gap: PartialName,
): readonly CompletionItem[] {
  const range = rangeOf(document, gap.span);
  return templateAttributeOffers(cached, element).map((attr) => ({
    label: attr.name,
    kind: CompletionItemKind.Property,
    detail: attr.name === 'formassociated' ? 'control component' : 'shadow root',
    documentation: { kind: 'markdown' as const, value: attr.hover },
    sortText: `0_${attr.name}`,
    labelDetails: { description: 'fudic' },
    insertTextFormat: InsertTextFormat.Snippet,
    textEdit: { range, newText: attr.insertText },
    ...(attr.suggest ? { command: { title: 'Suggest', command: 'editor.action.triggerSuggest' } } : {}),
  }));
}

/**
 * The card of the two markers and of `fields` (BUG-42 §4.1). Unlike `control` they say the same
 * whatever the tag: the element is the author's, and what it is FOR is the attribute's.
 */
function markerHover(attr: typeof ERROR_NAME | typeof SUMMARY_NAME | typeof FIELDS_NAME): string {
  switch (attr) {
    case ERROR_NAME:
      return "**`error`** · fudic\n\nMarks the element that shows a control's error: `error=@userForm.alias`.\n\nThe compiler gives it an `id` and points to it with `aria-describedby`; the message shows once the field is touched.";
    case SUMMARY_NAME:
      return '**`summary`** · fudic\n\nMarks the summary of a form or a group: `summary=@userForm`.\n\nIt lists their errors in an `aria-live` region, empty when there is nothing to say.';
    default:
      return "**`fields`** · fudic\n\nAfter a submit, the summary also lists each field's error, linked to the field.\n\nA failed submit moves the focus to it.";
  }
}

/**
 * `control` at a gap in a NATIVE tag: `<input |>`, `<form |>`, `<div co|>`.
 *
 * The attribute the author was expected to invent. It is not HTML's, so the HTML service has
 * never heard of it; it is not a prop, so no `$gap` carries it; and unlike `class:` it does not
 * even announce itself with a prefix a developer could guess at. Inside a form it is the reason
 * the element is being written, and it was the one binding of the grammar the editor could not
 * be asked for.
 *
 * `control=@` and ask again, which is what every binding here does — the value is a node, and
 * the list of nodes is the interesting half. What the DETAIL says is which of the three the
 * element takes (decision 109), so the author reads «form» over a `<form>` and «control» over
 * an `<input>` without having to know the table.
 *
 * Empty is the ordinary answer: outside a form there is nothing to bind, and a `control` there
 * is `FUD0595`.
 */
function controlItems(
  offers: readonly FormAttributeOffer[],
  document: TextDocument,
  gap: PartialName,
): readonly CompletionItem[] {
  return offers.map((offer) => ({
    label: offer.name,
    kind: CompletionItemKind.Property,
    detail: offer.detail,
    // Ahead of the classes and of HTML's own vocabulary, which sorts by its labels.
    sortText: `0_${offer.name}`,
    labelDetails: { description: 'fudic' },
    textEdit: { range: rangeOf(document, gap.span), newText: offer.insertText },
    ...(offer.suggest ? { command: { title: 'Suggest', command: 'editor.action.triggerSuggest' } } : {}),
  }));
}

/**
 * The nodes that fit in a `control` whose `@` is not typed yet, each item writing the `@`.
 *
 * The same narrowing `ts-completion.ts` applies one character later, and the same two questions
 * behind it: which names are NODES, which the checker answers, and which KIND this element
 * takes, which the tag answers (decision 109). What differs is only where the names come from
 * — see the caller.
 *
 * Nothing, never an empty list, when the checker cannot answer: `list` would keep an empty
 * widget open over the value, and a widget that is up swallows the next <kbd>Tab</kbd>.
 */
function controlNodeList(
  service: ReturnType<typeof typeScriptService>,
  cached: CachedDocument,
  value: NodeValue,
  document: TextDocument,
  binding: PartialName,
): CompletionList | undefined {
  const { element, attr } = value;
  const range = rangeOf(document, binding.span);
  const items: CompletionItem[] = [];

  // A summary names a node bound around it, nearest first — read off the markup (BUG-42 §4.1).
  if (attr === SUMMARY_NAME) {
    summaryNodesOf(cached.document, cached.source, element).forEach((node, i) => {
      items.push({
        label: `${EXPRESSION_PREFIX}${node}`,
        filterText: node,
        kind: CompletionItemKind.Variable,
        detail: 'form node',
        sortText: `0_${String(i).padStart(3, '0')}`,
        labelDetails: { description: 'fudic' },
        textEdit: { range, newText: `${EXPRESSION_PREFIX}${node}` },
      });
    });
    return items.length === 0 ? undefined : list(items, true);
  }

  // An `error` marker names a control wherever it sits; a `control` asks its element.
  const wants = attr === ERROR_NAME ? 'control' : controlWants(element, element.name.includes('-'));
  if (wants === undefined) return undefined;

  for (const [name, kind] of nodesInScope(service, cached.path, 0)) {
    // `reaches` and not `accepts`, which is the same rule the other list keeps and had to be
    // the same rule: `@userForm` is not what an `<input>` binds, and `@userForm.alias` cannot be
    // written without it. Filtered the narrow way, the position went empty in the ordinary case
    // — a form whose fields are all one level down.
    if (!reaches(wants, kind)) continue;
    items.push({
      // WITH the `@`, because that is how a node is reached — the same rule `scopeItems` keeps,
      // and `filterText` keeps the bare name for the same reason it does there.
      label: `${EXPRESSION_PREFIX}${name}`,
      filterText: name,
      kind: CompletionItemKind.Variable,
      detail: kind === 'control' ? 'control' : 'form node',
      sortText: `0_${name}`,
      labelDetails: { description: 'fudic' },
      textEdit: { range, newText: `${EXPRESSION_PREFIX}${name}` },
      // A group or a form is almost always reached THROUGH — `@userForm.name` — so the list of
      // its fields is the next question, and it is asked without a keystroke.
      command: { title: 'Suggest', command: 'editor.action.triggerSuggest' },
    });
  }
  return items.length === 0 ? undefined : list(items, true);
}

function classBindingItems(
  cached: CachedDocument,
  document: TextDocument,
  gap: PartialName,
): readonly CompletionItem[] {
  const range = rangeOf(document, gap.span);
  return styleClassNames(cached).map((name) => ({
    label: `${CLASS_PREFIX}${name}`,
    kind: CompletionItemKind.EnumMember,
    detail: 'class of this file',
    // Ahead of HTML's own vocabulary, which the service beside this one contributes unsorted.
    sortText: `0_${name}`,
    labelDetails: { description: 'fudic' },
    textEdit: { range, newText: `${CLASS_PREFIX}${name}=@` },
    command: { title: 'Suggest', command: 'editor.action.triggerSuggest' },
  }));
}

/**
 * The markers offerable at a gap: one per binding of the loops around it (SDD-37 §6.19).
 *
 * The twin of `classBindingItems`, one step earlier than the completion after the colon — and
 * with two differences that are both decision 117 read out loud. No `=@`: a marker takes no
 * value, so what is inserted is the whole attribute. And no second list to ask for, because
 * there is nothing left to write.
 *
 * Empty outside every loop, which is the same silence the classes keep in a file with no
 * `<style>`: an offer that cannot be right is worse than none.
 */
function delegateBindingItems(
  cached: CachedDocument,
  document: TextDocument,
  gap: PartialName,
  offset: number,
): readonly CompletionItem[] {
  const range = rangeOf(document, gap.span);
  return delegateNames(cached, offset).map((name) => ({
    label: `${DELEGATE_PREFIX}${name}`,
    kind: CompletionItemKind.Variable,
    detail: 'binding of the loop',
    sortText: `0_${name}`,
    labelDetails: { description: 'fudic' },
    textEdit: { range, newText: `${DELEGATE_PREFIX}${name}` },
  }));
}

/**
 * The names the template can see, plus `@()`, in the coordinates of the `.fud` itself.
 *
 * The range covers the partial name and NOT the `@`, and that is a rule about the editor
 * rather than about the grammar. VS Code filters the list it was sent against the text
 * between the start of an item's replacement range and the caret: with the `@` inside the
 * range that text is `@t`, and `title` does not start with `@t`, so the editor DROPS an item
 * the server sent correctly. It is invisible from the protocol log — the item is there, on
 * the wire, and never reaches the list. `@section` survived the same filter only because its
 * own label begins with the `@`.
 *
 * Leaving the `@` out makes the filter text `t`, which is what the labels are written
 * against, and the insertion still reads `@title`: the `@` the author typed is simply not
 * replaced. It is also exactly what the projection's own items do, which is why those were
 * the ones showing up.
 */
function scopeItems(
  cached: CachedDocument,
  /** The functions of the `.fudapi` the file links: the template sees them too. */
  functions: Iterable<string>,
  document: TextDocument,
  context: PartialName,
  callableOnly: boolean,
  /**
   * Whether the author has already typed the `@`.
   *
   * With one typed it is left alone and the item writes the bare name. With none — a plain
   * Ctrl+Space in markup — the item writes the `@` itself: the names in scope are only reachable
   * through one, and an editor that knows that and makes the developer type it anyway is
   * withholding the only part it could have done for them.
   */
  atTyped = true,
): readonly CompletionItem[] {
  // At the CONTEXT's offset, so the bindings of the loops around it are in the list too.
  const scope = templateScope(cached, context.span.end, functions);
  // What is REPLACED is the name alone, never the `@`. See the note above: with the `@` inside
  // the range VS Code filters the labels against `@t` and drops every one of them.
  const typed = atTyped ? context.text.length - 1 : context.text.length;
  const range = rangeOf(document, span(context.span.end - typed, context.span.end));
  const open = atTyped ? '' : '@';

  const names = scopeNames(scope, callableOnly).map(
    (name): CompletionItem => ({
      // WITH the `@`, because that is how the name is written: `@data.title`, `@click=@fn`. A
      // list that spells them bare teaches that `data` is written `data`, which it never is.
      label: `${EXPRESSION_PREFIX}${name}`,
      // And the filter keeps the bare name: the editor matches an item against the text from
      // the start of its range to the caret, and that range begins after the `@`. See the note
      // above — it is the same trap, and this is the other half of it.
      filterText: name,
      kind:
        scope.get(name) !== 'value' ? CompletionItemKind.Function : CompletionItemKind.Variable,
      detail: 'in scope',
      sortText: `1_${name}`,
      textEdit: { range, newText: `${open}${name}` },
    }),
  );
  // A layout reads its props — and in its head only, which `templateScope` already decided —
  // but never an arbitrary expression, so it has no way out to one: see `interpolates`.
  if (!interpolates(cached)) return names;

  return [
    ...names,
    {
      label: '@()',
      kind: CompletionItemKind.Snippet,
      detail: 'expression',
      // After the names, which are the likelier answer, and before anything anybody else
      // contributes. Inside an attribute's value that second half is the point: the HTML
      // service answers there too — `role` has an enumeration, `href` has paths — and a way out
      // to an expression sorted below a hundred and thirteen ARIA roles is a way out nobody
      // finds. `1_` keeps it under the scope names, and both stay above HTML's own, which sort
      // by their labels.
      sortText: '1_zz_@(',
      labelDetails: { description: 'fudic' },
      insertTextFormat: InsertTextFormat.Snippet,
      textEdit: { range, newText: `${open}($0)` },
    },
  ];
}

/**
 * The `rel` of a `<link>`: the values that make it fudic's, first and marked as ours.
 *
 * The whole value is replaced, so `rel="comp|"` accepts into `rel="component"` and not into
 * `rel="compcomponent"`; the editor filters against what is written. Accepting asks for the
 * next list at once — the `href` is the only thing the link still needs.
 */
function relList(cached: CachedDocument, document: TextDocument, link: LinkValue): CompletionList {
  const range = rangeOf(document, link.value);
  return list(
    relCompletions(cached, link.element).map((item, position) => ({
      label: item.rel,
      kind: CompletionItemKind.EnumMember,
      detail: item.detail,
      sortText: `0_${position}`,
      labelDetails: { description: 'fudic' },
      textEdit: { range, newText: item.rel },
    })),
  );
}

/** Whether `at` is the first non-blank position of its line — where a declaration starts. */
function statementStart(source: string, at: number): boolean {
  return /^[ \t]*$/u.test(source.slice(source.lastIndexOf('\n', at - 1) + 1, at));
}

/** The snippets that apply here, filtered by how they are typed. */
function snippetItems(
  cached: CachedDocument,
  document: TextDocument,
  context: PartialName,
  wanted: (label: string) => boolean,
  componentTag?: string,
): readonly CompletionItem[] {
  return snippetsAt(cached, context.span.start, componentTag, laterFields(cached).length > 0)
    .filter((snippet) => wanted(snippet.label))
    .map((snippet) => ({
      label: snippet.label,
      kind: CompletionItemKind.Snippet,
      detail: snippet.detail,
      sortText: `0_${snippet.label}`,
      labelDetails: { description: 'fudic' },
      insertTextFormat: InsertTextFormat.Snippet,
      textEdit: { range: rangeOf(document, context.span), newText: snippet.body },
      ...(snippet.suggest ? { command: SUGGEST } : {}),
    }));
}

/**
 * A completion list, complete unless the caller says its answer depends on what is typed next.
 *
 * Complete is the default because the candidates here are finite, known sets — the `.fud` files
 * of the project, the sections of the layout, the classes of a `<style>`.
 *
 * A binding's VALUE is not one of them, and the difference is not cosmetic. What the server
 * answers there is decided by the text before the caret — empty means the names in scope,
 * anything written means silence (`valueBegun`) — so the reply is stale the moment a character
 * lands. A COMPLETE list tells VS Code the opposite: it caches the reply and filters it in the
 * client from then on, against each item's `filterText`, and never asks again. That is what
 * kept the list standing over `.id=t` (a `t` is inside `items`) and over `.name=H` (an `h` is
 * inside `handlerClick`) while the server was returning nothing at both — and a list left open
 * turns the Tab meant for the next prop into an accept (BUG-23 task 25).
 */
function list(items: readonly CompletionItem[], incomplete = false): CompletionList {
  // Never over an EMPTY list, whatever the caller asked for. `isIncomplete` means «ask me
  // again», so an empty incomplete list is a session VS Code keeps alive: it renders «No
  // suggestions» rather than closing, and a widget that is up still swallows the first Tab.
  // Nothing to offer has to mean the list goes away.
  return { isIncomplete: incomplete && items.length > 0, items: [...items] };
}
