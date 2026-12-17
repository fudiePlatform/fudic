import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/spec', async () => {
  const page = await visit('/en/docs/cli/spec');
  expect(page.status).toBe(200);
});
