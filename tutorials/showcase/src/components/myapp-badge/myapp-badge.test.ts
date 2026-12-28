import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import * as MyappBadge from './myapp-badge.fud';
import cases from './myapp-badge.fixture';

test('renders', async () => {
  const t = await mount(MyappBadge, { props: cases.base });
  expect(t.host).toBeInTheDocument();
});
