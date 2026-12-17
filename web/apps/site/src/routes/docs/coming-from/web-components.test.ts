import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/coming-from/web-components', async () => {
  const page = await visit('/en/docs/coming-from/web-components');
  expect(page.status).toBe(200);
});
