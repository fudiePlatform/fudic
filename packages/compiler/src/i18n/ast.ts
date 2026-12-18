/**
 * The little the translation passes read of an Oxc AST: typed access, the wrappers a value is
 * seen through, the names the compiler replaces, and a generic walk.
 */

import type { OxcNode } from '../oxc/index.js';
import { patternNames } from '../oxc/pattern.js';

export function isNode(value: unknown): value is OxcNode {
  return typeof value === 'object' && value !== null && typeof (value as OxcNode).type === 'string';
}

export const child = (node: OxcNode, key: string): OxcNode | undefined => {
  const value = node[key];
  return isNode(value) ? value : undefined;
};

/** A list field of the node, holes dropped. */
export const children = (node: OxcNode, key: string): readonly OxcNode[] => {
  const value = node[key];
  return Array.isArray(value) ? value.filter(isNode) : [];
};

/** The wrappers that do not change a value: parentheses and what TypeScript erases. */
const TRANSPARENT: ReadonlySet<string> = new Set([
  'ParenthesizedExpression',
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
  'ChainExpression',
]);

export function unwrap(node: OxcNode): OxcNode {
  let current = node;
  let inner = child(current, 'expression');
  while (TRANSPARENT.has(current.type) && inner !== undefined) {
    current = inner;
    inner = child(current, 'expression');
  }
  return current;
}

/** A string `Literal`'s value, or `undefined` when `node` is not one. */
export function stringLiteral(node: OxcNode): string | undefined {
  return node.type === 'Literal' && typeof node['value'] === 'string' ? node['value'] : undefined;
}

/** The names the compiler replaces in a language's graph. */
export type I18nName = 't' | 'format' | 'locale';

/**
 * Which package each of those names is imported from: `t` translates, so it is `@fudic/i18n`'s;
 * `format` and `locale` speak of the page's language, which every app has, and live with the
 * pipes in `@fudic/core` (SDD-71 §3.4).
 */
const MODULE_OF: Readonly<Record<I18nName, string>> = {
  t: '@fudic/i18n',
  format: '@fudic/core',
  locale: '@fudic/core',
};

/**
 * Local name → which of those names it imports, read off the `import` statements among
 * `statements`. `import { t as tr }` maps `tr` to `t`. A namespace import is not followed: the
 * three names are written by name, which is what makes them extractable.
 */
export function i18nImports(statements: readonly OxcNode[]): ReadonlyMap<string, I18nName> {
  const names = new Map<string, I18nName>();
  for (const stmt of statements) {
    if (stmt.type !== 'ImportDeclaration') continue;
    const from = stringLiteral(child(stmt, 'source')!);
    for (const spec of children(stmt, 'specifiers')) {
      if (spec.type !== 'ImportSpecifier') continue;
      const imported = child(spec, 'imported')!;
      const name = String(imported.type === 'Identifier' ? imported['name'] : imported['value']);
      if (Object.hasOwn(MODULE_OF, name) && MODULE_OF[name as I18nName] === from) {
        names.set(String(child(spec, 'local')!['name']), name as I18nName);
      }
    }
  }
  return names;
}

/** The name a `.fud` may call without importing it: `@fudic/i18n`'s `t`, declared in `fudic-globals.d.ts`. */
export const IMPLICIT_T = 't';

/**
 * The names of a `.fud` the compiler replaces: those its `@code` imports, and `t` when the file
 * calls it without declaring it (finding 165). A file that declares a `t` of its own anywhere —
 * an import, a constant, a parameter, a loop's or a snippet's — keeps it, and imports fudic's if
 * it wants both: the compiler never reads the user's `t` as its own.
 */
export function fudI18nNames(
  code: readonly OxcNode[],
  scripts: readonly (OxcNode | readonly OxcNode[])[],
): ReadonlyMap<string, I18nName> {
  const names = new Map(i18nImports(code));
  if (!names.has(IMPLICIT_T) && !declares(scripts, IMPLICIT_T)) names.set(IMPLICIT_T, 't');
  return names;
}

/** Whether any of `scripts` binds `name`: an import, a declaration, a parameter, a catch. */
export function declares(scripts: readonly (OxcNode | readonly OxcNode[])[], name: string): boolean {
  let found = false;
  const check = (pattern: unknown): void => {
    if (!found && patternNames(pattern).includes(name)) found = true;
  };
  // A snippet's signature is parsed as the parameters of a function: the walk meets it as one.
  for (const script of scripts) {
    eachNode(script, (node) => {
      switch (node.type) {
        case 'ImportSpecifier':
        case 'ImportDefaultSpecifier':
        case 'ImportNamespaceSpecifier':
        case 'FunctionDeclaration':
        case 'FunctionExpression':
        case 'ClassDeclaration':
        case 'ClassExpression':
          check(child(node, node.type.startsWith('Import') ? 'local' : 'id'));
          if (node.type.startsWith('Function')) for (const param of children(node, 'params')) check(param);
          return;
        case 'ArrowFunctionExpression':
          for (const param of children(node, 'params')) check(param);
          return;
        case 'VariableDeclarator':
          check(child(node, 'id'));
          return;
        case 'CatchClause':
          check(child(node, 'param'));
          return;
        default:
          return;
      }
    });
  }
  return found;
}

/** Every node under `root`, depth first, parents before children, in source order. */
export function eachNode(root: unknown, visit: (node: OxcNode) => void): void {
  if (Array.isArray(root)) {
    for (const item of root) eachNode(item, visit);
    return;
  }
  if (!isNode(root)) return;
  visit(root);
  for (const [key, value] of Object.entries(root)) {
    if (key !== 'parent' && typeof value === 'object') eachNode(value, visit);
  }
}
