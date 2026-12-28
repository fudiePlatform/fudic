import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './myapp-panel.fixture';
import * as MyappPanel from './myapp-panel.fud';

test('renders', async () => {
  const t = await mount(MyappPanel, { props: cases.base });
  expect(t.host).toBeInTheDocument();
});
