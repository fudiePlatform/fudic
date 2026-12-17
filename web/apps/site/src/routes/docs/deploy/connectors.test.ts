import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/deploy/connectors', async () => {
  const page = await visit('/en/docs/deploy/connectors');
  expect(page.status).toBe(200);
});
