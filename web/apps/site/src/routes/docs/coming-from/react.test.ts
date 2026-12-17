import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/coming-from/react', async () => {
  const page = await visit('/en/docs/coming-from/react');
  expect(page.status).toBe(200);
});
