/**
 * SDD-94 criterion 8: /docs/reference/deploy documents every export of the main entry of
 * @fudic/deploy, each under an `<h3 id>` of its name in kebab-case, and nothing the package does
 * not export. The exports are read from the package's own source, so a new one without its section,
 * or a section left after its export goes, fails here.
 */

import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

const INDEX = new URL('../../../../../../../packages/deploy/src/index.ts', import.meta.url);

/** Every name `export { … }` and `export type { … }` give in the entry, values and types apart. */
function exportsOf(source: string): { values: string[]; types: string[] } {
  const values: string[] = [];
  const types: string[] = [];
  for (const [, typeOnly, list] of source.matchAll(/export\s+(type\s+)?\{([^}]*)\}/gu)) {
    for (const raw of list!.split(',')) {
      const entry = raw.trim();
      if (entry === '') continue;
      const isType = typeOnly !== undefined || entry.startsWith('type ');
      const name = entry.replace(/^type\s+/u, '').split(/\s+as\s+/u).at(-1)!;
      (isType ? types : values).push(name);
    }
  }
  return { values, types };
}

/** `parseJsonc` → `parse-jsonc`, `DeployIo` → `deploy-io`, `CONTRACT` → `contract`. */
const kebab = (name: string): string =>
  (/^[A-Z_]+$/u.test(name) ? name.toLowerCase() : name.replace(/([a-z0-9])([A-Z])/gu, '$1-$2').toLowerCase()).replaceAll('_', '-');

/** The id of each export's section: a type named as a value is `<name>-type` (`HeaderPlan` beside `headerPlan`). */
function expectedIds(): string[] {
  const { values, types } = exportsOf(readFileSync(INDEX, 'utf8'));
  const taken = new Set(values.map(kebab));
  return [...taken, ...types.map((name) => (taken.has(kebab(name)) ? `${kebab(name)}-type` : kebab(name)))].sort();
}

test('answers /en/docs/reference/deploy', async () => {
  const page = await visit('/en/docs/reference/deploy');
  expect(page.status).toBe(200);
});

test('reads the exports of the entry, values and types', () => {
  const { values, types } = exportsOf(readFileSync(INDEX, 'utf8'));
  expect(values).toContain('CONTRACT');
  expect(values).toContain('headerPlan');
  expect(types).toContain('Connector');
  expect(types).toContain('HeaderPlan');
  // What only fudic uses lives in /host, and is not documented.
  expect([...values, ...types]).not.toContain('connectorFor');
  expect(expectedIds()).toContain('header-plan-type');
});

test('criterion 8: a section for every export of @fudic/deploy, and none for what it does not export', async () => {
  const page = await visit('/en/docs/reference/deploy');
  const ids = [...page.document.querySelectorAll('h3[id]')].map((h3) => h3.id).sort();
  expect(ids).toEqual(expectedIds());
});
