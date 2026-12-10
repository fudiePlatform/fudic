import { expect, test } from 'vitest';
import { signal } from '@fudic/core';
import { mount } from '@fudic/testing';
import * as MyappDisplay from './myapp-display.fud';

test('renders', async () => {
  const t = await mount(MyappDisplay, { props: { value: signal(2) }, via: 'client' });
  expect(t.host).toBeInTheDocument();
});
