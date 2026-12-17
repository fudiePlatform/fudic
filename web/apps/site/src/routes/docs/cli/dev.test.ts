import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/dev', async () => {
  const page = await visit('/en/docs/cli/dev');
  expect(page.status).toBe(200);
});
