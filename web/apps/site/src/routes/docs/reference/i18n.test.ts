import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/reference/i18n', async () => {
  const page = await visit('/en/docs/reference/i18n');
  expect(page.status).toBe(200);
});
