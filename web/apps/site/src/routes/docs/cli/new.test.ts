import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/new', async () => {
  const page = await visit('/en/docs/cli/new');
  expect(page.status).toBe(200);
});
