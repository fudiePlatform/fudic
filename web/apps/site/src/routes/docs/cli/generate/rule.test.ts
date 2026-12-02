import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /docs/cli/generate/rule', async () => {
  const page = await visit('/docs/cli/generate/rule');
  expect(page.status).toBe(200);
});
