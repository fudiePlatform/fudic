import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/connect/chat', async () => {
  const page = await visit('/en/connect/chat');
  expect(page.status).toBe(200);
});
