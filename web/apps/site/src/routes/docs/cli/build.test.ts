import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/build', async () => {
  const page = await visit('/en/docs/cli/build');
  expect(page.status).toBe(200);
});
