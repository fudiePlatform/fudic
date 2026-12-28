import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './myapp-likes.fixture';
import * as MyappLikes from './myapp-likes.fud';

test('renders', async () => {
  const t = await mount(MyappLikes, { props: cases.base });
  expect(t.host).toBeInTheDocument();
});
