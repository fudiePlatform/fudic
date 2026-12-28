/**
 * What the `@code` of a file says about icons: which of its props are of type `Icon`, what they
 * default to, and the constant objects a value may be chosen from.
 *
 * Read off the statements Oxc already parsed, with no type resolved: a prop is an icon when its
 * type is written `Icon`, alone or in a union, or through an alias of the same file. A file that
 * declares or imports an `Icon` of its own is talking of something else.
 */

import type { OxcNode } from '../oxc/index.js';
import { child, children, field, nameOf, unwrap } from '../semantic/view-ast.js';

/** The global type of the names of the project's icons. */
export const ICON_TYPE = 'Icon';

/** One prop of type `Icon`. */
export interface IconProp {
  readonly name: string;
  /** The rest binding that gathers it, when the pattern does not name it. */
  readonly rest?: string;
}

export interface IconFacts {
  readonly props: readonly IconProp[];
  /** The default of a prop, by its name: only of the ones above. */
  readonly defaults: ReadonlyMap<string, OxcNode>;
  /** The top-level `const` of the file whose value is an object literal, by name. */
  readonly objects: ReadonlyMap<string, OxcNode>;
}

/** The facts of one file; `props` as the extraction read them, `text` the source of a node. */
export function iconFacts(
  statements: readonly OxcNode[],
  props: readonly { readonly name: string; readonly type?: string; readonly rest?: string }[],
  text: (node: OxcNode) => string,
): IconFacts {
  const objects = new Map<string, OxcNode>();
  const aliases = new Map<string, string>();
  const patterns: OxcNode[] = [];
  for (const statement of statements) {
    if (statement.type === 'ImportDeclaration') {
      for (const specifier of children(statement, 'specifiers')) aliases.set(nameOf(child(specifier, 'local')!), '');
      continue;
    }
    if (statement.type === 'VariableDeclaration') {
      for (const declarator of children(statement, 'declarations')) {
        const id = child(declarator, 'id')!;
        const init = child(declarator, 'init');
        if (id.type === 'ObjectPattern') patterns.push(id);
        if (id.type !== 'Identifier' || init === undefined || field(statement, 'kind') !== 'const') continue;
        const value = unwrap(init);
        if (value.type === 'ObjectExpression') objects.set(nameOf(id), value);
      }
      continue;
    }
    const id = child(statement, 'id');
    if (id === undefined) continue;
    // A type of this file: what an alias stands for; an interface, a class or an enum is no icon.
    aliases.set(nameOf(id), statement.type === 'TSTypeAliasDeclaration' ? text(child(statement, 'typeAnnotation')!) : '');
  }

  const icons = props.filter((prop) => prop.type !== undefined && isIcon(prop.type, aliases));
  const names = new Set(icons.map((prop) => prop.name));
  const defaults = new Map<string, OxcNode>();
  for (const property of patterns.flatMap((pattern) => children(pattern, 'properties'))) {
    const key = child(property, 'key');
    const value = child(property, 'value');
    if (key?.type !== 'Identifier' || value?.type !== 'AssignmentPattern' || !names.has(nameOf(key))) continue;
    defaults.set(nameOf(key), child(value, 'right')!);
  }
  return {
    props: icons.map(({ name, rest }) => ({ name, ...(rest === undefined ? {} : { rest }) })),
    defaults,
    objects,
  };
}

/** Whether a type, as written, is `Icon` or a union with it. An alias is followed once each. */
function isIcon(type: string, aliases: ReadonlyMap<string, string>, seen: ReadonlySet<string> = new Set()): boolean {
  return type.split('|').some((member) => {
    const name = member.replace(/^[\s(]+|[\s)]+$/gu, '');
    const alias = aliases.get(name);
    if (alias === undefined) return name === ICON_TYPE;
    return !seen.has(name) && isIcon(alias, aliases, new Set([...seen, name]));
  });
}
