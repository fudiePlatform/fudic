import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /docs/architecture/server', async () => {
  const page = await visit('/docs/architecture/server');
  expect(page.status).toBe(200);
});
