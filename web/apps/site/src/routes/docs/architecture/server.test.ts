import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/architecture/server', async () => {
  const page = await visit('/en/docs/architecture/server');
  expect(page.status).toBe(200);
});
