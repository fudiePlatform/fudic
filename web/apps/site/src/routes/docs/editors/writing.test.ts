import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/editors/writing', async () => {
  const page = await visit('/en/docs/editors/writing');
  expect(page.status).toBe(200);
});
