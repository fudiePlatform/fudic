import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/cli/translate', async () => {
  const page = await visit('/en/docs/cli/translate');
  expect(page.status).toBe(200);
});
