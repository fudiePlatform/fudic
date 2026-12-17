import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/accept', async () => {
  const page = await visit('/en/docs/cli/accept');
  expect(page.status).toBe(200);
});
