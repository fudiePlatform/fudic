/**
 * Hallazgo 104 — a form validated in a test, without visiting a page: `$validate({ server: true })`
 * runs a `runs remote` rule through its chain in memory, as the browser's question would, and it
 * is no longer refused for having middlewares nothing runs.
 */

import { beforeEach, expect, test } from 'vitest';
import { heldForm } from 'fudic:forms/held';

beforeEach(() => {
  heldForm.$reset();
});

test('a remote rule refuses a held alias, with its text', async () => {
  heldForm.alias.set('root');
  expect(await heldForm.$validate({ server: true })).toBe(false);
  expect(heldForm.alias.message()).toBe('That alias is held.');
});

test('a free alias passes the same question', async () => {
  heldForm.alias.set('ana');
  expect(await heldForm.$validate({ server: true })).toBe(true);
});
