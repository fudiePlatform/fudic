import { expect, test } from 'vitest';
import { mount, shadowOf } from '@fudic/testing';
import { control, form } from '@fudic/forms/contract';
import cases from './fud-combobox.fixture';
import * as FudCombobox from './fud-combobox.fud';
import * as Example from './fud-combobox.example.fud';

// happy-dom has no popover; that it opens and closes is for the criteria, in a browser.
HTMLElement.prototype.hidePopover ??= () => {};

const said = (host: Element): string => host.shadowRoot!.querySelector('#shown')!.textContent!.replace(/\s+/gu, ' ').trim();
const chips = (host: Element): string[] => [...host.shadowRoot!.querySelectorAll('.chip-name')].map((chip) => chip.textContent!.trim());
const inputs = (host: Element): HTMLInputElement[] => [...host.shadowRoot!.querySelectorAll<HTMLInputElement>('.option input')];
const ticked = (host: Element): string[] => inputs(host).flatMap((input) => (input.checked ? [input.value] : []));
const marked = (host: Element): (string | null)[] => inputs(host).flatMap((input) => (input.hasAttribute('checked') ? [input.getAttribute('value')] : []));

test('without a label it paints none, and the page names the group on the tag', async () => {
  const t = await mount(FudCombobox, { via: 'client', props: cases.bare });
  expect(shadowOf(t.host)).toMatchObject({ delegatesFocus: true, referenceTarget: 'field' });
  expect(t.query('legend')).toBeNull();
});

test('the server writes what is chosen by its name, before any code runs', async () => {
  const one = await mount(FudCombobox, { props: cases.base });
  expect([said(one.host), marked(one.host)]).toEqual(['Portugal', ['pt']]);
  const many = await mount(FudCombobox, { props: cases.freeStarted });
  expect([chips(many.host), marked(many.host)]).toEqual([['Spain', 'quiet'], ['es', 'quiet']]);
});

test('what the server puts in a form of fudic is painted, and it is what the client holds', async () => {
  const t = await mount(Example, {});
  const [country, cities, tags] = [...t.host.shadowRoot!.querySelectorAll('fud-combobox')] as [Element, Element, Element];
  const all = [country, cities, tags];
  expect(said(country)).toBe('Portugal');
  expect([chips(cities), chips(tags)]).toEqual([['Madrid', 'Lisboa'], ['Food', 'quiet']]);
  expect(all.map(marked)).toEqual([['pt'], ['mad', 'lis'], ['food', 'quiet']]);
  expect(all.map(ticked)).toEqual([['pt'], ['mad', 'lis'], ['food', 'quiet']]);
  inputs(cities).find((input) => input.value === 'vlc')!.click();
  await expect.poll(() => chips(cities)).toEqual(['Madrid', 'Valencia', 'Lisboa']);
});

test('with a control, it is what its form says, and the form what it says', async () => {
  const ctrl = form({ one: control('pt') }).one;
  const t = await mount(FudCombobox, { via: 'client', props: { ...cases.plain, ctrl } });
  expect(said(t.host)).toBe('Portugal');
  inputs(t.host).find((input) => input.value === 'fr')!.click();
  expect(ctrl()).toBe('fr');
  await expect.poll(() => said(t.host)).toBe('France');
  ctrl.set('es');
  await expect.poll(() => [said(t.host), ...ticked(t.host)]).toEqual(['Spain', 'es']);
});

test('several, with a control, are a list, and one that is not in the options is not lost', async () => {
  const ctrl = form({ tags: control<readonly string[]>(['quiet']) }).tags;
  const t = await mount(FudCombobox, { via: 'client', props: { ...cases.free, ctrl } });
  inputs(t.host).find((input) => input.value === 'es')!.click();
  expect(ctrl()).toEqual(['es', 'quiet']);
  ctrl.set(['pt', 'slow']);
  await expect.poll(() => [chips(t.host), ticked(t.host)]).toEqual([['Portugal', 'slow'], ['pt', 'slow']]);
});

test('with a control, its form says what is wrong with it', async () => {
  const f = form({ one: control('pt') });
  const t = await mount(FudCombobox, { via: 'client', props: { ...cases.plain, ctrl: f.one } });
  f.$setErrors({ one: { gone: true } });
  await expect.poll(() => t.getByRole('group').getAttribute('aria-invalid')).toBe('true');
  expect(t.query('#said')).not.toBeEmptyDOMElement();
});
