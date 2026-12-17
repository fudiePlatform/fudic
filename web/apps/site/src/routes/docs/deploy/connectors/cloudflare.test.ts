import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /docs/deploy/connectors/cloudflare', async () => {
  const page = await visit('/docs/deploy/connectors/cloudflare');
  expect(page.status).toBe(200);
});
