import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /docs/deploy', async () => {
  const page = await visit('/docs/deploy');
  expect(page.status).toBe(200);
});
