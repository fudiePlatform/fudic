import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/docs/forms/events', async () => {
  const page = await visit('/en/docs/forms/events');
  expect(page.status).toBe(200);
});
