import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/reference/http', async () => {
  const page = await visit('/en/docs/reference/http');
  expect(page.status).toBe(200);
});
