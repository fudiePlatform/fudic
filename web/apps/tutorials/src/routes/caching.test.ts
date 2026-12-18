import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /caching, opening with its level and its objectives', async () => {
  const page = await visit('/es/caching');
  expect(page.status).toBe(200);
  expect(page.getByRole('heading', { level: 1 })).toHaveTextContent('Caché HTTP de páginas y assets');
  expect(page.getByRole('heading', { name: 'Objetivos' })).toBeInTheDocument();
});

test('the menu marks it as the current tutorial', async () => {
  const page = await visit('/es/caching');
  expect(page.getByRole('link', { current: 'page' })).toHaveAttribute('href', '/tutorials/es/caching');
});
