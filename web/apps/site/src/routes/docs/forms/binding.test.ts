import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/forms/binding', async () => {
  const page = await visit('/en/docs/forms/binding');
  expect(page.status).toBe(200);
});
