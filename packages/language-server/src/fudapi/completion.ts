/**
 * Completion in a `.fudapi` (SDD-60 §4.9). What fits under the cursor is decided by the line's
 * parent and by the word being typed, never guessed: at column 0 the declarations; as the first
 * word of an indented line, what its parent takes; after a keyword, what that keyword takes.
 *
 * It reads the lines as typed, not the tree: half a line is exactly what completion is asked
 * about. The tree and the index answer only what the text cannot: the type of a field, the
 * fields of a form, the parameters of a rule or a middleware, what a function inherits.
 */

import {
  DECLARATION_KEYWORDS,
  PRIMITIVES,
  isArgRule,
  typeText,
  type ApiIndex,
  type ChainDecl,
  type FnDecl,
  type FormDecl,
  type FormMember,
  type LoadDecl,
  type RuleDecl,
} from '@fudic/api';
import { CompletionItemKind, type CompletionItem, type CompletionList } from 'vscode-languageserver-protocol';
import { rangeOf, type ApiDocument } from './document.js';
import { lineOf, loadCompletions } from './load-line.js';
import { RUNS_DOC } from './rule-hover.js';
import { ROOT_EXTRA, SNIPPETS, fileSnippet, ruleSnippet, withSnippets } from './snippets.js';

/**
 * Sizes for `max-size` (SDD-81 §3.2): in base 1024, the unit written next to the number. What a
 * developer reaches for first; any other is typed.
 */
const SIZES = ['500kb', '1mb', '2mb', '5mb', '10mb', '50mb', '100mb', '1gb'];
/**
 * What the `accept` of a file takes (SDD-81 §3.2): the syntax of the HTML attribute — MIME types,
 * wildcards and extensions —, the common ones.
 */
const MEDIA = [
  'image/*',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'audio/*',
  'video/*',
  'video/mp4',
  'application/pdf',
  'application/zip',
  'application/json',
  'text/plain',
  'text/csv',
  '.pdf',
  '.png',
  '.jpg',
  '.csv',
  '.docx',
  '.xlsx',
];
const VERBS = new Set(['get', 'post', 'put', 'patch', 'delete']);
const EXPRESSION = ['and', 'or', 'not', 'contains', 'valid', 'empty', 'length'];

/** What a line hangs from, by its parents. */
type Context =
  | 'fn'
  | 'load'
  | 'chain'
  | 'type'
  | 'form'
  | 'group'
  | 'field'
  | 'arg'
  | 'summary'
  | 'when'
  | 'rule'
  | 'middleware'
  | 'pipe'
  | 'adds'
  | 'use-args'
  | 'none';

/** The words a line of each context can start with. */
const CHILDREN: Readonly<Record<Context, readonly string[]>> = {
  fn: ['use', 'skip', 'form', 'invalidates', 'compress', 'catches', 'fails', 'query', '->'],
  load: ['use', 'skip', 'form'],
  chain: ['use', 'skip', 'compress'],
  type: [],
  form: ['validate-on', 'validity', 'catches', 'summary'],
  group: ['validate-on', 'validity', 'summary'],
  field: ['validate-on', 'validity', 'range'],
  arg: [],
  summary: ['require', 'when'],
  when: ['require'],
  rule: ['on', 'runs', 'async', 'fails'],
  middleware: ['client', 'server', 'adds', 'fails'],
  pipe: ['on'],
  adds: [],
  'use-args': [],
  none: [],
};

/** Contexts whose lines may be `<name>  <type>`. */
const TYPED: ReadonlySet<Context> = new Set(['fn', 'load', 'type', 'form', 'group', 'rule', 'middleware', 'pipe', 'adds']);

/** One line above the cursor's, as typed. */
interface Line {
  readonly start: number;
  readonly indent: number;
  readonly words: readonly string[];
}

const item = (label: string, kind: CompletionItemKind, detail?: string): CompletionItem => ({
  label,
  kind,
  ...(detail !== undefined ? { detail } : {}),
});
const list = (items: readonly CompletionItem[]): CompletionList => ({ isIncomplete: false, items: [...items] });
const keywords = (words: readonly string[]): CompletionItem[] => words.map((w) => item(w, CompletionItemKind.Keyword));

export function apiCompletions(doc: ApiDocument, offset: number): CompletionList | undefined {
  const text = doc.text;
  const lineStart = Math.max(text.lastIndexOf('\n', offset - 1), text.lastIndexOf('\r', offset - 1)) + 1;
  const before = text.slice(lineStart, offset);
  const indent = /^ */u.exec(before)![0].length;
  const words = before.slice(indent).split(/\s+/u);
  const typing = words.length - 1;
  const chain = parents(text, lineStart, indent);
  const context = contextOf(chain);

  if (quotes(before) % 2 === 1) return placeholders(doc, offset, before, words[0]!, context);
  if (/(?:^|\s)#/u.test(before)) return undefined;

  if (indent === 0) {
    if (typing === 0) return list([...withSnippets(DECLARATION_KEYWORDS, SNIPPETS.root, 0), ...ROOT_EXTRA]);
    if (words[0] !== 'load') return undefined;
    // The rest of the line, without the rest of the word being typed.
    const after = lineOf(text, offset).split(/\s+/u).slice(1);
    return list(loadCompletions(words, after));
  }
  if (typing === 0) return list(firstWord(doc, offset, indent, chain, context));
  return argument(doc, offset, words, typing, chain, context);
}

/** How many unescaped double quotes `text` has: an odd number puts the cursor in a string. */
function quotes(text: string): number {
  return (text.replace(/\\["\\]/gu, '').match(/"/gu) ?? []).length;
}

/** The lines the cursor's line hangs from, nearest first, up to its declaration. */
function parents(text: string, lineStart: number, indent: number): readonly Line[] {
  const out: Line[] = [];
  let want = indent;
  let end = lineStart - 1;
  while (want > 0 && end > 0) {
    const start = Math.max(text.lastIndexOf('\n', end - 1), text.lastIndexOf('\r', end - 1)) + 1;
    const line = text.slice(start, end).replace(/\r$/u, '');
    end = start - 1;
    const own = /^ */u.exec(line)![0].length;
    const body = line.slice(own);
    if (body === '' || body.startsWith('#') || own >= want) continue;
    out.push({ start: start + own, indent: own, words: body.split(/\s+/u) });
    want = own;
  }
  return out;
}

/** The context of a line, from its parents. */
function contextOf(chain: readonly Line[]): Context {
  const parent = chain[0];
  const root = chain[chain.length - 1];
  if (parent === undefined || root === undefined || root.indent !== 0) return 'none';
  const head = root.words[0]!;
  if (parent.words[0] === 'use') return 'use-args';
  if (parent === root) {
    if (VERBS.has(head)) return 'fn';
    if (
      head === 'load' ||
      head === 'chain' ||
      head === 'type' ||
      head === 'form' ||
      head === 'rule' ||
      head === 'middleware' ||
      head === 'pipe'
    ) {
      return head;
    }
    return 'none';
  }
  // A line under an argument of a function: its rules (SDD-67 §3.5).
  if (VERBS.has(head)) return chain.length === 2 ? 'arg' : 'none';
  if (head === 'middleware') return parent.words[0] === 'adds' ? 'adds' : 'none';
  if (head !== 'form') return 'none';
  if (parent.words[0] === 'summary') return 'summary';
  if (parent.words[0] === 'when') return 'when';
  return parent.words[1] === 'group' ? 'group' : 'field';
}

/** The snippets of the lines of each context; a context missing here offers bare keywords. */
const CONTEXT_SNIPPETS: Partial<Record<Context, (typeof SNIPPETS)[keyof typeof SNIPPETS]>> = {
  fn: SNIPPETS.fn,
  form: SNIPPETS.form,
  group: SNIPPETS.form,
};

/** The first word of an indented line: what its parent takes, as snippets where there are. */
function firstWord(doc: ApiDocument, offset: number, indent: number, chain: readonly Line[], context: Context): CompletionItem[] {
  const words = context === 'rule' ? ruleLines(doc, chain[0]!.start) : CHILDREN[context];
  const items = withSnippets(words, CONTEXT_SNIPPETS[context] ?? {}, indent);
  // A file travels in a body: not under a `get` (`FUD1480`).
  if (context === 'fn' && chain.at(-1)!.words[0] !== 'get') items.push(fileSnippet('argument', indent));
  if (context === 'form' || context === 'group') items.push(fileSnippet('field', indent));
  if (context === 'field') {
    const field = fieldAt(formAt(doc, offset), chain[0]!.start);
    if (field !== undefined) items.push(...doc.index.rulesFor(field.type).map((r) => ruleSnippet(r.decl, indent)));
  } else if (context === 'arg') {
    // The rules of `@fudic/forms` that apply to the argument's type, as under a field: `max-size`
    // and `accept` only under a file (SDD-81 §3.8). All of them while the type is not known yet.
    const arg = argAt(doc, offset, chain[0]!.start);
    const fit = arg === undefined ? undefined : new Set(doc.index.rulesFor(arg.type).map((r) => r.decl));
    items.push(...rules(doc.index.all('rule').filter((r) => isArgRule(r) && (fit === undefined || fit.has(r.decl))).map((r) => r.decl)));
  } else if (context === 'summary') {
    const target = chain.some((l) => l.words[1] === 'group') ? 'group' : 'form';
    items.push(...rules(doc.index.all('rule').map((r) => r.decl).filter((r) => r.on?.target.text === target)));
  } else if (context === 'use-args') {
    const mw = doc.index.lookup('middleware', chain[0]!.words[chain[0]!.words.length - 1]!);
    for (const p of mw?.decl.params ?? []) items.push(item(p.name.text, CompletionItemKind.Property, typeText(p.type)));
  }
  return items;
}

function rules(decls: readonly RuleDecl[]): CompletionItem[] {
  return decls.map((r) =>
    item(r.name.text, CompletionItemKind.Function, r.params.map((p) => `${p.name.text} ${typeText(p.type)}`).join(' ')),
  );
}

/** What fits after the first word of an indented line. */
function argument(
  doc: ApiDocument,
  offset: number,
  words: readonly string[],
  typing: number,
  chain: readonly Line[],
  context: Context,
): CompletionList | undefined {
  const head = words[0]!;
  const index = doc.index;
  switch (head) {
    case 'use':
      return list(
        index.all('middleware').map((m) =>
          item(m.decl.name.text, CompletionItemKind.Function, m.decl.adds?.fields.map((f) => `${f.name.text}: ${typeText(f.type)}`).join(', ')),
        ),
      );
    case 'skip': {
      const level = levelAt(doc, offset);
      const inherited = level === undefined ? [] : index.inherited(doc.source, level);
      return list([...inherited.map((m) => item(m, CompletionItemKind.Function)), item('*', CompletionItemKind.Keyword)]);
    }
    case 'form':
      return context === 'fn' || context === 'load' ? list(index.all('form').map((f) => item(f.decl.name.text, CompletionItemKind.Variable))) : undefined;
    case 'runs':
      return list(Object.entries(RUNS_DOC).map(([w, d]) => item(w, CompletionItemKind.Keyword, d)));
    case 'on':
      // A pipe's `on` takes types, as many as the union has (SDD-71 §3.2).
      if (context === 'pipe') return list(types(index));
      return typing === 1
        ? list(keywords(['field', 'group', 'form']))
        : words[1] === 'field'
          ? list([...types(index), item('*', CompletionItemKind.Keyword), item('*[]', CompletionItemKind.Keyword)])
          : undefined;
    case 'validate-on':
      return list(keywords(['submit', 'blur', 'input']));
    case 'validity':
      return list(keywords(['rules', 'interacted']));
    case 'compress':
      return typing === 1 ? list(keywords(['gzip', 'deflate', 'deflate-raw', 'off'])) : undefined;
    case 'query':
      return typing === 2 ? list(types(index)) : undefined;
    case '->':
      return list(types(index));
    case 'require':
    case 'when':
      return typing >= (head === 'require' ? 2 : 1) ? list([...paths(doc, offset, chain), ...keywords(EXPRESSION)]) : undefined;
  }
  if (context === 'field' || context === 'arg' || context === 'summary') return ruleArgument(index, head, typing);
  // After the whole type of a field of `load` — one word, or `map K V` — the one word that may
  // follow it (SDD-70).
  if (context === 'load' && !CHILDREN.load.includes(head) && typeLength(words, 1) === typing - 1) {
    return list(keywords(['later']));
  }
  if (typing === 1 && TYPED.has(context) && !CHILDREN[context].includes(head)) {
    const extra = context === 'form' || context === 'group' ? [item('group', CompletionItemKind.Keyword)] : [];
    const pattern = context === 'rule' ? [item('pattern', CompletionItemKind.Keyword)] : [];
    return list([...types(index), ...extra, ...pattern]);
  }
  return undefined;
}

/**
 * How many words the type starting at `words[at]` takes, as the parser reads it: `map K V`
 * takes the key and its value (which may be a map), anything else one. `undefined` while the
 * type is not finished. The word being typed (the last, possibly empty) is never counted.
 */
function typeLength(words: readonly string[], at: number): number | undefined {
  if (at >= words.length - 1) return undefined;
  if (words[at] !== 'map') return 1;
  const value = typeLength(words, at + 2);
  return value === undefined ? undefined : 2 + value;
}

/** The primitives, then the project's types and enums. */
function types(index: ApiIndex): CompletionItem[] {
  return [
    ...[...PRIMITIVES].map((p) => item(p, CompletionItemKind.TypeParameter)),
    ...index
      .all('type')
      .map((t) => item(t.decl.name.text, t.decl.kind === 'enum' ? CompletionItemKind.Enum : CompletionItemKind.Class)),
  ];
}

/** After a rule's name: what its next parameter takes, when it is a closed list. */
function ruleArgument(index: ApiIndex, name: string, typing: number): CompletionList | undefined {
  if (name === 'max-size' && typing === 1) return list(SIZES.map((s) => item(s, CompletionItemKind.Value, 'bytes, base 1024')));
  const param = index.lookup('rule', name)?.decl.params[typing - 1]?.type;
  if (param?.kind !== 'named') return undefined;
  if (param.name.text === 'pattern') return list(index.all('pattern').map((p) => item(p.decl.name.text, CompletionItemKind.Constant)));
  const declared = index.lookup('type', param.name.text)?.decl;
  return declared?.kind === 'enum' ? list(declared.members.map((m) => item(m.text, CompletionItemKind.EnumMember))) : undefined;
}

/** Inside a text, after `{`: what the rule of the line fills in. */
function placeholders(doc: ApiDocument, offset: number, before: string, head: string, context: Context): CompletionList | undefined {
  const ruled = context === 'field' || context === 'arg' || context === 'summary';
  // The types of `accept`, in its first string: the text after it is the rule's message.
  if (ruled && head === 'accept' && quotes(before) === 1) return media(doc, offset, before);
  if (!/\{[A-Za-z_]*$/u.test(before)) return undefined;
  let offered: string[] = [];
  if (head === 'range') offered = ['min', 'max'];
  else if (ruled) {
    const rule = doc.index.lookup('rule', head)?.decl;
    offered = rule === undefined ? [] : rule.fails.flatMap((f) => f.params.map((p) => p.text));
    const runs = rule?.runs?.value.text;
    if (runs === 'server' || runs === 'remote') offered.push('detail');
  }
  return list(offered.map((o) => item(o, CompletionItemKind.Variable)));
}

/**
 * The media types inside the string of `accept`, for the entry being typed: everything after the
 * opening quote or the last comma, its blanks left out. Each replaces the whole entry — a `/` is
 * not a word character to the editor, so `image/p` would otherwise become `image/image/png`.
 */
function media(doc: ApiDocument, offset: number, before: string): CompletionList {
  const typed = /[^",\s]*$/u.exec(before)![0];
  const range = rangeOf(doc.path, doc.text, { start: offset - typed.length, end: offset });
  const written = new Set(before.slice(before.indexOf('"') + 1).split(',').map((t) => t.trim()));
  return list(
    MEDIA.filter((m) => !written.has(m)).map((m) => ({ ...item(m, CompletionItemKind.Value), textEdit: { range, newText: m } })),
  );
}

/** The form whose block the cursor is in: the last one that starts before it. */
function formAt(doc: ApiDocument, offset: number): FormDecl | undefined {
  return doc.source.file.declarations
    .filter((d): d is FormDecl => d.kind === 'form' && d.span.start <= offset)
    .at(-1);
}

/** The member of a form, at any depth, whose line starts at `start`. */
function memberAt(members: readonly FormMember[], start: number): FormMember | undefined {
  for (const m of members) {
    if (m.span.start === start) return m;
    if (m.kind === 'form-group') {
      const inner = memberAt(m.fields, start);
      if (inner !== undefined) return inner;
    }
  }
  return undefined;
}

/** The field of a form whose line starts at `start`. */
function fieldAt(form: FormDecl | undefined, start: number): Extract<FormMember, { kind: 'form-field' }> | undefined {
  const found = form === undefined ? undefined : memberAt(form.fields, start);
  return found?.kind === 'form-field' ? found : undefined;
}

/** The field paths a `require` or `when` can read: of the group whose `summary` it is in, or of the form. */
function paths(doc: ApiDocument, offset: number, chain: readonly Line[]): CompletionItem[] {
  const form = formAt(doc, offset);
  if (form === undefined) return [];
  const group = chain.find((l) => l.words[1] === 'group');
  let scope: readonly FormMember[] = form.fields;
  if (group !== undefined) {
    const found = memberAt(form.fields, group.start);
    scope = found?.kind === 'form-group' ? found.fields : [];
  }
  const out: CompletionItem[] = [];
  const walk = (members: readonly FormMember[], prefix: string): void => {
    for (const m of members) {
      const path = `${prefix}${m.name.text}`;
      out.push(item(path, CompletionItemKind.Field, m.kind === 'form-group' ? 'group' : typeText(m.type)));
      if (m.kind === 'form-group') walk(m.fields, `${path}.`);
    }
  };
  walk(scope, '');
  return out;
}

/** The argument of the function the cursor is in whose line starts at `start`. */
function argAt(doc: ApiDocument, offset: number, start: number): FnDecl['args'][number] | undefined {
  const fn = levelAt(doc, offset);
  const end = doc.text.slice(start).search(/[\r\n]/u) + start;
  return fn?.kind === 'fn' ? fn.args.find((a) => start <= a.span.start && a.span.start < end) : undefined;
}

/** The function, `load`, `chain` or rule whose block the cursor is in. */
function levelAt(doc: ApiDocument, offset: number): FnDecl | LoadDecl | ChainDecl | RuleDecl | undefined {
  return doc.source.file.declarations
    .filter(
      (d): d is FnDecl | LoadDecl | ChainDecl | RuleDecl =>
        (d.kind === 'fn' || d.kind === 'load' || d.kind === 'chain' || d.kind === 'rule') && d.span.start <= offset,
    )
    .at(-1);
}

/**
 * The lines of the rule declared at `start` (SDD-80 §4.8): the middlewares of a rule that runs on
 * the server, `debounce` only when it is asked from the browser. Read from the tree, which holds
 * the `runs` the developer already wrote.
 */
function ruleLines(doc: ApiDocument, start: number): readonly string[] {
  const rule = doc.source.file.declarations.find((d) => d.kind === 'rule' && d.span.start === start);
  const runs = rule?.kind === 'rule' ? rule.runs?.value.text : undefined;
  if (runs === 'remote') return ['on', 'runs', 'async', 'debounce', 'use', 'skip', 'fails'];
  if (runs === 'server') return ['on', 'runs', 'async', 'use', 'skip', 'fails'];
  return CHILDREN.rule;
}
