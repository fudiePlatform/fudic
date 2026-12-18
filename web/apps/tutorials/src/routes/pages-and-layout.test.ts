import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /pages-and-layout, opening with its level and its objectives', async () => {
  const page = await visit('/es/pages-and-layout');
  expect(page.status).toBe(200);
  expect(page.getByRole('heading', { level: 1 })).toHaveTextContent('Páginas y un layout');
  expect(page.getByRole('heading', { name: 'Objetivos' })).toBeInTheDocument();
});

test('the menu marks it as the current tutorial', async () => {
  const page = await visit('/es/pages-and-layout');
  expect(page.getByRole('link', { current: 'page' })).toHaveAttribute('href', '/tutorials/es/pages-and-layout');
});
