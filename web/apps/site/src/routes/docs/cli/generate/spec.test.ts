import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/generate/spec', async () => {
  const page = await visit('/en/docs/cli/generate/spec');
  expect(page.status).toBe(200);
});
