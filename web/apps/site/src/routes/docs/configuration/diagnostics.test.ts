import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/configuration/diagnostics', async () => {
  const page = await visit('/en/docs/configuration/diagnostics');
  expect(page.status).toBe(200);
});
