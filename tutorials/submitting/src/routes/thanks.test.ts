import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /thanks', async () => {
  const page = await visit('/thanks');
  expect(page.status).toBe(200);
});
