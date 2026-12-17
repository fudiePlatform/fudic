import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/architecture/hydration', async () => {
  const page = await visit('/en/docs/architecture/hydration');
  expect(page.status).toBe(200);
});
