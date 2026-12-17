import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/configuration/generated', async () => {
  const page = await visit('/en/docs/configuration/generated');
  expect(page.status).toBe(200);
});
