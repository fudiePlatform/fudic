import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './myapp-later.fixture';
import * as MyappLater from './myapp-later.fud';

test('renders', async () => {
  const t = await mount(MyappLater, { props: cases.base });
  expect(t.host).toBeInTheDocument();
});
