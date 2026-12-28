/**
 * What every component of the library owes whoever uses it, checked over all of them: it has no
 * diagnostic, warnings included, and its contract is written down whole, because that contract is
 * what the editor, `/_guide` and the website show.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { createProjectChecker, parseFud } from '@fudic/typecheck';
import { contractOf, typedContract } from '@fudic/typecheck/contract';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replaceAll('\\', '/').replace(/\/$/u, '');
const COMPONENTS = `${ROOT}/src/components`;

const components = readdirSync(COMPONENTS).flatMap((category) =>
  readdirSync(`${COMPONENTS}/${category}`).map((tag) => ({ category, tag, file: `${COMPONENTS}/${category}/${tag}/${tag}.fud` })),
);

const checker = createProjectChecker({ root: ROOT });

test('no component, fixture or test has a diagnostic', () => {
  const report = checker.check();
  expect([...report.problems, ...report.project].map((p) => `${'file' in p ? p.file : ''} ${p.code} ${p.message}`)).toEqual([]);
}, 60_000);

test('every category is exported', () => {
  const { exports } = JSON.parse(readFileSync(`${ROOT}/package.json`, 'utf8')) as { exports: Record<string, string> };
  for (const { category } of components) expect(exports).toHaveProperty([`./${category}/*.fud`]);
});

describe.each(components)('$tag', ({ file }) => {
  const source = readFileSync(file, 'utf8');
  const contract = typedContract(contractOf(source, parseFud(source).document), checker.languageService(), file);

  test('says what it is, and what each prop and each event is for', () => {
    expect(contract.doc).toBeTruthy();
    expect(contract.props.filter((prop) => prop.doc === undefined).map((prop) => prop.name)).toEqual([]);
    expect(contract.events.filter((event) => event.doc === undefined).map((event) => event.name)).toEqual([]);
  });

  test('has its tests and its example beside it', () => {
    expect(existsSync(file.replace(/\.fud$/u, '.test.ts'))).toBe(true);
    expect(existsSync(file.replace(/\.fud$/u, '.example.fud'))).toBe(true);
  });
});
