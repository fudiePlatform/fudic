import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/conversation', async () => {
  const page = await visit('/en/conversation');
  expect(page.status).toBe(200);
});
