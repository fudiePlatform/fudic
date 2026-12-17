import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/tools/spec-run', async () => {
  const page = await visit('/en/tools/spec-run');
  expect(page.status).toBe(200);
});
