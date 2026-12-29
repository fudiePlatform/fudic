import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './fud-fieldset.fixture';
import * as FudFieldset from './fud-fieldset.fud';

test('what it says of the group follows the page', async () => {
  const t = await mount(FudFieldset, { via: 'client', props: cases.plain });
  expect(t.query('#said')).toHaveTextContent('');
  await t.props(cases.error);
  expect(t.query('#said')).toHaveTextContent('We do not go there yet.');
});
