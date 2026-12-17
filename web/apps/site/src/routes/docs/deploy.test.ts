import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/deploy', async () => {
  const page = await visit('/en/docs/deploy');
  expect(page.status).toBe(200);
});
