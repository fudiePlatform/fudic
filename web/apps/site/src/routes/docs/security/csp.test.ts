import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/security/csp', async () => {
  const page = await visit('/en/docs/security/csp');
  expect(page.status).toBe(200);
});
