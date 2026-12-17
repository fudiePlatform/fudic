import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/forms/files', async () => {
  const page = await visit('/en/docs/forms/files');
  expect(page.status).toBe(200);
});
