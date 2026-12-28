import { expect, test } from 'vitest';
import { mount, shadowOf } from '@fudic/testing';
import { control, form, required } from '@fudic/forms/contract';
import * as FudTextField from './fud-text-field.fud';

/** A required field, in the form a control always lives in. */
const field = () => form({ email: control('', [required]) }).email;

test('the input is named after the visible label', async () => {
  const t = await mount(FudTextField, { via: 'client', props: { ctrl: field(), label: 'Email' } });
  expect(t.getByRole('textbox', { name: 'Email' })).toBeInTheDocument();
});

test('the help and the error both describe the input, the help first', async () => {
  const t = await mount(FudTextField, { via: 'client', props: { ctrl: field(), label: 'Email', help: 'We never share it.' } });
  const ids = t.getByRole('textbox', { name: 'Email' }).getAttribute('aria-describedby')!.split(' ');
  expect(ids.map((id) => t.query(`#${id}`)?.getAttribute('part'))).toEqual(['help', 'error']);
  expect(t.query('#help')).toHaveTextContent('We never share it.');
});

test('a label of the page reaches the input through the host', async () => {
  const t = await mount(FudTextField, { via: 'client', props: { ctrl: field(), label: 'Email' } });
  expect(shadowOf(t.host)).toMatchObject({ delegatesFocus: true, referenceTarget: 'field' });
});

test('what is typed reaches the form', async () => {
  const ctrl = field();
  const t = await mount(FudTextField, { via: 'client', props: { ctrl, label: 'Email' } });
  await t.type(t.getByRole('textbox', { name: 'Email' }), 'ana@example.com');
  expect(ctrl()).toBe('ana@example.com');
});

test('emptied, it says so and is marked invalid', async () => {
  const t = await mount(FudTextField, { via: 'client', props: { ctrl: field(), label: 'Email' } });
  const input = t.getByRole('textbox', { name: 'Email' });
  expect(input).not.toHaveAttribute('aria-invalid');
  await t.type(input, 'a');
  await t.clear(input);
  await t.blur(input);
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(t.query('.error')).not.toBeEmptyDOMElement();
});
