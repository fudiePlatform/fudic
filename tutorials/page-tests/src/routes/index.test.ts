import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /', async () => {
  const page = await visit('/');
  expect(page.status).toBe(200);
});

test('answers 404 to a page that does not exist', async () => {
  const page = await visit('/nope');
  expect(page.status).toBe(404);
  expect(page.getByRole('heading', { level: 1 })).toHaveTextContent('404');
});
