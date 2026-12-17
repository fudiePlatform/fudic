import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/deploy', async () => {
  const page = await visit('/en/docs/cli/deploy');
  expect(page.status).toBe(200);
});
