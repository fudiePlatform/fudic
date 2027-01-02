/**
 * Snippets as functions on the server (SDD-95 §4.7).
 *
 * The expansion still writes every `@render` as the markup it names, and every pass still reads
 * that markup. Only the server emit turns it back into a call: the stretch a call wrote is
 * emitted once more, on its own, with each place an argument went replaced by a parameter, and
 * what comes out is the body of a function. Two calls that come out the same are one function.
 *
 * The function is the same code the page would have run in place, so it reads the same names —
 * and those it does not declare it receives: the arguments, and every other name it reads from
 * where the call stands (a loop variable, the page's own `data`, a component's `render`). The
 * list comes from the code itself, so it can neither fall short nor name something the call
 * does not have.
 */

import { parseSync } from 'oxc-parser';
import type { OxcNode } from '../oxc/index.js';
import { assignedNames, freeReferences } from './scope.js';
import { CodeWriter, type EmitMapping } from './writer.js';
import type { PieceWriter, StaticTable } from './pieces.js';

/**
 * The name of parameter `index` in a snippet's view: one UTF-16 unit that is a valid identifier,
 * so it fits in the place of any argument, padded to the same length.
 */
export const paramMarker = (index: number): string => String.fromCharCode(0x1401 + index);

/**
 * A body with the padding after each parameter taken out: what two calls of one snippet share,
 * whatever the length of the arguments each one passed. One space is kept before a word, where
 * it is what separates two tokens.
 */
const unpadded = (body: string): string => unpad(body).text;

/** `unpadded`, and where each offset of the text went: what keeps a source map true. */
export function unpad(text: string): { readonly text: string; readonly at: (offset: number) => number } {
  /** Where each run of padding was taken out, and how much had been taken out up to its end. */
  const cuts: { readonly end: number; readonly removed: number }[] = [];
  let removed = 0;
  const out = text.replace(/([\u1401-\u14ff])( +)(?=([\p{ID_Continue}$\u200c\u200d])?)/gu, (_, marker: string, spaces: string, word: string | undefined, index: number) => {
    const kept = word === undefined ? 0 : 1;
    removed += spaces.length - kept;
    cuts.push({ end: index + 1 + spaces.length, removed });
    return kept === 0 ? marker : `${marker} `;
  });
  const at = (offset: number): number => {
    let before = 0;
    for (const cut of cuts) {
      if (cut.end > offset) break;
      before = cut.removed;
    }
    return offset - before;
  };
  return { text: out, at };
}

/**
 * The names a function of the page never receives: the standard globals, which every call
 * site has, and the runtime's, which a call site on the server may not have at all — passing
 * `window` would throw where reading it behind a `typeof` did not.
 */
const GLOBALS: ReadonlySet<string> = new Set([
  'undefined', 'NaN', 'Infinity', 'globalThis', 'Object', 'Array', 'String', 'Number', 'Boolean',
  'BigInt', 'Symbol', 'Math', 'JSON', 'Date', 'RegExp', 'Map', 'Set', 'WeakMap', 'WeakSet',
  'WeakRef', 'Promise', 'Intl', 'Reflect', 'Proxy', 'Error', 'TypeError', 'RangeError',
  'SyntaxError', 'ReferenceError', 'EvalError', 'URIError', 'AggregateError', 'ArrayBuffer',
  'DataView', 'Uint8Array', 'Int8Array', 'Uint16Array', 'Int16Array', 'Uint32Array', 'Int32Array',
  'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array', 'parseInt', 'parseFloat',
  'isNaN', 'isFinite', 'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI',
  'console', 'window', 'document', 'navigator', 'location', 'self', 'process', 'global',
  'fetch', 'URL', 'URLSearchParams', 'Headers', 'Request', 'Response', 'TextEncoder',
  'TextDecoder', 'structuredClone', 'queueMicrotask', 'setTimeout', 'clearTimeout', 'setInterval',
  'clearInterval', 'crypto', 'performance', 'atob', 'btoa', 'localStorage', 'sessionStorage',
  'customElements', 'HTMLElement', 'Element', 'Node', 'Event', 'CustomEvent', 'AbortController',
  'Blob',
]);

/** What the module a function lives in gives it: the writer's helpers and its own pieces. */
const PROVIDED: ReadonlySet<string> = new Set(['$S', 'statics', 'startTag', 'summaryEntriesOf', 'declaredOf', 'shownOf']);

/** Whether a tree holds a node of one of `types`. */
function holds(node: unknown, types: ReadonlySet<string>): boolean {
  if (Array.isArray(node)) return node.some((child) => holds(child, types));
  if (node === null || typeof node !== 'object') return false;
  if (types.has(String((node as OxcNode).type))) return true;
  return Object.values(node).some((child) => holds(child, types));
}

/** What the body of a function would not survive: it is left where it is written. */
const IN_PLACE: ReadonlySet<string> = new Set(['ThisExpression', 'MetaProperty', 'AwaitExpression', 'YieldExpression']);

/**
 * The names `body` reads from where the call stands, in order of first appearance — or `null`
 * when it cannot be a function: it does not parse as one, it writes one of those names, or it
 * reads `this`, `arguments` or `await`, which mean something else inside a function.
 */
export function receivedNames(params: readonly string[], body: string): readonly string[] | null {
  const parsed = parseSync('snippet.ts', `(function ($w, ${params.join(', ')}) {\n${body}\n});`, { lang: 'ts', sourceType: 'module' });
  if (parsed.errors.length > 0) return null;
  const program = parsed.program.body as unknown as readonly OxcNode[];
  if (holds(program, IN_PLACE)) return null;
  const free = freeReferences([program]);
  if (free.includes('arguments') || free.includes('eval')) return null;
  const written = assignedNames([program]);
  if (free.some((name) => written.has(name))) return null;
  return free.filter((name) => !GLOBALS.has(name) && !PROVIDED.has(name));
}

/**
 * The specifier of the module holding a function's `code`, as the host names it: `mappings` are
 * its anchors, in offsets of the file that compiled it.
 */
export type SnippetModule = (code: string, mappings: readonly EmitMapping[]) => string;

/** One function of the page: its parameters after `$w`, and its body. */
interface SnippetFunction {
  readonly name: string;
  readonly params: readonly string[];
  readonly body: PieceWriter;
}

/**
 * The functions of one module, each once.
 *
 * Without `module` they are declared in the module itself, over its own `$S`. With it, each one
 * is a module of its own, named by its content by whoever builds (SDD-95 §3.3), and imported.
 */
export class SnippetTable {
  readonly #byText = new Map<string, string>();
  readonly #local: SnippetFunction[] = [];
  readonly #imports: string[] = [];
  readonly #module: SnippetModule | undefined;

  constructor(module?: SnippetModule) {
    this.#module = module;
  }

  /** Whether each function is a module of its own, with its own pieces. */
  get separate(): boolean {
    return this.#module !== undefined;
  }

  /**
   * The name a function goes by in this module. `table` holds its pieces: the module's own when
   * it is declared here, one of its own when it is a module.
   */
  add(params: readonly string[], body: PieceWriter, table: StaticTable): string {
    // A module of its own carries its pieces, so two bodies are the same function only if their
    // pieces are the same too; declared here, they index the one `$S` of the module.
    const module = this.#module === undefined ? undefined : snippetModule(params, body, table);
    const key = module?.code ?? `${params.join(',')}\n${unpadded(body.toString())}`;
    const known = this.#byText.get(key);
    if (known !== undefined) return known;
    const name = `$markup${this.#byText.size}`;
    this.#byText.set(key, name);
    if (module === undefined) this.#local.push({ name, params, body });
    else this.#imports.push(`import ${name} from ${JSON.stringify(this.#module!(module.code, module.mappings))};`);
    return name;
  }

  /** The import of each function that is a module of its own. */
  imports(): readonly string[] {
    return this.#imports;
  }

  /** Each function declared in this module, after its `$S`. */
  declare(w: CodeWriter): void {
    for (const fn of this.#local) {
      w.line('');
      w.line(`function ${fn.name}(${['$w', ...fn.params].join(', ')}) {`);
      w.indent();
      w.appendWriter(fn.body);
      w.dedent();
      w.line('}');
    }
  }
}

/**
 * A function's own module: its helpers, its pieces and the function, with the mappings of its
 * body. Offsets of the source are those of the file that compiled it, as every mapping of the
 * emit; the host sends them home.
 */
function snippetModule(params: readonly string[], body: PieceWriter, table: StaticTable): { readonly code: string; readonly mappings: readonly EmitMapping[] } {
  const text = body.toString();
  const ssr = [...(table.empty ? [] : ['statics']), ...(/\bstartTag\(/u.test(text) ? ['startTag'] : [])];
  const w = new CodeWriter();
  if (ssr.length > 0) w.line(`import { ${ssr.join(', ')} } from '@fudic/ssr';`);
  const forms = ['summaryEntriesOf', 'declaredOf', 'shownOf'].filter((name) => text.includes(`${name}(`));
  if (forms.length > 0) w.line(`import { ${forms.join(', ')} } from '@fudic/forms';`);
  if (!table.empty) w.line(table.declaration());
  w.line(`export default function (${['$w', ...params].join(', ')}) {`);
  w.indent();
  w.appendWriter(body);
  w.dedent();
  w.line('}');
  const { text: code, at } = unpad(`${w.toString()}\n`);
  return { code, mappings: w.mappings().map((m) => ({ ...m, generatedOffset: at(m.generatedOffset) })) };
}
