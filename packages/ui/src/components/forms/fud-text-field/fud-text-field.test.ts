import { expect, test } from 'vitest';
import { mount, shadowOf } from '@fudic/testing';
import { control, form, required } from '@fudic/forms/contract';
import cases from './fud-text-field.fixture';
import * as FudTextField from './fud-text-field.fud';

/** A required field, in the form a control always lives in. */
const field = () => form({ email: control('', [required]) }).email;

test('a label of the page reaches the input through the host', async () => {
  const t = await mount(FudTextField, { via: 'client', props: cases.bare });
  expect(shadowOf(t.host)).toMatchObject({ delegatesFocus: true, referenceTarget: 'field' });
  expect(t.query('label')).toBeNull();
});

test('with a control, what is typed reaches its form', async () => {
  const ctrl = field();
  const t = await mount(FudTextField, { via: 'client', props: { ...cases.base, ctrl } });
  await t.type(t.getByRole('textbox', { name: 'Email' }), 'ana@example.com');
  expect(ctrl()).toBe('ana@example.com');
});

test('with a control, its form says what is wrong with it', async () => {
  const t = await mount(FudTextField, { via: 'client', props: { ...cases.base, ctrl: field() } });
  const input = t.getByRole('textbox', { name: 'Email' });
  expect(input).not.toHaveAttribute('aria-invalid');
  await t.type(input, 'a');
  await t.clear(input);
  await t.blur(input);
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(t.query('#wrong')).not.toBeEmptyDOMElement();
});

test('the help and what is wrong describe the input, in that order', async () => {
  const t = await mount(FudTextField, { props: cases.error });
  const ids = t.query('input')!.getAttribute('aria-describedby')!.split(' ');
  expect(ids).toEqual(['help', 'said', 'wrong']);
});

test('a required field says it to who sees it, and once to who hears it', async () => {
  const t = await mount(FudTextField, { props: cases.required });
  expect(t.query('.required')).toHaveAttribute('aria-hidden', 'true');
  expect(t.query('input')).toBeRequired();
});
