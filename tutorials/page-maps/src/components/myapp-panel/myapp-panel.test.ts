import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import * as MyappPanel from './myapp-panel.fud';

test('renders', async () => {
  const t = await mount(MyappPanel, { props: { label: 'Visits today', start: 100 } });
  expect(t.host).toBeInTheDocument();
});
