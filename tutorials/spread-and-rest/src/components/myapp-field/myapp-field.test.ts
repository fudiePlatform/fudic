import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './myapp-field.fixture';
import * as MyappField from './myapp-field.fud';

test('renders', async () => {
  const t = await mount(MyappField, { props: cases.base });
  expect(t.host).toBeInTheDocument();
});
