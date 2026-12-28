import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import * as MyappHello from './myapp-hello.fud';

test('renders', async () => {
  const t = await mount(MyappHello);
  expect(t.host).toBeInTheDocument();
});
