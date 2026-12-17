import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /docs/deploy/connectors/write, the menu marking it', async () => {
  const page = await visit('/docs/deploy/connectors/write');
  expect(page.status).toBe(200);
  expect(page.getByRole('heading', { level: 1 })).toHaveTextContent('Escribir un conector');
  expect(page.getByRole('link', { current: 'page' })).toHaveAttribute('href', '/docs/deploy/connectors/write');
});
