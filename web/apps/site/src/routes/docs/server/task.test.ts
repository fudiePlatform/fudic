import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/server/task', async () => {
  const page = await visit('/en/docs/server/task');
  expect(page.status).toBe(200);
});
