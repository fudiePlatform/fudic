import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /docs/architecture/hydration', async () => {
  const page = await visit('/docs/architecture/hydration');
  expect(page.status).toBe(200);
});
