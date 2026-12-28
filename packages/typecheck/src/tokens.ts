/**
 * `@fudic/typecheck/tokens` — the style tokens a project sees.
 *
 * A token is a custom property (`--x: …`) declared in a `:host` or `:root` rule of a sheet the
 * project lists in `globalStyles` or `styles` or imports from its style guide, or that a library
 * of its chain does. `:host` is
 * how a sheet adopted into a shadow root is written; `:root`, how a page's is. A custom property
 * in any other rule is a variable local to that rule, not a token.
 *
 * An icon of the guide is one too, `--guide-icon-<name>`: a page declares the ones it uses, so no
 * sheet does, and its value here is the file it is drawn in.
 *
 * Documented the way a prop is: a `/** … *\/` right before the declaration.
 *
 * Never throws. A sheet that cannot be read or parsed is a diagnostic and a list with fewer
 * tokens, never an exception in the middle of a hover.
 */

import { CONFIG_FILE, readProjectStyles, type ConfigIo } from '@fudic/config';
import { posix } from 'node:path';
import { parseCssRules, parseImport, type CssDeclaration, type CssRule, type Span } from '@fudic/compiler';
import type { FileDiagnostic } from '@fudic/diagnostics';
import { chainIcons, dependencyChain, ICON_PROPERTY, ICONS_DIR, nodeGuideFs, type IconFs, type PackageFs } from '@fudic/resolve';
import { iconFsOf } from './icons.js';
import { toPosix } from './paths.js';

/** One token, where it is declared and what it says. */
export interface Token {
  /** `--acme-color-primary`, as written. */
  readonly name: string;
  /** `oklch(55% 0.2 260)`, as written, trimmed. */
  readonly value: string;
  /** The second segment of the name when it has three or more: `--acme-color-primary` → `color`. */
  readonly group?: string;
  /** The `/** … *\/` right before its declaration. */
  readonly doc?: string;
  /** The package that declares it, or null for the project itself. */
  readonly from: string | null;
  /** The style that holds it, by its name in fudic.json, and whether every component adopts it. */
  readonly style: { readonly name: string; readonly global: boolean };
  /** The sheet. */
  readonly path: string;
  /** The declaration, over the sheet. */
  readonly span: Span;
}

/** What `projectTokens` returns: every token, and why a sheet gave none. */
export interface ProjectTokens {
  readonly tokens: readonly Token[];
  readonly diagnostics: readonly FileDiagnostic[];
}

/**
 * What reading the tokens needs of the world: the dependency walk's port, and a way to list the
 * icons. One that lists nothing gives no icon.
 */
export type TokenIo = PackageFs & Partial<Pick<IconFs, 'svgFiles'>> & { readDirectory?(path: string): readonly string[] };

/** The selectors a token is declared under. */
const TOKEN_SELECTORS = new Set([':host', ':root']);

/**
 * The tokens a project sees: its libraries' first, in dependency order, then its own; in each
 * package, its global styles before its optional ones. A name declared twice stays twice, in
 * that order — the last one wins in CSS, and the list says the same.
 */
export function projectTokens(root: string, io: TokenIo = nodeGuideFs()): ProjectTokens {
  const project = toPosix(io.realPath(root));
  const config: ConfigIo = {
    exists: (path) => io.readFile(path) !== undefined,
    // `exists` answered first, and a file is not taken away between the two questions.
    read: (path) => io.readFile(path)!,
  };

  const tokens: Token[] = [];
  const diagnostics: FileDiagnostic[] = [];
  const chain = dependencyChain(root, io);
  for (const pkg of chain) {
    // Both sides through the same `toPosix`: the walk spells a drive letter as Windows does,
    // this package lowers it, and a project compared to itself must not come out as a library.
    const from = toPosix(pkg.root) === project ? null : pkg.name;
    const styles = readProjectStyles(pkg.root, pkg.config, config);
    // `readProjectStyles` names the file it complains about as the author reads it; across a
    // chain, `fudic.json` alone does not say whose.
    for (const diagnostic of styles.diagnostics) {
      diagnostics.push({ ...diagnostic, file: `${pkg.root}/${CONFIG_FILE}` });
    }
    const listed = new Set([...styles.global, ...styles.optional].map((sheet) => sheet.path));
    const sheets = [
      // The style guide's files first: it defines, and every page and component reads it.
      ...guideSheets(pkg.root, pkg.config.guide?.sheet, io)
        .filter((sheet) => !listed.has(sheet.path))
        .map((sheet) => ({ sheet, global: true })),
      ...styles.global.map((sheet) => ({ sheet, global: true })),
      ...styles.optional.map((sheet) => ({ sheet, global: false })),
    ];
    for (const { sheet, global } of sheets) {
      const parsed = parseCssRules(sheet.css);
      for (const diagnostic of parsed.diagnostics) diagnostics.push({ ...diagnostic, file: sheet.path });
      const style = { name: sheet.specifier, global };
      for (const declared of declarationsOf(sheet.css, parsed.value.rules)) {
        const group = groupOf(declared.name);
        tokens.push({
          name: declared.name,
          value: sheet.css.slice(declared.value.start, declared.value.end),
          ...(group === undefined ? {} : { group }),
          ...(declared.doc === undefined ? {} : { doc: declared.doc.text }),
          from,
          style,
          path: sheet.path,
          span: declared.span,
        });
      }
    }
  }
  const drawn = chainIcons(chain, io.svgFiles === undefined ? iconFsOf(io) : (io as IconFs), CONFIG_FILE).icons;
  for (const { name, path, from } of drawn.values()) {
    tokens.push({
      name: `${ICON_PROPERTY}${name}`,
      value: `${ICONS_DIR}/${name}.svg`,
      group: 'icon',
      doc: 'An icon. Draw it as a mask, in the colour of the text: `mask: var(…) center / contain no-repeat; background: currentColor`.',
      from: toPosix(from.root) === project ? null : from.name,
      style: { name: ICONS_DIR, global: true },
      path,
      span: { start: 0, end: 0 },
    });
  }
  return { tokens, diagnostics };
}

/**
 * The style guide's sheet and every file it imports directly, by relative path, each named
 * after its file: where its tokens are. One that cannot be read is not there.
 */
function guideSheets(root: string, sheet: string | undefined, io: TokenIo): readonly GuideFile[] {
  if (sheet === undefined) return [];
  const entry = posix.join(toPosix(root), sheet);
  const css = io.readFile(entry);
  if (css === undefined) return [];
  const imported = parseCssRules(css).value.rules.flatMap((rule) => {
    if (rule.type !== 'at-statement' || rule.name !== 'import') return [];
    const url = parseImport(css.slice(rule.prelude.start, rule.prelude.end))?.url;
    return url === undefined || /^(?:[a-z][a-z0-9+.-]*:|\/)/iu.test(url) ? [] : [posix.join(posix.dirname(entry), url)];
  });
  return [entry, ...imported].flatMap((path) => {
    const text = io.readFile(path);
    return text === undefined ? [] : [{ specifier: posix.basename(path, '.css'), path, css: text }];
  });
}

/** A file of the style guide, as the token reader needs it. */
interface GuideFile {
  readonly specifier: string;
  readonly path: string;
  readonly css: string;
}

/**
 * The custom properties declared directly in a `:host` or `:root` rule, also inside `@layer`.
 *
 * A rule nested in one of them has a selector of its own, so its properties are local to it.
 */
function declarationsOf(css: string, rules: readonly CssRule[]): readonly CssDeclaration[] {
  return rules.flatMap((rule) => {
    if (rule.type === 'at-block') {
      // `@layer` is a grouping at-rule, so the reader always gives its block children; only a
      // block that does not group (`@font-face`) comes without them.
      return rule.name === 'layer' ? declarationsOf(css, rule.children!) : [];
    }
    if (rule.type !== 'style-rule' || !isTokenRule(css.slice(rule.prelude.start, rule.prelude.end))) {
      return [];
    }
    return rule.declarations.filter((declaration) => declaration.name.startsWith('--'));
  });
}

/** Every selector of the list is `:host` or `:root`: `:root, :host` declares tokens for both. */
function isTokenRule(prelude: string): boolean {
  return prelude.split(',').every((selector) => TOKEN_SELECTORS.has(selector.trim()));
}

/** The second segment of a name with three or more: `--acme-color-primary` → `color`. */
function groupOf(name: string): string | undefined {
  const segments = name.slice(2).split('-');
  return segments.length >= 3 ? segments[1] : undefined;
}
