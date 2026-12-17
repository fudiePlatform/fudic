import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/server/session', async () => {
  const page = await visit('/en/docs/server/session');
  expect(page.status).toBe(200);
});
