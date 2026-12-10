import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './myapp-shop.fixture';
import * as MyappShop from './myapp-shop.fud';

test('renders', async () => {
  const t = await mount(MyappShop, { props: cases.base });
  expect(t.host).toBeInTheDocument();
});
