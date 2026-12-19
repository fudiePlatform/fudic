import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /docs/architecture', async () => {
  const page = await visit('/docs/architecture');
  expect(page.status).toBe(200);
});
