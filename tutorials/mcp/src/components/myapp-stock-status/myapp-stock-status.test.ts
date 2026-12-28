import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import fixtures from './myapp-stock-status.fixture';
import * as MyappStockStatus from './myapp-stock-status.fud';

test('in stock shows "In stock"', async () => {
  const t = await mount(MyappStockStatus, { props: fixtures.inStock });
  expect(t.root.textContent?.trim()).toBe('In stock');
});

test('out of stock shows "Out of stock"', async () => {
  const t = await mount(MyappStockStatus, { props: fixtures.outOfStock });
  expect(t.root.textContent?.trim()).toBe('Out of stock');
});
