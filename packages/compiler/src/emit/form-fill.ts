/**
 * The statement that fills a form with what the server brought: `personForm.$set(data.person)`,
 * or `$patch`, at the top level of the `@code`.
 *
 * It is the one statement of a `@code` that runs to paint although no markup reads it: without
 * it the page arrives with its form empty. It is told by what it is given. What comes from `data`
 * or from a prop is the server's to write; anything else — a draft of `localStorage` — is an
 * ordinary statement of the browser, as it always was.
 */

import type { OxcNode } from '../oxc/index.js';
import { freeReferences, topLevelBindings } from './scope.js';

export interface FormFill {
  /** The name of the form in this file. */
  readonly local: string;
  /** The form's own name, one per project: `personForm`. The two differ when it is imported `as`. */
  readonly name: string;
  /** `$patch`: a field it does not bring keeps its value. */
  readonly partial: boolean;
  readonly value: OxcNode;
  /** The `personForm` of the call. */
  readonly form: OxcNode;
}

/** What starts the specifier of a `.fudapi`, where every form is declared. */
export const API_IMPORT = 'fudic:';

const node = (from: OxcNode, key: string): OxcNode => from[key] as OxcNode;
const list = (from: OxcNode, key: string): readonly OxcNode[] => from[key] as readonly OxcNode[];
const text = (from: OxcNode): string => String(from['name']);

/** The fills of a `@code`, by their statement. */
export function formFills(statements: readonly OxcNode[]): ReadonlyMap<OxcNode, FormFill> {
  const out = new Map<OxcNode, FormFill>();
  for (const stmt of statements) {
    const fill = fillOf(stmt, statements);
    if (fill !== undefined) out.set(stmt, fill);
  }
  return out;
}

function fillOf(stmt: OxcNode, statements: readonly OxcNode[]): FormFill | undefined {
  const call = stmt.type === 'ExpressionStatement' ? node(stmt, 'expression') : undefined;
  if (call?.type !== 'CallExpression') return undefined;
  const callee = node(call, 'callee');
  const args = list(call, 'arguments');
  if (callee.type !== 'MemberExpression' || callee['computed'] === true || args.length !== 1 || args[0]!.type === 'SpreadElement') return undefined;
  const form = node(callee, 'object');
  const method = text(node(callee, 'property'));
  if (form.type !== 'Identifier' || (method !== '$set' && method !== '$patch')) return undefined;
  const name = formName(text(form), statements);
  if (name === undefined || !fromServer(args[0]!, statements)) return undefined;
  return { local: text(form), name, partial: method === '$patch', value: args[0]!, form };
}

/**
 * The name `local` has in the project: its own when the file declares it nowhere — a linked
 * `.fudapi` gives it — or the one it is imported by. `undefined` for a name of the author's.
 */
function formName(local: string, statements: readonly OxcNode[]): string | undefined {
  for (const stmt of statements) {
    if (stmt.type !== 'ImportDeclaration') continue;
    const specifier = list(stmt, 'specifiers').find((s) => text(node(s, 'local')) === local);
    if (specifier === undefined) continue;
    const named = specifier.type === 'ImportSpecifier' && String(node(stmt, 'source')['value']).startsWith(API_IMPORT);
    return named ? text(node(specifier, 'imported')) : undefined;
  }
  return topLevelBindings(statements).includes(local) ? undefined : local;
}

/** Whether a value reads `data` or a prop, through the `const`s of the file. */
function fromServer(value: OxcNode, statements: readonly OxcNode[]): boolean {
  const declarators = statements.flatMap((s) => (s.type === 'VariableDeclaration' ? list(s, 'declarations').map((d) => ({ names: topLevelBindings([{ ...s, declarations: [d] }]), init: d['init'] as OxcNode | null })) : []));
  const seen = new Set<string>();
  const pending = [...freeReferences([value])];
  while (pending.length > 0) {
    const name = pending.pop()!;
    if (seen.has(name)) continue;
    seen.add(name);
    const declared = declarators.find((d) => d.names.includes(name));
    if (declared === undefined) {
      if (name === 'data') return true;
      continue;
    }
    if (declared.init === null) continue;
    if (isProps(declared.init)) return true;
    pending.push(...freeReferences([declared.init]));
  }
  return false;
}

function isProps(init: OxcNode): boolean {
  if (init.type !== 'CallExpression') return false;
  const callee = node(init, 'callee');
  return callee.type === 'Identifier' && text(callee) === 'props';
}
