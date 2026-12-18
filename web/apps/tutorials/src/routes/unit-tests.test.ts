import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test('answers /unit-tests, opening with its level and its objectives', async () => {
  const page = await visit('/es/unit-tests');
  expect(page.status).toBe(200);
  expect(page.getByRole('heading', { level: 1 })).toHaveTextContent('Probar un componente');
  expect(page.getByRole('heading', { name: 'Objetivos' })).toBeInTheDocument();
});

test('the menu marks it as the current tutorial', async () => {
  const page = await visit('/es/unit-tests');
  expect(page.getByRole('link', { current: 'page' })).toHaveAttribute('href', '/tutorials/es/unit-tests');
});
