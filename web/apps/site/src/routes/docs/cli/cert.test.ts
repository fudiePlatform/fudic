import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/cert', async () => {
  const page = await visit('/en/docs/cli/cert');
  expect(page.status).toBe(200);
});
