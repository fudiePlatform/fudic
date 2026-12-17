import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/architecture', async () => {
  const page = await visit('/en/docs/architecture');
  expect(page.status).toBe(200);
});
