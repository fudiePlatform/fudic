import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/files', async () => {
  const page = await visit('/en/tools/files');
  expect(page.status).toBe(200);
});
