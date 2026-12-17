import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/', async () => {
  const page = await visit('/en/');
  expect(page.status).toBe(200);
});
