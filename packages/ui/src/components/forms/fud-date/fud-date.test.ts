import { expect, test } from 'vitest';
import { mount, shadowOf } from '@fudic/testing';
import { date, form, str } from '@fudic/forms/contract';
import cases from './fud-date.fixture';
import * as FudDate from './fud-date.fud';

/** Leaves the field in a value, as the picker does. */
const write = (field: HTMLInputElement, value: string): void => {
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
};
const day = (text: string) => new Date(`${text}T00:00:00Z`);

test('a label of the page reaches the input through the host', async () => {
  const t = await mount(FudDate, { via: 'client', props: cases.bare });
  expect(shadowOf(t.host)).toMatchObject({ delegatesFocus: true, referenceTarget: 'field' });
  expect(t.query('label')).toBeNull();
});

test('with a control that is a date, it is a date in its form', async () => {
  const ctrl = form({ day: date(day('2027-01-15')) }).day;
  const t = await mount(FudDate, { via: 'client', props: { ...cases.empty, ctrl } });
  const field = t.query<HTMLInputElement>('input')!;
  expect(field.value).toBe('2027-01-15');
  write(field, '2027-01-20');
  expect(ctrl()).toEqual(day('2027-01-20'));
  ctrl.set(null);
  await expect.poll(() => field.value).toBe('');
});

test('with a control that is a text, it is the text of the field', async () => {
  const ctrl = form({ hour: str('18:30') }).hour;
  const t = await mount(FudDate, { via: 'client', props: { ...cases.hour, ctrl } });
  const field = t.query<HTMLInputElement>('input')!;
  expect(field.value).toBe('18:30');
  write(field, '19:15');
  expect(ctrl()).toBe('19:15');
});

test('with a control, its form says what is wrong with it', async () => {
  const f = form({ day: date() });
  const t = await mount(FudDate, { via: 'client', props: { ...cases.empty, ctrl: f.day } });
  f.$setErrors({ day: { gone: true } });
  await expect.poll(() => t.query('input')!.getAttribute('aria-invalid')).toBe('true');
  expect(t.query('#said')).not.toBeEmptyDOMElement();
});
