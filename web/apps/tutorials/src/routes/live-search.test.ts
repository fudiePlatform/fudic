import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /live-search, opening with its level and its objectives', async () => {
  const page = await visit('/es/live-search');
  expect(page.status).toBe(200);
  expect(page.getByRole('heading', { level: 1 })).toHaveTextContent('Una búsqueda que sigue a un signal');
  expect(page.getByRole('heading', { name: 'Objetivos' })).toBeInTheDocument();
});

test('the menu marks it as the current tutorial', async () => {
  const page = await visit('/es/live-search');
  expect(page.getByRole('link', { current: 'page' })).toHaveAttribute('href', '/tutorials/es/live-search');
});
