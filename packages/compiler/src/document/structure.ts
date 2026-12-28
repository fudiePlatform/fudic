/**
 * Document structuring (SDD-10). Imposes the top-level structure of a parsed
 * `HtmlDocument`: dispatches by `doc.mode`, validates ordering/obligatoriness, and
 * lifts links / `@code` / head / body / the DSD host wrapper into named fields.
 *
 * Whitespace `TextNode`, `CommentNode` and `RazorCommentNode` are transparent when
 * validating order (decision 56): they may appear freely between top-level nodes.
 *
 * It never throws (SDD-10 §5): a bad doctype, a missing `<head>`/`<body>`, a piece out
 * of place all degrade the value and emit a located diagnostic. Pure over the immutable
 * SDD-05 nodes; the relocated nodes keep their original spans.
 */

import { type Span, span, emptySpan } from '../types/index.js';
import type { Diagnostic } from '../types/index.js';
import {
  FUD0150,
  FUD0151,
  FUD0152,
  FUD0153,
  FUD0154,
  FUD0155,
  FUD0156,
  FUD0157,
  FUD0158,
  FUD0159,
  FUD0160,
  FUD0420,
  FUD0421,
  FUD0423,
  FUD0424,
  FUD0425,
  FUD0426,
  FUD0427,
  FUD0428,
  FUD0431,
  FUD0436,
  FUD0438,
  FUD0439,
  FUD1111,
  FUD1112,
  FUD1580,
  FUD1583,
  FUD1591,
  FUD1643,
  FUD0823,
  FUD0824,
  FUD0834,
  FUD0855,
} from '@fudic/diagnostics';
import { type ParseResult, ok, withDiagnostics } from '../types/index.js';
import type {
  HtmlDocument,
  HtmlContent,
  ElementNode,
  DoctypeNode,
  Attribute,
} from '../html/index.js';
import type { CodeBlockNode } from '../code/index.js';
import {
  collectDirectives,
  containsNode,
  type DirectiveSet,
  type RenderDirectiveNode,
} from '../layout/index.js';
import { checkSnippetBodies, type SnippetDeclNode } from '../snippet/index.js';
import type {
  StructuredDocument,
  ComponentDocument,
  RouteDocument,
  LayoutDocument,
  SnippetDocument,
  SnippetHost,
} from './nodes.js';

// SDD-10 owns `FUD0150`–`FUD0160`; SDD-21 (layouts) `FUD0420`–`FUD0439`; SDD-29 (snippets)
// `FUD0824` here.
//
// `FUD0438` — a `<link rel="component">`/`"layout"`/`"snippet"` written anywhere but the top
// level of a component or a route. Nested, it does nothing at all: the graph is read from the
// top-level phases, so the file it names is never resolved and the component never registers.
// And it is not inert — it is a `<link href>`, so the asset linker takes it for an asset and
// publishes the `.fud` it points at, source and all, into the page. Two wrongs that look like
// one typo, which is why this is an error and not a warning.
//
// `FUD0439` — a layout that declares its own `<link rel="layout">`: only a route may name a
// layout. Decision 87 let a layout have a parent, and the shape of a layout is what makes that
// unpayable: a layout IS a page — doctype, `<html>`, `<head>`, `<body>` — so a chain of two
// asks which doctype survives, which `<html>` and `<body>` attributes win, and what happens to
// two `<title>`s. There is no answer, and the emit never had one: it simply dropped the inner
// shell and kept two fragments concatenated into the parent's with no merge of any kind.
// Silently discarding what the author wrote is not a composition rule, so the nesting goes
// rather than the shell.
//
// `FUD0437` — «a layout has no `@code` block» — is RETIRED (SDD-40 §3.1). It said a layout
// declares nothing, and that stopped being true the day a layout could declare its props with
// the same `props<T>()` a component and a route use. What is left of the old rule is narrower
// and belongs to the emit: `FUD0700`, over whatever a layout's `@code` holds BESIDES that
// declaration (SDD-40 §4.1). The code is not reused.

const WHITESPACE_ONLY = /^\s*$/u;

/** True for a node that carries no top-level structure (decision 56): blank text, comments. */
function isTransparent(node: HtmlContent): boolean {
  return (
    (node.type === 'text' && WHITESPACE_ONLY.test(node.value)) ||
    node.type === 'comment' ||
    node.type === 'razor-comment'
  );
}

/** The significant children of an element, with whitespace/comments dropped (decision 56). */
function significant(nodes: readonly HtmlContent[]): readonly HtmlContent[] {
  return nodes.filter((n) => !isTransparent(n));
}

function isElement(node: HtmlContent): node is ElementNode {
  return node.type === 'element';
}

function isCodeBlock(node: HtmlContent): node is CodeBlockNode {
  return node.type === 'code';
}

function isElementNamed(node: HtmlContent, name: string): node is ElementNode {
  return node.type === 'element' && node.name === name;
}

/** The first attribute whose name is the literal `name` (a dynamic name never matches). */
function findAttr(el: ElementNode, name: string): Attribute | undefined {
  return el.attributes.find((a) => typeof a.name === 'string' && a.name === name);
}

/**
 * The statically decidable value of an attribute, or `undefined` when any part is a
 * Razor expression (a dynamic value is not statically decidable). A boolean/empty
 * attribute yields `''`.
 */
function staticValue(attr: Attribute): string | undefined {
  let out = '';
  for (const part of attr.value) {
    if (part.type !== 'attribute-text') return undefined;
    out += part.value;
  }
  return out;
}

/** True if `el` is `<link>` with a static `rel="component"` (a framework component import). */
export function isComponentLink(el: ElementNode): boolean {
  if (el.name !== 'link') return false;
  const rel = findAttr(el, 'rel');
  return rel !== undefined && staticValue(rel) === 'component';
}

/**
 * True if `el` is `<link>` with a static `rel="layout"` (SDD-21, decision 81) — the
 * declaration that makes a shell-less file a route, and that gives a layout its parent.
 */
export function isLayoutLink(el: ElementNode): boolean {
  if (el.name !== 'link') return false;
  const rel = findAttr(el, 'rel');
  return rel !== undefined && staticValue(rel) === 'layout';
}

/** True if `el` is `<link>` with a static `rel="snippet"` (SDD-29 §4.3). */
export function isSnippetLink(el: ElementNode): boolean {
  if (el.name !== 'link') return false;
  const rel = findAttr(el, 'rel');
  return rel !== undefined && staticValue(rel) === 'snippet';
}

/**
 * True if `el` is the runtime marker, `<script src="fudic:runtime">` with or without its
 * `?inline` (SDD-45): what only a layout writes, since it owns the document (SDD-88).
 */
function isRuntimeMarker(el: ElementNode): boolean {
  if (el.name !== 'script') return false;
  const src = findAttr(el, 'src');
  const value = src === undefined ? undefined : staticValue(src);
  return value === 'fudic:runtime' || value === 'fudic:runtime?inline';
}

/** The page's stylesheet marker (SDD-89 §3.6): `<link rel="stylesheet" href="fudic:css">`. */
export const CSS_MARKER = 'fudic:css';

/** How the page's stylesheet travels: as a file, or inside the document. */
export type CssForm = 'file' | 'inline';

/**
 * Which form of the stylesheet marker `el` is, or `null` when it is not one (SDD-89 §3.6): a
 * `<link rel="stylesheet">` whose literal `href` is `fudic:css` or `fudic:css?inline`, and
 * nothing else. Any other `href` that starts with `fudic:css` is a typo, and a typo is a link
 * to a file that is not there (`FUD0363`), as with `fudic:runtime`.
 */
export function cssMarkerForm(el: ElementNode): CssForm | null {
  if (el.name !== 'link') return null;
  const rel = findAttr(el, 'rel');
  const href = findAttr(el, 'href');
  if (rel === undefined || href === undefined || staticValue(rel)?.toLowerCase() !== 'stylesheet') return null;
  const value = staticValue(href);
  if (value === CSS_MARKER) return 'file';
  return value === `${CSS_MARKER}?inline` ? 'inline' : null;
}

/** The form of the stylesheet marker of a chain of heads, or `null` when none has one. */
export function cssFormOf(heads: readonly ElementNode[]): CssForm | null {
  for (const head of heads) {
    for (const child of head.children) {
      const form = child.type === 'element' ? cssMarkerForm(child) : null;
      if (form !== null) return form;
    }
  }
  return null;
}

/** What says where a page's icons go: `<link rel="preload" as="image" href="fudic:icons">`. */
export const ICONS_MARKER = 'fudic:icons';

/** How the icons a page draws by name travel: in a sprite the browser keeps, or inside the page. */
export type IconsForm = 'file' | 'inline';

/**
 * Which form of the icons marker `el` is, or `null` when it is not one: a preload of an image
 * whose literal `href` is `fudic:icons` or `fudic:icons?inline`.
 */
export function iconsMarkerForm(el: ElementNode): IconsForm | null {
  if (el.name !== 'link') return null;
  const literal = (name: string): string | undefined => {
    const attr = findAttr(el, name);
    return attr === undefined ? undefined : staticValue(attr);
  };
  if (literal('rel')?.toLowerCase() !== 'preload' || literal('as')?.toLowerCase() !== 'image') return null;
  const href = literal('href');
  if (href === ICONS_MARKER) return 'file';
  return href === `${ICONS_MARKER}?inline` ? 'inline' : null;
}

/** True if `el` is `<link>` with a static `rel="server"`: a `.fudapi` linked (SDD-60 §3.14). */
export function isServerLink(el: ElementNode): boolean {
  if (el.name !== 'link') return false;
  const rel = findAttr(el, 'rel');
  return rel !== undefined && staticValue(rel) === 'server';
}

/**
 * `FUD1111` over a `<link rel="server">` whose `href` is missing or not a `.fudapi`. Whether the
 * file exists is the resolver's question: structure has no filesystem.
 */
function checkServerHref(el: ElementNode, diagnostics: Diagnostic[]): void {
  const attr = findAttr(el, 'href');
  const href = attr === undefined ? undefined : staticValue(attr);
  if (href === undefined || href === '') {
    diagnostics.push(FUD1111({ span: el.span, href: '', problem: 'missing' }));
  } else if (!href.endsWith('.fudapi')) {
    diagnostics.push(FUD1111({ span: el.span, href, problem: 'extension' }));
  }
}

/** True for a `@snippet` declaration node (SDD-05 stores it as a bare `RazorConstruct`). */
function isSnippetDecl(node: HtmlContent): node is SnippetDeclNode {
  return node.type === 'snippet';
}

/**
 * The `@snippet` declared among `nodes`, and everything else.
 *
 * A declaration is TRANSPARENT to the phase machine of every role, exactly as a comment is
 * (decision 56): its position is free (§4.1), so letting it take a slot would turn writing it
 * after the markup into an ordering error about a node that has no order.
 */
function partitionSnippets(nodes: readonly HtmlContent[]): {
  snippets: readonly SnippetDeclNode[];
  rest: readonly HtmlContent[];
} {
  const snippets: SnippetDeclNode[] = [];
  const rest: HtmlContent[] = [];
  for (const node of nodes) {
    if (isSnippetDecl(node)) snippets.push(node);
    else rest.push(node);
  }
  return { snippets, rest };
}

/**
 * `FUD0824` over every `@snippet` below the top level of its file — inside an element,
 * inside a control-flow body, inside another snippet.
 *
 * One rule covers the three cases §4.1 and §4.2 state separately, because they are one fact:
 * a declaration is a top-level node. Nested, it declares nothing — the collection is a pass
 * over the top level — and the markup it holds silently disappears.
 */
/**
 * Two `@snippet` of one file under one name (§4.4), which is the half of that rule a single
 * file can answer — the other half needs the imports and lives in the scope.
 *
 * Reported on the SECOND, with the first as the related location: the one that came first
 * keeps the name, so the one the author has to rename is the one being pointed at.
 */
function rejectDuplicateSnippets(
  snippets: readonly SnippetDeclNode[],
  diagnostics: Diagnostic[],
): void {
  const seen = new Map<string, SnippetDeclNode>();
  for (const snippet of snippets) {
    if (snippet.name === '') continue; // already degraded (FUD0820)
    const first = seen.get(snippet.name);
    if (first !== undefined) {
      diagnostics.push(
        FUD0834({
          span: snippet.nameSpan,
          where: 'file',
          name: snippet.name,
          related: [{ span: first.nameSpan, message: `"${snippet.name}" is already declared here` }],
        }),
      );
      continue;
    }
    seen.set(snippet.name, snippet);
  }
}

function rejectSnippetsOutside(
  nodes: readonly HtmlContent[],
  collected: ReadonlySet<SnippetDeclNode>,
  diagnostics: Diagnostic[],
): void {
  for (const node of nodes) {
    if (isSnippetDecl(node) && !collected.has(node)) diagnostics.push(FUD0824({ span: node.span }));
    const children = (node as { readonly children?: readonly HtmlContent[] }).children;
    if (children !== undefined) rejectSnippetsOutside(children, collected, diagnostics);
  }
}

/**
 * The `href` of a layout link. An absent or empty one is FUD0436: the layout chain is
 * resolved at build time, so it cannot depend on runtime data.
 *
 * It used to say «absent or interpolated». Since SDD-43 §4.3 there is no interpolated href
 * to catch — the parser reads this one verbatim — so what is left of the rule is the half
 * that was always the common one: nothing there at all.
 */
function layoutHrefOf(link: ElementNode, diagnostics: Diagnostic[]): string {
  const href = findAttr(link, 'href');
  const value = href === undefined ? undefined : staticValue(href);
  if (value === undefined || value === '') {
    diagnostics.push(FUD0436({ span: link.span }));
    return '';
  }
  return value;
}

/**
 * Report every directive that has no business in this role of document (decisions 84, 90).
 * `allow` names the ones that are legitimate here, so each caller states its own rule.
 */
function rejectDirectives(
  found: DirectiveSet,
  allow: { render: boolean; section: boolean },
  diagnostics: Diagnostic[],
): void {
  if (!allow.render) {
    for (const node of [...found.renderBody, ...found.renderHead, ...found.renderSections]) {
      diagnostics.push(FUD0426({ span: node.span }));
    }
  }
  if (!allow.section) {
    for (const node of [...found.sections, ...found.nestedSections]) {
      diagnostics.push(FUD0427({ span: node.span }));
    }
  }
}

/** Duplicate section names, declared (`@section`) or rendered (`@RenderSection`) — FUD0428. */
function rejectDuplicateNames(
  nodes: readonly { readonly name: string; readonly span: Span }[],
  what: 'section' | 'rendered section',
  diagnostics: Diagnostic[],
): void {
  const seen = new Set<string>();
  for (const node of nodes) {
    if (node.name === '') continue; // already degraded (FUD0433)
    if (seen.has(node.name)) {
      diagnostics.push(FUD0428({ span: node.span, what, name: node.name }));
    }
    seen.add(node.name);
  }
}

/** The single directive of its kind, reporting every extra as FUD0424 (decision 86). */
function single(
  nodes: readonly RenderDirectiveNode[],
  directive: '@RenderBody()' | '@RenderHead()',
  diagnostics: Diagnostic[],
): RenderDirectiveNode | undefined {
  for (const extra of nodes.slice(1)) {
    diagnostics.push(FUD0424({ span: extra.span, directive }));
  }
  return nodes[0];
}

/** A minimal placeholder element for a degraded page skeleton (SDD-10 §5). */
function placeholder(name: string, at: Span): ElementNode {
  return {
    type: 'element',
    name,
    namespace: 'html',
    kind: 'normal',
    attributes: [],
    children: [],
    openSpan: at,
    span: at,
  };
}

/**
 * Impose document structure on a parsed `HtmlDocument`. Dispatches by `doc.mode`,
 * validates ordering/obligatoriness, and lifts links/`@code`/head/body into named
 * fields. Never throws; violations are diagnostics and the result is still filled
 * best-effort.
 */
export function structureDocument(
  source: string,
  doc: HtmlDocument,
): ParseResult<StructuredDocument> {
  const structured = byRole(source, doc);
  // What a snippet body may not hold (SDD-29 §4.2) is the same question in all five roles,
  // asked once here rather than in each of them — and asked of the `snippets` field, which is
  // the one place every role has already collected them into.
  const bodies: Diagnostic[] = [];
  checkSnippetBodies(structured.value.snippets, bodies);
  rejectDuplicateSnippets(structured.value.snippets, bodies);
  rejectMisplacedRuntime(doc.children, structured.value, bodies);
  const { value } = structured;
  // A page has one stylesheet, and its layout says where it goes (SDD-89 §3.6). A layout names no
  // layout (`FUD0439`), so its head is the whole page's.
  const shell = value.type === 'layout-document' ? value.head : undefined;
  rejectMisplaced(doc.children, shell, cssMarkerForm, bodies, (span, twice) =>
    FUD1591({ span, problem: twice ? 'twice' : 'outside-layout' }),
  );
  // Where its icons go, the page itself says too: it is the one that knows which it draws.
  const head = shell ?? (value.type === 'route-document' ? value.head : undefined);
  rejectMisplaced(doc.children, head, iconsMarkerForm, bodies, (span, twice) =>
    FUD1643({ span, problem: twice ? 'twice' : 'outside-head' }),
  );
  if (bodies.length === 0) return structured;
  return withDiagnostics(structured.value, [...structured.diagnostics, ...bodies]);
}

/**
 * `report` over every marker that is not a direct child of `head`, the one it belongs in, and over
 * every one after the first there.
 */
function rejectMisplaced(
  nodes: readonly unknown[],
  head: ElementNode | undefined,
  formOf: (el: ElementNode) => string | null,
  diagnostics: Diagnostic[],
  report: (at: Span, twice: boolean) => Diagnostic,
): void {
  const allowed = new Set<unknown>(head?.children);
  let seen = false;
  eachElement(nodes, (el) => {
    if (formOf(el) === null) return;
    if (!allowed.has(el) || seen) diagnostics.push(report(el.span, allowed.has(el)));
    else seen = true;
  });
}

/** Every element under `nodes`, through the children of any kind of node: a branch of a Razor construct too. */
function eachElement(nodes: readonly unknown[], see: (el: ElementNode) => void): void {
  const visit = (node: unknown): void => {
    const el = node as ElementNode;
    if (el.type === 'element') see(el);
    for (const value of Object.values(el)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (typeof value === 'object' && value !== null && 'type' in value) visit(value);
    }
  };
  nodes.forEach(visit);
}

/**
 * `FUD1583` over every runtime marker that is not a direct child of a layout's `<head>` (SDD-88).
 * The runtime is the layout's: its marker is where every page that links it gets its scripts.
 * Anywhere else — a route's `<head>` or markup, a component, a layout's `<body>` — it was written
 * as it is and the page got no runtime.
 */
function rejectMisplacedRuntime(nodes: readonly unknown[], structured: StructuredDocument, diagnostics: Diagnostic[]): void {
  const allowed = structured.type === 'layout-document' ? new Set<unknown>(structured.head.children) : new Set<unknown>();
  eachElement(nodes, (el) => {
    if (isRuntimeMarker(el) && !allowed.has(el)) diagnostics.push(FUD1583({ span: el.span }));
  });
}

function byRole(source: string, doc: HtmlDocument): ParseResult<StructuredDocument> {
  // The role is decided here, not in the parser (SDD-21 §4.1): `doc.mode` stays the binary
  // doctype test of decision 51 (its `'page'` is a shell, which since decision 183 is always a
  // layout), and the `<link rel="layout">` splits the other half in two.
  if (doc.mode === 'page') return structureShell(source, doc);
  const hasLayoutLink = significant(doc.children).some((n) => isElement(n) && isLayoutLink(n));
  return hasLayoutLink ? structureRoute(doc) : structureComponent(doc);
}

// --- Component mode (decisions 53–55, 62, 75–76) -----------------------------------

/**
 * The ordered phase a significant top-level node belongs to (decision 53).
 *
 * A `<link rel="snippet">` shares phase 1 with a component link: both are imports resolved at
 * compile time, both are consumed and never emitted, and an author who writes them together
 * is writing what reads right.
 */
function componentSlot(node: HtmlContent): 1 | 2 | 3 | 4 {
  if (isElement(node) && (isComponentLink(node) || isSnippetLink(node) || isServerLink(node))) return 1;
  if (isCodeBlock(node)) return 2;
  if (isElementNamed(node, 'head')) return 3;
  return 4;
}

/** Sorts a link of phase 1 (or 2 in a route) into the list it belongs to. */
function placeLink(
  node: ElementNode,
  lists: { links: ElementNode[]; snippetLinks: ElementNode[]; serverLinks: ElementNode[] },
  diagnostics: Diagnostic[],
): void {
  if (isServerLink(node)) {
    checkServerHref(node, diagnostics);
    lists.serverLinks.push(node);
  } else {
    (isSnippetLink(node) ? lists.snippetLinks : lists.links).push(node);
  }
}

function structureComponent(doc: HtmlDocument): ParseResult<StructuredDocument> {
  const diagnostics: Diagnostic[] = [];
  const links: ElementNode[] = [];
  const snippetLinks: ElementNode[] = [];
  const serverLinks: ElementNode[] = [];
  const rootNodes: HtmlContent[] = [];
  let code: CodeBlockNode | undefined;
  let head: ElementNode | undefined;

  const { snippets, rest } = partitionSnippets(significant(doc.children));

  // Four-phase state machine in strict order (decisions 53, 75). A node arriving with a
  // slot below the highest seen is out of phase (FUD0155) but still placed (recovery).
  let maxSlot = 0;
  for (const node of rest) {
    const slot = componentSlot(node);
    if (slot < maxSlot) {
      diagnostics.push(FUD0155({ span: node.span, kind: 'order' }));
    } else {
      maxSlot = slot;
    }
    switch (slot) {
      case 1:
        placeLink(node as ElementNode, { links, snippetLinks, serverLinks }, diagnostics);
        break;
      case 2:
        if (code !== undefined) {
          diagnostics.push(FUD0154({ span: node.span, role: 'component' }));
        } else {
          code = node as CodeBlockNode;
        }
        break;
      case 3:
        if (head !== undefined) {
          diagnostics.push(FUD0155({ span: node.span, kind: 'head' }));
        } else {
          head = node as ElementNode;
        }
        break;
      default:
        rootNodes.push(node);
        break;
    }
  }

  // Every framework link the phase machine did NOT take, which is every one below the top
  // level: they register nothing and they publish the file they name (FUD0438).
  for (const top of significant(doc.children)) {
    if (isElement(top)) collectNestedFrameworkLinks(top.children, diagnostics);
  }
  const collected = new Set(snippets);
  rejectSnippetsOutside(doc.children, collected, diagnostics);

  // The fifth role (SDD-29 §4.9). A file with no root element and at least one `@snippet` is
  // not a component that forgot its host wrapper: it is a snippet file, and saying `FUD0156`
  // at it would be an error born with the file that its author cannot act on.
  if (snippets.length > 0 && rootNodes.filter(isElement).length === 0) {
    // A snippet renders what its caller gives it: it has no server to link (FUD1112).
    for (const link of serverLinks) diagnostics.push(FUD1112({ span: link.span, kind: 'snippet' }));
    return snippetDocument(doc, { links, snippets, snippetLinks, code }, diagnostics);
  }

  const host = validateHost(rootNodes, doc.span, diagnostics);
  const template = host !== undefined ? validateTemplate(host, diagnostics) : undefined;
  if (head !== undefined) validateHeadStyles(head, diagnostics);
  // A component projects content with <slot> (decision 90) and has no shell to perforate:
  // every layout directive is out of place here.
  rejectDirectives(collectDirectives(doc.children), { render: false, section: false }, diagnostics);

  const node: ComponentDocument = {
    type: 'component-document',
    span: doc.span,
    links,
    snippets,
    snippetLinks,
    name: host?.name ?? '',
    ...(serverLinks.length > 0 ? { serverLinks } : {}),
    ...(code !== undefined ? { code } : {}),
    ...(head !== undefined ? { head } : {}),
    ...(host !== undefined ? { host } : {}),
    ...(template !== undefined ? { template } : {}),
  };
  return diagnostics.length === 0 ? ok(node) : withDiagnostics(node, diagnostics);
}

/** The pieces a file of snippets is made of, once the phase machine has sorted them. */
interface SnippetParts extends SnippetHost {
  readonly links: readonly ElementNode[];
  readonly code: CodeBlockNode | undefined;
}

/**
 * Assemble the fifth role (SDD-29 §4.9).
 *
 * A snippet file has no state: it declares no component, runs nothing of its own and its
 * bodies cannot hold a `@code` (§4.2). A block written at its top level would therefore run
 * nowhere, and silently dead code is what `FUD0823` is for. It is kept on the node all the
 * same, so the editor still highlights and completes inside it while the author moves it.
 */
function snippetDocument(
  doc: HtmlDocument,
  parts: SnippetParts,
  diagnostics: Diagnostic[],
): ParseResult<StructuredDocument> {
  if (parts.code !== undefined) {
    diagnostics.push(FUD0823({ span: parts.code.span, where: 'file' }));
  }
  const node: SnippetDocument = {
    type: 'snippet-document',
    span: doc.span,
    links: parts.links,
    snippets: parts.snippets,
    snippetLinks: parts.snippetLinks,
    ...(parts.code !== undefined ? { code: parts.code } : {}),
  };
  return diagnostics.length === 0 ? ok(node) : withDiagnostics(node, diagnostics);
}

/**
 * The host wrapper (decisions 75, 76): exactly one root element whose tag is a custom
 * element (contains `-`). Missing, extra, or hyphen-less tag → FUD0156; with more than
 * one, the first valid custom element becomes the host (recovery).
 */
function validateHost(
  rootNodes: readonly HtmlContent[],
  docSpan: Span,
  diagnostics: Diagnostic[],
): ElementNode | undefined {
  const rootElements = rootNodes.filter(isElement);
  const host = rootElements.find((el) => el.name.includes('-'));

  if (rootElements.length === 0) {
    diagnostics.push(FUD0156({ span: docSpan, problem: 'missing' }));
  } else if (rootElements.length > 1) {
    diagnostics.push(FUD0156({ span: rootElements[1]!.span, problem: 'several' }));
  } else if (host === undefined) {
    diagnostics.push(FUD0156({ span: rootElements[0]!.span, problem: 'no-hyphen' }));
  }
  return host;
}

/**
 * The DSD identity inside the host (decision 75.a): exactly one significant child, a
 * `<template>` with a static `shadowrootmode="open"`. Anything else → FUD0157/FUD0158.
 */
function validateTemplate(host: ElementNode, diagnostics: Diagnostic[]): ElementNode | undefined {
  const children = significant(host.children);
  const only = children.length === 1 ? children[0] : undefined;
  if (only === undefined || !isElementNamed(only, 'template')) {
    const at = children[0]?.span ?? host.span;
    diagnostics.push(FUD0157({ span: at }));
    return undefined;
  }

  const mode = findAttr(only, 'shadowrootmode');
  if (mode === undefined) {
    diagnostics.push(FUD0158({ span: only.openSpan, problem: 'missing' }));
  } else if (staticValue(mode) !== 'open') {
    diagnostics.push(FUD0158({ span: mode.span, problem: 'not-open' }));
  }
  return only;
}

/**
 * The `<head>` fragment holds at most one `<style>`, with no `host` attribute (decision
 * 76). A second `<style>` → FUD0159; a source-written `host` attribute (a reserved output
 * marker) → FUD0160. Shallow: direct children of the fragment only.
 */
function validateHeadStyles(head: ElementNode, diagnostics: Diagnostic[]): void {
  let seen = false;
  for (const child of head.children) {
    if (!isElementNamed(child, 'style')) continue;
    if (seen) {
      diagnostics.push(FUD0159({ span: child.span }));
    }
    seen = true;
    const hostAttr = findAttr(child, 'host');
    if (hostAttr !== undefined) diagnostics.push(FUD0160({ span: hostAttr.span }));
    validateStyleImports(child, diagnostics);
  }
}

/**
 * A component's `<style>` takes no `@import` (`FUD0855`): its sheet is adopted, and an adopted
 * sheet ignores one without a word. What it would bring belongs in `styles`, which also shares
 * the sheet between instances. Over each `@import`, up to its `;`; CSS comments are not read.
 */
function validateStyleImports(style: ElementNode, diagnostics: Diagnostic[]): void {
  const body = style.children[0];
  if (body === undefined || body.type !== 'style-content') return;
  for (const part of body.parts) {
    const text = part.value.replace(/\/\*[\s\S]*?(\*\/|$)/gu, (c) => ' '.repeat(c.length));
    for (const m of text.matchAll(/@import\b[^;{}]*;?/giu)) {
      const start = part.span.start + m.index;
      diagnostics.push(FUD0855({ span: span(start, start + m[0].length) }));
    }
  }
}

// --- Route mode (SDD-21, decisions 81, 83) -----------------------------------------

/** The ordered phase a significant top-level node of a route belongs to (decision 83). */
function routeSlot(node: HtmlContent): 1 | 2 | 3 | 4 | 5 {
  if (isElement(node) && isLayoutLink(node)) return 1;
  if (isElement(node) && (isComponentLink(node) || isSnippetLink(node) || isServerLink(node))) return 2;
  if (isCodeBlock(node)) return 3;
  if (isElementNamed(node, 'head')) return 4;
  return 5;
}

/**
 * A route: `<link rel="layout">` → `<link rel="component">`* → `@code`? → `<head>`? →
 * markup. Same five-phase recovery as a component, minus the host wrapper: a route's markup
 * is a fragment with any number of roots, which is exactly what the layout will insert.
 */
function structureRoute(doc: HtmlDocument): ParseResult<StructuredDocument> {
  const diagnostics: Diagnostic[] = [];
  const links: ElementNode[] = [];
  const snippetLinks: ElementNode[] = [];
  const serverLinks: ElementNode[] = [];
  const rootNodes: HtmlContent[] = [];
  let layoutLink: ElementNode | undefined;
  let code: CodeBlockNode | undefined;
  let head: ElementNode | undefined;

  const { snippets, rest } = partitionSnippets(significant(doc.children));

  let maxSlot = 0;
  for (const node of rest) {
    const slot = routeSlot(node);
    if (slot < maxSlot) {
      diagnostics.push(FUD0421({ span: node.span, kind: 'order' }));
    } else {
      maxSlot = slot;
    }
    switch (slot) {
      case 1:
        if (layoutLink !== undefined) {
          diagnostics.push(FUD0420({ span: node.span, role: 'route' }));
        } else {
          layoutLink = node as ElementNode;
        }
        break;
      case 2:
        placeLink(node as ElementNode, { links, snippetLinks, serverLinks }, diagnostics);
        break;
      case 3:
        if (code !== undefined) {
          diagnostics.push(FUD0154({ span: node.span, role: 'route' }));
        } else {
          code = node as CodeBlockNode;
        }
        break;
      case 4:
        if (head !== undefined) {
          diagnostics.push(FUD0421({ span: node.span, kind: 'head' }));
        } else {
          head = node as ElementNode;
        }
        break;
      default:
        rootNodes.push(node);
        break;
    }
  }

  // Same as a component (FUD0438), and here it is the likelier mistake: a route's `<head>`
  // is a head, so writing the component links in it reads right and does nothing.
  for (const top of significant(doc.children)) {
    if (isElement(top)) collectNestedFrameworkLinks(top.children, diagnostics);
  }
  rejectSnippetsOutside(doc.children, new Set(snippets), diagnostics);

  // There is one: a document with no layout link is no route (`byRole`).
  const link = layoutLink!;
  const found = collectDirectives(doc.children);
  rejectDirectives(found, { render: false, section: true }, diagnostics);
  rejectDuplicateNames(found.sections, 'section', diagnostics);
  for (const nested of found.nestedSections) {
    diagnostics.push(FUD0421({ span: nested.span, kind: 'nested-section' }));
  }

  // The sections are lifted out of the body: the layout renders them at its own
  // `@RenderSection` points, so leaving them inline would emit their content twice.
  const sections = new Set<HtmlContent>(found.sections);
  const node: RouteDocument = {
    type: 'route-document',
    span: doc.span,
    layoutLink: link,
    layoutHref: layoutHrefOf(link, diagnostics),
    links,
    snippets,
    snippetLinks,
    markup: rootNodes.filter((n) => !sections.has(n)),
    sections: found.sections,
    ...(serverLinks.length > 0 ? { serverLinks } : {}),
    ...(code !== undefined ? { code } : {}),
    ...(head !== undefined ? { head } : {}),
  };
  return diagnostics.length === 0 ? ok(node) : withDiagnostics(node, diagnostics);
}

// --- Layout mode (decisions 57–60, 82, 183) ----------------------------------------

function structureShell(source: string, doc: HtmlDocument): ParseResult<StructuredDocument> {
  const diagnostics: Diagnostic[] = [];
  const top = significant(doc.children);

  const doctype = validateDoctype(source, doc, top, diagnostics);
  const { html, head, body } = validateSkeleton(doc, top, diagnostics);

  // Links and @code are collected from <head> (decisions 59, 60); their order there is
  // not strict (61). Anywhere else in the tree they are out of place (FUD0152/FUD0153).
  const links: ElementNode[] = [];
  const snippetLinks: ElementNode[] = [];
  const snippets: SnippetDeclNode[] = [];
  const serverLinks: ElementNode[] = [];
  let code: CodeBlockNode | undefined;
  let layoutLink: ElementNode | undefined;
  for (const child of head.children) {
    if (isElement(child) && isServerLink(child)) {
      checkServerHref(child, diagnostics);
      serverLinks.push(child);
    } else if (isSnippetDecl(child)) {
      // A shell's top level is its `<head>`, the same place its links and its `@code` live
      // (decisions 59, 60): a layout declares its snippets where it declares everything else.
      snippets.push(child);
    } else if (isElement(child) && isSnippetLink(child)) {
      snippetLinks.push(child);
    } else if (isElement(child) && isComponentLink(child)) {
      links.push(child);
    } else if (isElement(child) && isLayoutLink(child)) {
      // Only a route names a layout: kept so the layout can say so (`FUD0439`, in `buildLayout`).
      if (layoutLink !== undefined) {
        diagnostics.push(FUD0420({ span: child.span, role: 'document' }));
      } else {
        layoutLink = child;
      }
    } else if (isCodeBlock(child)) {
      if (code !== undefined) {
        diagnostics.push(FUD0154({ span: child.span, role: 'document' }));
      } else {
        code = child;
      }
    }
  }
  collectOutOfPlace(doc.children, head, diagnostics);
  rejectSnippetsOutside(doc.children, new Set(snippets), diagnostics);

  // Decision 183 (SDD-88): a shell is ALWAYS a layout. One without any hole at all is a layout
  // written wrong — almost always someone who wanted a page — and says so once, over its
  // doctype (`FUD1580`): not `FUD0423`, `FUD0425` or `FUD1112` besides, which would each tell
  // a layout author how to finish a layout this author never meant to write.
  const found = collectDirectives([html]);
  const hollow = found.renderBody.length + found.renderHead.length + found.renderSections.length === 0;
  if (hollow) {
    diagnostics.push(FUD1580({ span: doctype.span }));
  } else {
    // A layout receives its props from the route (`layout` in the route's `.fudapi`): it links
    // no server of its own (FUD1112).
    for (const link of serverLinks) diagnostics.push(FUD1112({ span: link.span, kind: 'layout' }));
  }

  const layout = buildLayout(
    doc,
    { doctype, html, head, body, links, code, layoutLink, snippets, snippetLinks },
    found,
    hollow,
    diagnostics,
  );
  return diagnostics.length === 0 ? ok(layout) : withDiagnostics(layout, diagnostics);
}

/** The pieces a shell contributes to a layout, before its directives are validated. */
interface ShellParts extends SnippetHost {
  readonly doctype: DoctypeNode;
  readonly html: ElementNode;
  readonly head: ElementNode;
  readonly body: ElementNode;
  readonly links: readonly ElementNode[];
  readonly code: CodeBlockNode | undefined;
  readonly layoutLink: ElementNode | undefined;
}

/** Validate the directives of a layout (decisions 84, 86) and assemble the node. */
function buildLayout(
  doc: HtmlDocument,
  parts: ShellParts,
  found: DirectiveSet,
  hollow: boolean,
  diagnostics: Diagnostic[],
): LayoutDocument {
  // A layout owns the shell, renders holes — `@RenderBody()`, `@RenderHead()`,
  // `@RenderSection(name)` — and, since SDD-40, DECLARES its props. That is the only thing its
  // `@code` may hold, and saying so needs to tell a `props<T>()` declaration from a loose
  // statement, which is a question about JS and not about structure: the emit answers it, with
  // `FUD0700`. Nothing here rejects the block any more.
  const renderBody = single(found.renderBody, '@RenderBody()', diagnostics);
  // A shell is a layout by any hole it holds (SDD-48), so it can lack the one that makes it
  // useful. Said in the file itself, over its `<body>`, where the hole is missing. A shell with
  // no hole at all has already said `FUD1580`, over its doctype.
  if (renderBody === undefined && !hollow) {
    diagnostics.push(FUD0423({ span: parts.body.openSpan }));
  }
  const renderHead = single(found.renderHead, '@RenderHead()', diagnostics);
  if (renderHead !== undefined && !containsNode(parts.head, renderHead)) {
    diagnostics.push(FUD0431({ span: renderHead.span }));
  }
  if (renderHead === undefined && !hollow) diagnostics.push(FUD0425({ span: parts.head.openSpan }));
  rejectDuplicateNames(found.renderSections, 'rendered section', diagnostics);
  rejectDirectives(found, { render: true, section: false }, diagnostics);

  // Only a route names a layout (FUD0439). The link is KEPT on the node so the emit still
  // skips it when it writes the `<head>`, and no `layoutHref` is set: with no href there is no
  // chain, so the file degrades into the plain layout it already looks like — its own shell,
  // its own doctype — instead of half of a composed one. The href is not validated either:
  // `FUD0436` over a link that may not exist at all would be a second voice on one mistake.
  if (parts.layoutLink !== undefined) {
    diagnostics.push(FUD0439({ span: parts.layoutLink.span }));
  }
  return {
    type: 'layout-document',
    span: doc.span,
    doctype: parts.doctype,
    html: parts.html,
    head: parts.head,
    body: parts.body,
    links: parts.links,
    snippets: parts.snippets,
    snippetLinks: parts.snippetLinks,
    renderSections: found.renderSections,
    ...(parts.code !== undefined ? { code: parts.code } : {}),
    ...(parts.layoutLink !== undefined ? { layoutLink: parts.layoutLink } : {}),
    ...(renderBody !== undefined ? { renderBody } : {}),
    ...(renderHead !== undefined ? { renderHead } : {}),
  };
}

/** The doctype must read exactly `<!DOCTYPE html>`, case-insensitively (decision 57). */
function validateDoctype(
  source: string,
  doc: HtmlDocument,
  top: readonly HtmlContent[],
  diagnostics: Diagnostic[],
): DoctypeNode {
  const found = top.find((n): n is DoctypeNode => n.type === 'doctype');
  // Page mode is detected by a leading `<!DOCTYPE` (decision 51), so a doctype is always
  // present; the synthetic fallback only keeps the non-optional field total if it is not.
  const doctype: DoctypeNode = found ?? { type: 'doctype', span: emptySpan(doc.span.start) };
  const text = source.slice(doctype.span.start, doctype.span.end).trim().toLowerCase();
  if (text !== '<!doctype html>') {
    diagnostics.push(FUD0150({ span: doctype.span }));
  }
  return doctype;
}

/**
 * The `<html>` root wraps `<head>` first and `<body>` after, both mandatory (decision
 * 58). A missing piece or wrong order → FUD0151; missing elements degrade to
 * placeholders so the non-optional fields stay filled (SDD-10 §5).
 */
function validateSkeleton(
  doc: HtmlDocument,
  top: readonly HtmlContent[],
  diagnostics: Diagnostic[],
): { html: ElementNode; head: ElementNode; body: ElementNode } {
  const html = top.find((n): n is ElementNode => isElementNamed(n, 'html'));
  if (html === undefined) {
    diagnostics.push(FUD0151({ span: doc.span, missing: 'html' }));
    const at = emptySpan(doc.span.start);
    return { html: placeholder('html', at), head: placeholder('head', at), body: placeholder('body', at) };
  }

  const inner = significant(html.children);
  const headIdx = inner.findIndex((n) => isElementNamed(n, 'head'));
  const bodyIdx = inner.findIndex((n) => isElementNamed(n, 'body'));
  if (headIdx === -1 || bodyIdx === -1 || headIdx > bodyIdx) {
    diagnostics.push(FUD0151({ span: html.span, missing: 'head-body' }));
  }

  const at = emptySpan(html.span.start);
  const head = headIdx === -1 ? placeholder('head', at) : (inner[headIdx] as ElementNode);
  const body = bodyIdx === -1 ? placeholder('body', at) : (inner[bodyIdx] as ElementNode);
  return { html, head, body };
}

/**
 * Walk the whole tree (skipping the `<head>` subtree, whose links/`@code` are the valid
 * ones) reporting every component link (FUD0152) and `@code` (FUD0153) found elsewhere.
 */
/**
 * `FUD0438` over every framework link below the top level of a component or a route.
 *
 * It is called with the CHILDREN of each top-level node, so what it sees is by construction
 * everything the phase machine did not accept — the `<head>` fragment included, which is
 * where the mistake is actually made: it reads like a layout's head, and in a layout that is
 * exactly where the link belongs (decision 59).
 */
function collectNestedFrameworkLinks(
  nodes: readonly HtmlContent[],
  diagnostics: Diagnostic[],
): void {
  for (const node of nodes) {
    if (!isElement(node)) continue;
    if (isComponentLink(node) || isLayoutLink(node) || isSnippetLink(node) || isServerLink(node)) {
      diagnostics.push(FUD0438({ span: node.span }));
      continue;
    }
    collectNestedFrameworkLinks(node.children, diagnostics);
  }
}

function collectOutOfPlace(
  nodes: readonly HtmlContent[],
  head: ElementNode,
  diagnostics: Diagnostic[],
): void {
  for (const node of nodes) {
    if (node === head) continue;
    if (isElement(node)) {
      if (isComponentLink(node)) {
        diagnostics.push(FUD0152({ span: node.span }));
      }
      collectOutOfPlace(node.children, head, diagnostics);
    } else if (isCodeBlock(node)) {
      diagnostics.push(FUD0153({ span: node.span }));
    }
  }
}
