import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/terms/anatomy', async () => {
  const page = await visit('/en/docs/terms/anatomy');
  expect(page.status).toBe(200);
});
