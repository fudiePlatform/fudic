import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './myapp-width.fixture';
import * as MyappWidth from './myapp-width.fud';

test('renders', async () => {
  const t = await mount(MyappWidth, { props: cases.base });
  expect(t.host).toBeInTheDocument();
});
