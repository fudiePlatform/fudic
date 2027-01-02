/**
 * The icons of the guide a page uses, and the CSS that brings them.
 *
 * An icon is a custom property, `--guide-icon-<name>`, and a page declares the ones it uses and
 * no other. It uses one when some CSS of its graph reads the property, or when a prop of type
 * `Icon` receives its name — in any branch, painted now or not, because the page asks nobody for
 * it later. So every value of such a prop has to be readable here, and one that is not is an
 * error where it is written: the page would come out without an icon and say nothing.
 *
 * File by file, and kept: a component says the same about its icons in every page it is in.
 */

import { FUD1640, FUD1642 } from '@fudic/diagnostics';
import { classifyAttribute } from '../binding/index.js';
import type { ControlNode } from '../control/index.js';
import type { StyleNode } from '../css/index.js';
import { ICONS_MARKER, iconsMarkerForm, type IconsForm, type StructuredDocument } from '../document/index.js';
import type { Attribute, ElementNode, HtmlContent, InlineCodeNode } from '../html/index.js';
import { loopHeaderNames, patternNames, type OxcNode } from '../oxc/index.js';
import { child, children, field, nameOf, unwrap } from '../semantic/view-ast.js';
import type { Diagnostic, Span } from '../types/index.js';
import { blocksOf, isLoop } from './constructs.js';
import type { IconFacts } from './icon-facts.js';
import { codeOf, codeOfDocument, templateRootsOf, type CodeDocument, type ExtractedCode } from './oxc-code.js';
import { componentOf, type ComponentGraph, type DocumentGraph } from './resolve.js';

/** `var(--guide-icon-close)` or with a fallback; a name an expression completes is no name. */
const READ = /var\(\s*--guide-icon-([\w-]+)(?=\s*[,)])/giu;

/** One icon some CSS reads, and where its name is written. */
interface IconRead {
  readonly name: string;
  readonly at: Span;
}

/** What one file says about icons. */
interface FileIcons {
  /** What its `<style>`s read, by element: a sheet of a page is pruned, and the caller has the rest. */
  readonly styles: ReadonlyMap<ElementNode, readonly IconRead[]>;
  /** What its `style` attributes read. */
  readonly inline: readonly IconRead[];
  /** The names its props of type `Icon` may be given, or default to. */
  readonly given: ReadonlySet<string>;
  /** The values that cannot be read. */
  readonly unread: readonly { readonly at: Span; readonly tag: string; readonly prop: string }[];
}

/** The props of type `Icon` of a component, by its tag; none for what is no component. */
export type IconPropsOf = (tag: string) => readonly string[];

/** The names of the icons some CSS reads. */
export function iconsReadBy(css: string): readonly string[] {
  return readsIn(css, 0).map((read) => read.name);
}

function readsIn(css: string, offset: number): readonly IconRead[] {
  // A comment reads nothing; blanked and not cut, so what follows stays where it is.
  const text = css.replace(/\/\*[\s\S]*?\*\//gu, (comment) => ' '.repeat(comment.length));
  return [...text.matchAll(READ)].map((match) => {
    const end = offset + match.index + match[0].length;
    return { name: match[1]!, at: { start: end - match[1]!.length, end } };
  });
}

/** One icon as the host read it: what its custom property holds, its `<symbol>`, and its colours. */
export interface PageIcon {
  readonly value: string;
  readonly symbol: string;
  /** Where its colours come from: the text beside it, the drawing itself, or some from each. */
  readonly colours: 'text' | 'own' | 'both';
}

export type PageIconMap = ReadonlyMap<string, PageIcon>;

/** What one page does with its icons. */
export interface IconPlan {
  /** The CSS that declares the ones the page carries; `''` with none. */
  readonly css: string;
  /** The sprite of the ones its components draw by name, when the page asks for one and draws any. */
  readonly sprite?: string;
  /** The ones a page with no sprite cannot draw as they are. */
  readonly unfit: readonly string[];
}

/** What the ones drawn by name in the colour of the text are painted with: what a forced palette changes. */
const INK = '--guide-icon--ink';

/**
 * The icons of one page, where `form` says. The ones some CSS reads are always declared: a sheet
 * has no `<use>`. The ones drawn by name go in the sprite, or are declared with how to draw them:
 * `--paint`, the background of the box, and `--mask`, its shape, for one that takes the colour of
 * the text. The two hyphens are what no icon's name has.
 */
export function planIcons(use: Pick<IconUse, 'read' | 'given'>, icons: PageIconMap | undefined, form: IconsForm): IconPlan {
  const known = (names: ReadonlySet<string>): (readonly [string, PageIcon])[] =>
    [...names].sort().flatMap((name) => (icons?.has(name) === true ? [[name, icons.get(name)!] as const] : []));
  const given = known(use.given);
  const inline = form === 'inline' ? given : [];
  const declared = known(new Set([...use.read, ...inline.map(([name]) => name)]));
  const rules = declared.map(([name, icon]) => `--guide-icon-${name}:${icon.value}`);
  let ink = false;
  for (const [name, { colours }] of inline) {
    const image = `var(--guide-icon-${name}) center/contain no-repeat`;
    if (colours === 'text') {
      ink = true;
      rules.push(`--guide-icon-${name}--mask:${image}`, `--guide-icon-${name}--paint:var(${INK})`);
    } else rules.push(`--guide-icon-${name}--paint:${image}`);
  }
  // A forced palette replaces a background, but not one that is already a colour of the system.
  const forced = ink ? `@media (forced-colors:active){:root{${INK}:CanvasText}}` : '';
  if (ink) rules.push(`${INK}:currentColor`);
  const sprite = form === 'file' && given.length > 0;
  return {
    css: rules.length === 0 ? '' : `:root{${rules.join(';')}}${forced}`,
    ...(sprite ? { sprite: `<svg xmlns="http://www.w3.org/2000/svg">${given.map(([, icon]) => icon.symbol).join('')}</svg>` } : {}),
    unfit: inline.filter(([, icon]) => icon.colours === 'both').map(([name]) => name),
  };
}

/** The icons of a page by how it draws them. */
export interface IconUse {
  /** Read by some CSS. */
  readonly read: ReadonlySet<string>;
  /** Given by its name to a prop of type `Icon`. */
  readonly given: ReadonlySet<string>;
  /** Whether some value cannot be read: which others the page is given, nobody knows. */
  readonly unread: boolean;
}

/**
 * Every icon the page of `graph` uses. `kept` is the CSS the page kept of its sheets, and
 * `delivered` the `<style>`s of its heads that are among them: the rest are read as written.
 */
export function pageIcons(graph: DocumentGraph, kept: readonly string[], delivered: ReadonlySet<ElementNode>): IconUse {
  const propsOf = graphIconProps(graph);
  const entry = graph.entry as CodeDocument;
  const files = [
    fileIcons(graph.entrySource, entry, codeOfDocument(graph.entrySource, entry), propsOf),
    ...graph.layouts.map((l) => fileIcons(l.source, l.doc, codeOfDocument(l.source, l.doc), propsOf)),
    ...[...graph.components.values()].map((c) => fileIcons(c.source, c.doc, codeOf(c), propsOf)),
  ];
  const read = new Set(kept.flatMap(iconsReadBy));
  const given = new Set<string>();
  for (const file of files) {
    for (const [style, reads] of file.styles) if (!delivered.has(style)) for (const { name } of reads) read.add(name);
    for (const { name } of file.inline) read.add(name);
    for (const name of file.given) given.add(name);
  }
  return { read, given, unread: files.some((file) => file.unread.length > 0) };
}

/** The marker that says where the icons of a page go: the page's own, or else its layout's. */
export interface IconsMarker {
  readonly el: ElementNode;
  readonly source: string;
  readonly form: IconsForm;
  /** Whether it is written in the `<head>` of the page itself. */
  readonly own: boolean;
}

export function iconsMarkerOf(graph: DocumentGraph): IconsMarker | undefined {
  const heads = [
    ...('head' in graph.entry && graph.entry.head !== undefined ? [{ head: graph.entry.head, source: graph.entrySource, own: true }] : []),
    ...graph.layouts.map((l) => ({ head: l.doc.head, source: l.source, own: false })),
  ];
  for (const { head, source, own } of heads) {
    for (const el of head.children) {
      const form = el.type === 'element' ? iconsMarkerForm(el) : null;
      if (form !== null) return { el: el as ElementNode, source, form, own };
    }
  }
  return undefined;
}

/**
 * The preload of the sprite, as the author wrote it, with its URL. `data-fud-icons` is how the
 * browser finds the sprite of the page for an icon it draws later.
 */
export function spritePreload({ el, source }: IconsMarker, url: string): string {
  return source.slice(el.span.start, el.span.end).replace('<link', '<link data-fud-icons').replace(ICONS_MARKER, () => url);
}

/** The props of type `Icon` of each component of `graph`. */
export function graphIconProps(graph: ComponentGraph): IconPropsOf {
  return (tag) => {
    const comp = componentOf(graph, tag);
    return comp === undefined ? [] : iconPropsOf(codeOf(comp));
  };
}

const iconPropsOf = (code: ExtractedCode): readonly string[] => code.icons.props.map((prop) => prop.name);

/** The names of the props of type `Icon` of one component, parsed. */
export function declaredIconProps(source: string, document: StructuredDocument): readonly string[] {
  return document.type === 'component-document' ? iconPropsOf(codeOfDocument(source, document)) : [];
}

/**
 * `FUD1640` over each value of a prop of type `Icon` that cannot be read, and `FUD1642` over each
 * icon its CSS reads that is not one of `icons` — `undefined` when the host cannot tell which
 * there are. The build and the editor ask this of one file.
 */
export function iconDiagnostics(
  source: string,
  document: StructuredDocument,
  propsOf: IconPropsOf,
  icons: readonly string[] | undefined,
): readonly Diagnostic[] {
  if (document.type === 'snippet-document') return [];
  const file = fileIcons(source, document, codeOfDocument(source, document), propsOf);
  const out: Diagnostic[] = file.unread.map(({ at, tag, prop }) => FUD1640({ span: at, tag, prop }));
  if (icons === undefined) return out;
  const known = new Set(icons);
  for (const { name, at } of [...[...file.styles.values()].flat(), ...file.inline]) {
    if (!known.has(name)) out.push(FUD1642({ span: at, name, names: icons }));
  }
  return out;
}

/** `FUD1642` over each icon a stylesheet reads that is not one of `icons`. */
export function sheetIconDiagnostics(css: string, icons: readonly string[]): readonly Diagnostic[] {
  const known = new Set(icons);
  return readsIn(css, 0).flatMap(({ name, at }) => (known.has(name) ? [] : [FUD1642({ span: at, name, names: icons })]));
}

/** What a file said, and what it was told of each tag it uses: the same answers, the same result. */
const kept = new WeakMap<StructuredDocument, { readonly file: FileIcons; readonly asked: ReadonlyMap<string, string> }>();

function fileIcons(source: string, document: CodeDocument, code: ExtractedCode, propsOf: IconPropsOf): FileIcons {
  const known = kept.get(document);
  if (known !== undefined && [...known.asked].every(([tag, props]) => propsOf(tag).join(' ') === props)) return known.file;
  const reader = new IconReader(source, document, code, propsOf);
  kept.set(document, { file: reader, asked: reader.asked });
  return reader;
}

/** The names the template declares around a place, which hide the ones of `@code`. */
type Scope = ReadonlySet<string>;

/** What a value may be: names, or nothing this can say. */
type Names = readonly string[] | undefined;

class IconReader implements FileIcons {
  readonly styles = new Map<ElementNode, readonly IconRead[]>();
  readonly inline: IconRead[] = [];
  readonly given = new Set<string>();
  readonly unread: { at: Span; tag: string; prop: string }[] = [];
  readonly asked = new Map<string, string>();
  readonly #source: string;
  readonly #code: ExtractedCode;
  readonly #facts: IconFacts;
  readonly #propsOf: IconPropsOf;
  /** Whether what a prop of this file is given is read where the file is used: a component's. */
  readonly #isComponent: boolean;

  constructor(source: string, document: CodeDocument, code: ExtractedCode, propsOf: IconPropsOf) {
    this.#source = source;
    this.#code = code;
    this.#facts = code.icons;
    this.#propsOf = propsOf;
    this.#isComponent = document.type === 'component-document';
    for (const node of document.head?.children ?? []) {
      if (node.type !== 'element' || node.name !== 'style') continue;
      const [style] = node.children as readonly StyleNode[];
      if (style !== undefined) this.styles.set(node, readsIn(source.slice(style.span.start, style.span.end), style.span.start));
    }
    if (document.type === 'component-document') {
      for (const [prop, value] of this.#facts.defaults) this.#take(this.#names(value, new Set()), this.#span(value), document.name, prop);
      for (const el of [document.host, document.template]) if (el !== undefined) this.#inlineOf(el);
    }
    if (document.type === 'layout-document') for (const el of [document.html, document.body]) this.#inlineOf(el);
    this.#walk(templateRootsOf(document), new Set());
  }

  #span(node: OxcNode): Span {
    return { start: this.#code.template.offset(node.start), end: this.#code.template.offset(node.end) };
  }

  /** The nodes of a fragment of the template: one for an expression, none when Oxc rejected it. */
  #ast(at: Span): readonly OxcNode[] {
    return [this.#code.template.ast(at)].flat() as readonly OxcNode[];
  }

  #walk(nodes: readonly HtmlContent[], outer: Scope): void {
    let scope = outer;
    for (const node of nodes) {
      if (node.type === 'element') {
        const el = node as ElementNode;
        this.#inlineOf(el);
        this.#propsGiven(el, scope);
        this.#walk(el.children, scope);
      } else if (node.type === 'inline-code') {
        const statements = this.#ast((node as InlineCodeNode).group.inner);
        const declared = statements.flatMap((s) =>
          s.type === 'VariableDeclaration' ? children(s, 'declarations').flatMap((d) => patternNames(field(d, 'id'))) : [],
        );
        scope = new Set([...scope, ...declared]);
      } else {
        const control = node as unknown as ControlNode;
        const names = isLoop(control) ? loopHeaderNames(this.#ast(control.header.inner)[0], control.type) : [];
        // An `@empty` is outside its loop, and has none of its variables.
        for (const branch of blocksOf(node)) this.#walk(branch.body, branch.kind === 'loop' ? new Set([...scope, ...names]) : scope);
      }
    }
  }

  /** What the `style` attributes of `el` read, also inside an expression that chooses one. */
  #inlineOf(el: ElementNode): void {
    for (const attr of el.attributes) {
      if (typeof attr.name !== 'string' || !/^style(?::|$)/iu.test(attr.name)) continue;
      this.inline.push(...readsIn(this.#source.slice(attr.span.start, attr.span.end), attr.span.start));
    }
  }

  /** The icons `el` gives to the component it is, prop by prop. */
  #propsGiven(el: ElementNode, scope: Scope): void {
    if (!el.name.includes('-')) return;
    const props = this.#propsOf(el.name);
    this.asked.set(el.name, props.join(' '));
    for (const prop of props) this.#propGiven(el, prop, scope);
  }

  /** The last one written wins, so from the end: what comes before a value never arrives. */
  #propGiven(el: ElementNode, prop: string, scope: Scope): void {
    for (const attr of [...el.attributes].reverse()) {
      const binding = classifyAttribute(attr, this.#source).value;
      if (binding.type === 'property' && binding.name === prop) {
        this.#valueGiven(attr, el.name, prop, scope);
        return;
      }
      if (binding.type !== 'spread' || binding.expr === null) continue;
      const [spread] = this.#ast(binding.expr);
      if (spread === undefined) continue;
      const names = this.#keyOf(spread, prop, scope);
      this.#take(names, attr.span, el.name, prop);
      if (names === undefined) return;
    }
  }

  #valueGiven(attr: Attribute, tag: string, prop: string, scope: Scope): void {
    const [part, ...rest] = attr.value;
    // No value is `true` and several parts are `FUD0091`: neither is a name, and both are said.
    if (part === undefined || rest.length > 0) return;
    if (part.type === 'attribute-text') {
      this.given.add(part.value);
      return;
    }
    const [value] = this.#ast(part.expr);
    // One Oxc could not parse has said so.
    if (value !== undefined) this.#take(this.#names(value, scope), part.expr, tag, prop);
  }

  #take(names: Names, at: Span, tag: string, prop: string): void {
    if (names === undefined) this.unread.push({ at, tag, prop });
    else for (const name of names) this.given.add(name);
  }

  /**
   * The names an expression may be, or `undefined` when it does not say. A prop of type `Icon` of
   * this component adds none: whoever uses the component gives them, and is read there.
   */
  #names(expression: OxcNode, scope: Scope): Names {
    const node = unwrap(expression);
    switch (node.type) {
      case 'Literal': {
        const value = field(node, 'value');
        return typeof value === 'string' ? [value] : value === null ? [] : undefined;
      }
      case 'ConditionalExpression':
        return this.#all([child(node, 'consequent')!, child(node, 'alternate')!], scope);
      case 'LogicalExpression':
        // `ICONS[state] ?? "error"`: the one for a key the object has not. No other operator.
        if (field(node, 'operator') !== '??') return undefined;
        return this.#all([child(node, 'left')!, child(node, 'right')!], scope);
      case 'Identifier': {
        const name = nameOf(node);
        if (scope.has(name)) return undefined;
        const own = this.#facts.props.some((prop) => prop.name === name && prop.rest === undefined);
        return name === 'undefined' || (own && this.#isComponent) ? [] : undefined;
      }
      case 'MemberExpression':
        return this.#member(node, scope);
      default:
        return undefined;
    }
  }

  /** `ICONS[state]`: every name of the object. `ICONS.ok`: that one. `rest.icon`: a prop's. */
  #member(node: OxcNode, scope: Scope): Names {
    const property = child(node, 'property')!;
    if (field(node, 'computed') !== true) return this.#keyOf(child(node, 'object')!, nameOf(property), scope, true);
    const entries = this.#object(child(node, 'object')!, scope);
    return entries === undefined ? undefined : this.#all([...entries.values()], scope);
  }

  /**
   * What the key `key` of an object holds: of a constant of `@code`, or of the rest of the props,
   * where a prop of type `Icon` is read as any other. A key that is not there adds nothing, unless
   * `asked` for by its name: then it is some other object.
   */
  #keyOf(object: OxcNode, key: string, scope: Scope, asked = false): Names {
    const node = unwrap(object);
    if (node.type === 'Identifier' && this.#isComponent && !scope.has(nameOf(node))) {
      const gathered = this.#code.props.filter((prop) => prop.rest === nameOf(node));
      if (gathered.length > 0) {
        const prop = gathered.find((p) => p.name === key);
        if (prop === undefined) return asked ? undefined : [];
        return this.#facts.props.some((p) => p.name === key) ? [] : undefined;
      }
    }
    const entries = this.#object(node, scope);
    if (entries === undefined) return undefined;
    const value = entries.get(key);
    if (value !== undefined) return this.#names(value, scope);
    return asked ? undefined : [];
  }

  /** The entries of a constant object of `@code`, when every key of it is written. */
  #object(expression: OxcNode, scope: Scope): ReadonlyMap<string, OxcNode> | undefined {
    const node = unwrap(expression);
    if (node.type !== 'Identifier' || scope.has(nameOf(node))) return undefined;
    const object = this.#facts.objects.get(nameOf(node));
    if (object === undefined) return undefined;
    const out = new Map<string, OxcNode>();
    for (const property of children(object, 'properties')) {
      if (property.type !== 'Property' || field(property, 'computed') === true) return undefined;
      const key = child(property, 'key')!;
      out.set(key.type === 'Identifier' ? nameOf(key) : String(field(key, 'value')), child(property, 'value')!);
    }
    return out;
  }

  #all(nodes: readonly OxcNode[], scope: Scope): Names {
    const names = nodes.map((node) => this.#names(node, scope));
    return names.some((n) => n === undefined) ? undefined : names.flatMap((n) => n!);
  }
}
