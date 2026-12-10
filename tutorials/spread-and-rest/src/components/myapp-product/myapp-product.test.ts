import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './myapp-product.fixture';
import * as MyappProduct from './myapp-product.fud';

test('renders', async () => {
  const t = await mount(MyappProduct, { props: cases.base });
  expect(t.host).toBeInTheDocument();
});
