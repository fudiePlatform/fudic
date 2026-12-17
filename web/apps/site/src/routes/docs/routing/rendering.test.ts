import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/routing/rendering', async () => {
  const page = await visit('/en/docs/routing/rendering');
  expect(page.status).toBe(200);
});
