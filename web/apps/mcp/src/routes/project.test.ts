import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /en/project', async () => {
  const page = await visit('/en/project');
  expect(page.status).toBe(200);
});
