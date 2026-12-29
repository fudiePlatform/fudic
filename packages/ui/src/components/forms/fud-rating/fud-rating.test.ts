import { expect, test } from 'vitest';
import { mount, shadowOf } from '@fudic/testing';
import { control, form } from '@fudic/forms/contract';
import cases from './fud-rating.fixture';
import * as FudRating from './fud-rating.fud';

test('without a title it paints none, and the page names the group on the tag', async () => {
  const t = await mount(FudRating, { via: 'client', props: cases.bare });
  expect(shadowOf(t.host)).toMatchObject({ delegatesFocus: true, referenceTarget: 'field' });
  expect(t.query('legend')).toBeNull();
});

test('with a control, the mark is the text of its form', async () => {
  const ctrl = form({ stars: control('2') }).stars;
  const t = await mount(FudRating, { via: 'client', props: { ...cases.plain, ctrl } });
  expect(t.getByRole('radio', { name: '2 of 5' })).toBeChecked();
  await t.click(t.getByRole('radio', { name: '5 of 5' }));
  expect(ctrl()).toBe('5');
  await t.click(t.getByRole('radio', { name: 'No rating' }));
  expect(ctrl()).toBe('');
});

test('to show a mark it draws the nearest half', async () => {
  const drawn = async (props: object) => {
    const t = await mount(FudRating, { via: 'client', props });
    return [...t.host.shadowRoot!.querySelectorAll('.show fud-icon')].map((star) => star.shadowRoot!.querySelector('use')!.getAttribute('href')!.split('#')[1]);
  };
  expect(await drawn(cases.shown)).toEqual(['star', 'star', 'star', 'star', 'star-half']);
  expect(await drawn(cases.half)).toEqual(['star', 'star', 'star-half', 'star-empty', 'star-empty']);
  expect(await drawn(cases.unrated)).toEqual(Array(5).fill('star-empty'));
});

test('the server paints the one chosen, before any code runs', async () => {
  const t = await mount(FudRating, { props: { ...cases.plain, value: 4 } });
  expect([...t.host.shadowRoot!.querySelectorAll('input[checked]')].map((radio) => radio.getAttribute('value'))).toEqual(['4']);
});
