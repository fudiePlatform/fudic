import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './myapp-notice.fixture';
import * as MyappNotice from './myapp-notice.fud';

test('renders', async () => {
  const t = await mount(MyappNotice, { props: cases.base });
  expect(t.host).toBeInTheDocument();
});
