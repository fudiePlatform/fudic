import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /docs/deploy/connectors', async () => {
  const page = await visit('/docs/deploy/connectors');
  expect(page.status).toBe(200);
});
