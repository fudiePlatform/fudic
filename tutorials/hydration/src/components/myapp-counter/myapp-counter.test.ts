import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './myapp-counter.fixture';
import * as MyappCounter from './myapp-counter.fud';

test('renders', async () => {
  const t = await mount(MyappCounter, { props: cases.base });
  expect(t.host).toBeInTheDocument();
});
