import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools', async () => {
  const page = await visit('/en/tools');
  expect(page.status).toBe(200);
});
