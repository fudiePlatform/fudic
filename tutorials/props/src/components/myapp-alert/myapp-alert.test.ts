import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './myapp-alert.fixture';
import * as MyappAlert from './myapp-alert.fud';

test('renders', async () => {
  const t = await mount(MyappAlert, { props: cases.base });
  expect(t.host).toBeInTheDocument();
});
