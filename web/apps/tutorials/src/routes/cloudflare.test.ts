import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /cloudflare', async () => {
  const page = await visit('/cloudflare');
  expect(page.status).toBe(200);
});
