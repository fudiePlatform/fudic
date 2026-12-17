import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/security/headers', async () => {
  const page = await visit('/en/docs/security/headers');
  expect(page.status).toBe(200);
});
