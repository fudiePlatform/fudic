import { expect, test } from 'vitest';
import { mount, shadowOf } from '@fudic/testing';
import { control, form, required } from '@fudic/forms/contract';
import cases from './fud-textarea.fixture';
import * as FudTextarea from './fud-textarea.fud';

/** A required field, in the form a control always lives in. */
const field = () => form({ message: control('', [required]) }).message;

test('a label of the page reaches the field through the host', async () => {
  const t = await mount(FudTextarea, { via: 'client', props: cases.bare });
  expect(shadowOf(t.host)).toMatchObject({ delegatesFocus: true, referenceTarget: 'field' });
  expect(t.query('label')).toBeNull();
});

test('with a control, what is typed reaches its form, with its lines', async () => {
  const ctrl = field();
  const t = await mount(FudTextarea, { via: 'client', props: { ...cases.base, ctrl } });
  await t.type(t.getByRole('textbox', { name: 'Message' }), 'One{Enter}Two');
  expect(ctrl()).toBe('One\nTwo');
});

test('with a control, its form says what is wrong with it', async () => {
  const t = await mount(FudTextarea, { via: 'client', props: { ...cases.base, ctrl: field() } });
  const input = t.getByRole('textbox', { name: 'Message' });
  expect(input).not.toHaveAttribute('aria-invalid');
  await t.type(input, 'a');
  await t.clear(input);
  await t.blur(input);
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(t.query('#wrong')).not.toBeEmptyDOMElement();
});

test('the server writes what it starts with as its text, and its rows', async () => {
  const t = await mount(FudTextarea, { props: { ...cases.value, value: 'One\nTwo' } });
  expect(t.query('textarea')).toHaveValue('One\nTwo');
  expect(t.query('textarea')).toHaveAttribute('rows', '3');
});

test('a required field says it to who sees it, and once to who hears it', async () => {
  const t = await mount(FudTextarea, { props: cases.required });
  expect(t.query('.required')).toHaveAttribute('aria-hidden', 'true');
  expect(t.query('textarea')).toBeRequired();
});
