import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /global-styles, opening with its level and its objectives', async () => {
  const page = await visit('/es/global-styles');
  expect(page.status).toBe(200);
  expect(page.getByRole('heading', { level: 1 })).toHaveTextContent('Tema global y hojas compartidas');
  expect(page.getByRole('heading', { name: 'Objetivos' })).toBeInTheDocument();
});

test('the menu marks it as the current tutorial', async () => {
  const page = await visit('/es/global-styles');
  expect(page.getByRole('link', { current: 'page' })).toHaveAttribute('href', '/tutorials/es/global-styles');
});
