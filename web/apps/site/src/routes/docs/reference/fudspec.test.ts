import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/reference/fudspec', async () => {
  const page = await visit('/en/docs/reference/fudspec');
  expect(page.status).toBe(200);
});
