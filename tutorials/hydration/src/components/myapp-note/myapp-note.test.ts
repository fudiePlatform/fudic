import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './myapp-note.fixture';
import * as MyappNote from './myapp-note.fud';

test('renders', async () => {
  const t = await mount(MyappNote, { props: cases.base });
  expect(t.host).toBeInTheDocument();
});
