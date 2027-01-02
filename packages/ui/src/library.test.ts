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

/**
 * The selectors Safari does not draw again: under `:where(x:has(y) z)`, only if `y` is a child of `x`, written
 * `:has(> y)`. With any other, what changes while the page is open keeps the style it had.
 */
const staleInSafari = (css: string): string[] =>
  selectorsOf(css).filter((selector) => /:has\((?!\s*>)(?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)[^\s,)]*\s+[^\s,]/u.test(selector));

test('what counts as not drawn again in Safari', () => {
  const css = (selector: string): string => `${selector} { color: red }`;
  for (const drawn of [':where(.a:has(> b) .c)', ':where(.a:has(> b:not(:empty)) > .c)', ':where(.a:has(:is(b, c):disabled))']) {
    expect(staleInSafari(css(drawn))).toEqual([]);
  }
  for (const stale of [':where(.a:has(:disabled) b)', ':where(.a:has(b:not(:empty)) .c)', ':where(.a:has(:is(b, c)) > d)']) {
    expect(staleInSafari(css(stale))).toEqual([stale]);
  }
});

test.each(readdirSync(STYLES))('%s is drawn again in Safari when something changes', (sheet) => {
  expect(staleInSafari(readFileSync(`${STYLES}/${sheet}`, 'utf8'))).toEqual([]);
});

const read = ({ file }: { readonly file: string }) => {
  const source = readFileSync(file, 'utf8');
  return { source, contract: contractOf(source, parseFud(source).document) };
};

/** Its markup: its own tag on, without the tags its comments name. */
const markupOf = (one: (typeof components)[number]): string => read(one).source.split(new RegExp(`^<${one.tag}[ >]`, 'mu')).at(-1)!;

/** What the parts of each component are called, by its tag. */
const partsOf = new Map(components.map((one) => [one.tag, read(one).contract.parts]));

// Whoever uses the library changes any part of it with `::part()`. A component inside another is
// behind two shadow roots, and only `exportparts` lets a rule of the page reach it.
test.each(components)('$tag hands on every part of what it has inside', (one) => {
  const closed = [...markupOf(one).matchAll(/<(fud-[\w-]+)(\s[^>]*)?>/gu)].flatMap(([, tag, attributes = '']) => {
    const handed = /exportparts="([^"]*)"/u.exec(attributes)?.[1]?.split(',').map((pair) => pair.split(':')[0]!.trim()) ?? [];
    return (partsOf.get(tag!) ?? []).filter((part) => tag !== one.tag && !handed.includes(part)).map((part) => `${tag}::part(${part})`);
  });
  expect(closed).toEqual([]);
});

// Learn one field and you know them all: what is the same in each of them has the same name.
const fields = components.filter((one) => /^\s*formassociated$/mu.test(read(one).source));

test('the fields are found', () => {
  expect(fields.map(({ tag }) => tag)).toEqual(expect.arrayContaining(['fud-switch', 'fud-text-field']));
});

test.each(fields)('$tag is used and styled as every other field', (one) => {
  const { source, contract } = read(one);
  // A browser lets nobody fill in a field of files: it has no value to start with.
  const value = one.tag === 'fud-file' ? [] : ['value'];
  expect(contract.props.map(({ name }) => name)).toEqual(expect.arrayContaining(['ctrl', 'label', ...value, 'help', 'error', 'disabled']));
  expect(contract.parts).toEqual(expect.arrayContaining(['label', 'help', 'error']));
  expect(source).toMatch(/shadowrootadoptedstylesheets="[^"]*\bfield\b[^"]*"/u);
  expect(source).toContain('aria-describedby="help said"');
  // Its form is the business of `@fudic/forms`, and a field that runs something on load is
  // downloaded before anybody touches it.
  // What the page finds wrong is said where the rest is: one element, and not two.
  expect(source).toMatch(/<fud-error[^>]* error=@ctrl>@error<\/fud-error>/u);
  expect(source.match(/<fud-error\b/gu)).toHaveLength(1);
  expect(source).not.toMatch(/\b(on[A-Z]\w+|beforeHydrate|afterHydrate|effect)\(/u);
});

/** Whether Pedro has ever closed it. */
function closed(file: string): boolean {
  const log = file.replace(/\.fud$/u, '.fudlog');
  return existsSync(log) && / done\s*$/mu.test(readFileSync(log, 'utf8'));
}

describe.each(components)('$tag', ({ file }) => {
  const source = readFileSync(file, 'utf8');
  const contract = typedContract(contractOf(source, parseFud(source).document), checker.languageService(), file);

  test('says what it is, and what each prop and each event is for', () => {
    expect(contract.doc).toBeTruthy();
    expect(contract.props.filter((prop) => prop.doc === undefined).map((prop) => prop.name)).toEqual([]);
    expect(contract.events.filter((event) => event.doc === undefined).map((event) => event.name)).toEqual([]);
  });

  // Closed is closed: a change in it, in what it is made of or in how it is drawn is red here until
  // Pedro reopens it, and his lock is on it again (`fudic_record`). One that was never closed is
  // still being made.
  test.runIf(closed(file))('is as it was approved', async () => {
    const { approval, look, tests, spec, done, locked } = await unitState(file, { ...nodeIo(ROOT), lookHash: async (path) => lookHashOf(path, ROOT, ROOT) });
    expect({ approval, look, tests: tests.state, spec: spec.state, done, locked }).toEqual({ approval: 'valid', look: 'valid', tests: 'pass', spec: 'pass', done: true, locked: 'valid' });
  });

  test('has its tests and its example beside it', () => {
    expect(existsSync(file.replace(/\.fud$/u, '.test.ts'))).toBe(true);
    expect(existsSync(file.replace(/\.fud$/u, '.example.fud'))).toBe(true);
  });
});
