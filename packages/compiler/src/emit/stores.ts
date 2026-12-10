/**
 * Which imported names can hold state (finding 68).
 *
 * A component that shows an imported store hydrates, and the components that import the same
 * module raise it first, as the bus does with its receivers. A helper — `formatPrice`, a
 * constant — holds nothing that changes, and a component that only shows one must stay N1. The
 * `.fud` alone cannot tell the two apart; the module can, so the graph reads it with the same io
 * it reads the `.fud` with.
 *
 * What holds no state is decided on the AST and only for what is certain: a function, and a
 * constant written as a literal. Everything else — a `signal`, a `computed`, an object, a class
 * instance, a re-export, a module that cannot be read — may, and is treated as a store.
 */

import { parseSync } from 'oxc-parser';
import type { ResolveIo } from '../types/io.js';
import { codeOf, type ImportedBinding } from './oxc-code.js';
import type { ResolvedComponent } from './resolve.js';

/** What one module exports: `false` for a name certain to hold no state. */
type Exports = (name: string) => boolean;

/** A module as the graph read it: the file it is on (what tells two imports of it apart), and its exports. */
interface Module {
  readonly key: string;
  readonly exports: Exports;
}

const ios = new WeakMap<ResolvedComponent, ResolveIo>();
const modules = new WeakMap<ResolveIo, Map<string, Module>>();
const cache = new WeakMap<ResolvedComponent, readonly string[]>();

/** Called by the graph for every component it resolves: the io its imports are read with. */
export function rememberIo(comp: ResolvedComponent, io: ResolveIo): void {
  ios.set(comp, io);
}

/**
 * The imported names of `comp` that may hold state. Without the io that resolved it — a
 * component built by hand — every import may.
 */
export function storeImports(comp: ResolvedComponent): readonly string[] {
  const cached = cache.get(comp);
  if (cached !== undefined) return cached;
  const code = codeOf(comp);
  const io = ios.get(comp);
  const out =
    io === undefined
      ? code.clientImports
      : code.clientImportSources.filter((b) => mayHoldState(io, comp.path, b)).map((b) => b.local);
  cache.set(comp, out);
  return out;
}

/**
 * The modules `comp` imports anything from that hold state, by the file each is on: whoever
 * imports one may write it, through a function as much as through the signal itself
 * (`add(name)` sets `items`). Without the io, every module, by its specifier joined by hand.
 */
export function storeModules(comp: ResolvedComponent): readonly string[] {
  const io = ios.get(comp);
  const out: string[] = [];
  for (const { from } of codeOf(comp).clientImportSources) {
    const module = io === undefined ? { key: lexicalKey(comp.path, from), exports: () => true } : moduleOf(io, comp.path, from);
    if (module.exports('*') && !out.includes(module.key)) out.push(module.key);
  }
  return out;
}

/** Where a specifier points without an io: a relative one joined to the file, any other as written. */
function lexicalKey(fromPath: string, specifier: string): string {
  if (!specifier.startsWith('.')) return specifier;
  const parts = fromPath.split('/').slice(0, -1);
  for (const segment of specifier.split('/')) {
    if (segment === '..') parts.pop();
    else if (segment !== '.') parts.push(segment);
  }
  return parts.join('/');
}

function mayHoldState(io: ResolveIo, fromPath: string, binding: ImportedBinding): boolean {
  const { exports } = moduleOf(io, fromPath, binding.from);
  // A namespace holds whatever the module exports.
  return binding.imported === '*' ? exports('*') : exports(binding.imported);
}

function moduleOf(io: ResolveIo, fromPath: string, specifier: string): Module {
  const known = modules.get(io) ?? new Map<string, Module>();
  modules.set(io, known);
  const key = `${fromPath}\u0000${specifier}`;
  let module = known.get(key);
  if (module === undefined) {
    module = readModule(io, fromPath, specifier);
    known.set(key, module);
  }
  return module;
}

/** The candidates a specifier may be on disk: as written, the `.ts` of a `.js`, and the bare forms. */
function candidates(path: string): readonly string[] {
  const base = path.replace(/\.[cm]?[jt]sx?$/u, '');
  return [path, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}/index.ts`, `${base}/index.js`];
}

function readModule(io: ResolveIo, fromPath: string, specifier: string): Module {
  let resolved: string;
  try {
    resolved = io.resolve(fromPath, specifier);
  } catch {
    return { key: specifier, exports: () => true };
  }
  for (const path of candidates(resolved)) {
    let text: string;
    try {
      text = io.read(path);
    } catch {
      continue;
    }
    return { key: path, exports: exportsIn(path, text) };
  }
  return { key: resolved, exports: () => true };
}

type Node = { readonly type: string; readonly [key: string]: unknown };

/** The stateless exports of a module's text; any other name may hold state. */
export function exportsIn(path: string, text: string): Exports {
  const body = parseSync(path, text).program.body as unknown as readonly Node[];
  const stateless = new Set<string>();
  /** Top-level declarations by name, for `export { a as b }`. */
  const declared = new Map<string, boolean>();
  let all = true;
  for (const stmt of body) {
    const decl = stmt.type === 'ExportNamedDeclaration' ? (stmt['declaration'] as Node | null) : stmt;
    if (decl !== null && decl.type === 'FunctionDeclaration') {
      // At the top of a module a function always has its name: only `export default` may omit it.
      declared.set(String((decl['id'] as Node)['name']), true);
    } else if (decl !== null && decl.type === 'VariableDeclaration') {
      for (const d of decl['declarations'] as readonly Node[]) {
        const id = d['id'] as Node;
        if (id.type === 'Identifier') declared.set(String(id['name']), statelessInit(d['init'] as Node | null, decl));
      }
    }
  }
  for (const stmt of body) {
    if (stmt.type === 'ExportNamedDeclaration' && stmt['source'] === null) {
      const decl = stmt['declaration'] as Node | null;
      if (decl === null) {
        for (const spec of stmt['specifiers'] as readonly Node[]) {
          const local = String((spec['local'] as Node)['name'] ?? (spec['local'] as Node)['value']);
          const exported = spec['exported'] as Node;
          if (declared.get(local) === true) stateless.add(String(exported['name'] ?? exported['value']));
        }
      } else {
        for (const [name, none] of declared) if (none && declares(decl, name)) stateless.add(name);
      }
    } else if (stmt.type === 'ExportDefaultDeclaration') {
      const decl = stmt['declaration'] as Node;
      if (decl.type === 'FunctionDeclaration' || decl.type === 'ArrowFunctionExpression' || decl.type === 'FunctionExpression' || literal(decl)) {
        stateless.add('default');
      }
    }
    if (isExport(stmt) && !statelessExport(stmt, stateless)) all = false;
  }
  return (name) => (name === '*' ? !all : !stateless.has(name));
}

function isExport(stmt: Node): boolean {
  return stmt.type === 'ExportNamedDeclaration' || stmt.type === 'ExportDefaultDeclaration' || stmt.type === 'ExportAllDeclaration';
}

/** Whether every name an export statement exports is stateless. */
function statelessExport(stmt: Node, stateless: ReadonlySet<string>): boolean {
  if (stmt.type === 'ExportAllDeclaration' || (stmt.type === 'ExportNamedDeclaration' && stmt['source'] !== null)) return false;
  if (stmt.type === 'ExportDefaultDeclaration') return stateless.has('default');
  const decl = stmt['declaration'] as Node | null;
  if (decl === null) {
    return (stmt['specifiers'] as readonly Node[]).every((spec) => {
      const exported = spec['exported'] as Node;
      return stateless.has(String(exported['name'] ?? exported['value']));
    });
  }
  return namesOf(decl).every((name) => stateless.has(name));
}

/** The names a declaration declares at the top level. */
function namesOf(decl: Node): readonly string[] {
  if (decl.type === 'VariableDeclaration') {
    return (decl['declarations'] as readonly Node[]).flatMap((d) => {
      const id = d['id'] as Node;
      return id.type === 'Identifier' ? [String(id['name'])] : ['\u0000pattern'];
    });
  }
  // A class, an interface, an enum: named, as everything a named export declares.
  return [String((decl['id'] as Node)['name'])];
}

function declares(decl: Node, name: string): boolean {
  return namesOf(decl).includes(name);
}

/** A function, or a `const` literal: nothing in it can change. */
function statelessInit(init: Node | null, decl: Node): boolean {
  if (init === null) return false;
  if (init.type === 'ArrowFunctionExpression' || init.type === 'FunctionExpression') return true;
  return decl['kind'] === 'const' && literal(init);
}

/** A literal, or an object or array of literals: the texts and settings a module exports. */
function literal(node: Node): boolean {
  switch (node.type) {
    case 'Literal':
      return true;
    case 'TemplateLiteral':
      return (node['expressions'] as readonly unknown[]).length === 0;
    case 'ArrayExpression':
      return (node['elements'] as readonly (Node | null)[]).every((e) => e !== null && literal(e));
    case 'ObjectExpression':
      return (node['properties'] as readonly Node[]).every(
        (p) => p.type === 'Property' && p['computed'] === false && literal(p['value'] as Node),
      );
    default:
      return false;
  }
}
