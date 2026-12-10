import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './admin-panel.fixture';
import * as AdminPanel from './admin-panel.fud';

test('renders', async () => {
  const t = await mount(AdminPanel, { props: cases.base });
  expect(t.host).toBeInTheDocument();
});
