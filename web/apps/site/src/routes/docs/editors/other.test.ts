import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/editors/other', async () => {
  const page = await visit('/en/docs/editors/other');
  expect(page.status).toBe(200);
});
