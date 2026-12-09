import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /docs/cli/cert', async () => {
  const page = await visit('/docs/cli/cert');
  expect(page.status).toBe(200);
});
