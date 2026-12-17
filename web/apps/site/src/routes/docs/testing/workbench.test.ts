import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/testing/workbench', async () => {
  const page = await visit('/en/docs/testing/workbench');
  expect(page.status).toBe(200);
});
