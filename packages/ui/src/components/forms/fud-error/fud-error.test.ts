import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './fud-error.fixture';
import * as FudError from './fud-error.fud';

test('its message is its content, so a field of the page can point at it', async () => {
  const t = await mount(FudError, { props: cases.text });
  expect(t.host).toHaveTextContent('Write your email.');
  expect(t.query('slot')).not.toBeNull();
});
