/**
 * What every component of the library owes whoever uses it, checked over all of them: it has no
 * diagnostic, warnings included, and its contract is written down whole, because that contract is
 * what the editor, `/_guide` and the website show.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { parseCssRules, type CssRule } from '@fudic/compiler';
import { nodeIo, unitState } from '@fudic/history';
import { lookHashOf } from '@fudic/mcp';
import { createProjectChecker, parseFud } from '@fudic/typecheck';
import { contractOf, typedContract } from '@fudic/typecheck/contract';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replaceAll('\\', '/').replace(/\/$/u, '');
const COMPONENTS = `${ROOT}/src/components`;

const components = readdirSync(COMPONENTS).flatMap((category) =>
  readdirSync(`${COMPONENTS}/${category}`).map((tag) => ({ category, tag, file: `${COMPONENTS}/${category}/${tag}/${tag}.fud` })),
);

const STYLES = `${ROOT}/src/styles`;

const checker = createProjectChecker({ root: ROOT });

test('no component, fixture or test has a diagnostic', () => {
  const report = checker.check();
  expect([...report.problems, ...report.project].map((p) => `${'file' in p ? p.file : ''} ${p.code} ${p.message}`)).toEqual([]);
}, 60_000);

test('every category is exported', () => {
  const { exports } = JSON.parse(readFileSync(`${ROOT}/package.json`, 'utf8')) as { exports: Record<string, string> };
  for (const { category } of components) expect(exports).toHaveProperty([`./${category}/*.fud`]);
});

/** Every selector of a sheet, the ones inside `@media` and nested included. */
function selectorsOf(css: string, rules: readonly CssRule[] = parseCssRules(css).value.rules): string[] {
  return rules.flatMap((rule) => {
    if (rule.type === 'at-statement') return [];
    const own = rule.type === 'style-rule' ? [css.slice(rule.prelude.start, rule.prelude.end)] : [];
    return [...own, ...selectorsOf(css, rule.children ?? [])];
  });
}

/** `text` without its `:where(…)`, whatever is inside: none of it counts. */
function withoutWhere(text: string): string {
  const from = text.indexOf(':where(');
  if (from === -1) return text;
  let end = from + ':where('.length;
  for (let depth = 1; depth > 0 && end < text.length; end += 1) {
    if (text[end] === '(') depth += 1;
    else if (text[end] === ')') depth -= 1;
  }
  return withoutWhere(text.slice(0, from) + text.slice(end));
}

/**
 * The selectors that would win over a rule of whoever uses the library. As in the guide, what is
 * matched goes inside `:where()`, and only a state (`:hover`) or a pseudo-element stays outside.
 */
const invasive = (css: string): string[] =>
  selectorsOf(css).filter(
    (selector) => !withoutWhere(selector).split(',').every((one) => /^(::?(?!host|root)[a-z-]+(\(\))?)*$/u.test(one.trim())),
  );

test('what counts as winning over a rule of the page', () => {
  const css = (selector: string): string => `@media print { ${selector} { color: red } }`;
  for (const free of [':where(.a, b[c])', ':where(.a):hover', ':where(.a:not(.b))::after', '::slotted(:where(svg))', ':where(:host)']) {
    expect(invasive(css(free))).toEqual([]);
  }
  for (const wins of ['.a', 'svg', '[b]', '#c', ':host', ':where(.a) .b', ':where(.a), .b', '::slotted(svg)', ':host(:where(.a))']) {
    expect(invasive(css(wins))).toEqual([wins]);
  }
});

test.each(readdirSync(STYLES))('%s wins over no rule of the page', (sheet) => {
  expect(invasive(readFileSync(`${STYLES}/${sheet}`, 'utf8'))).toEqual([]);
});

describe.each(components)('$tag', ({ file }) => {
  const source = readFileSync(file, 'utf8');
  const contract = typedContract(contractOf(source, parseFud(source).document), checker.languageService(), file);

  test('says what it is, and what each prop and each event is for', () => {
    expect(contract.doc).toBeTruthy();
    expect(contract.props.filter((prop) => prop.doc === undefined).map((prop) => prop.name)).toEqual([]);
    expect(contract.events.filter((event) => event.doc === undefined).map((event) => event.name)).toEqual([]);
  });

  // Closed is closed: a change in it, in what it is made of or in how it is drawn is red here until
  // Pedro approves it again and its history says so (`fudic_record`).
  test('is as it was approved', async () => {
    const { approval, look, tests, spec, done } = await unitState(file, { ...nodeIo(ROOT), lookHash: async (path) => lookHashOf(path, ROOT, ROOT) });
    expect({ approval, look, tests: tests.state, spec: spec.state, done }).toEqual({ approval: 'valid', look: 'valid', tests: 'pass', spec: 'pass', done: true });
  });

  test('has its tests and its example beside it', () => {
    expect(existsSync(file.replace(/\.fud$/u, '.test.ts'))).toBe(true);
    expect(existsSync(file.replace(/\.fud$/u, '.example.fud'))).toBe(true);
  });
});
