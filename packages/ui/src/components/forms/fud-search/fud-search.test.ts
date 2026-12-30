import { expect, test } from 'vitest';
import { mount, shadowOf } from '@fudic/testing';
import { control, form } from '@fudic/forms/contract';
import cases from './fud-search.fixture';
import * as FudSearch from './fud-search.fud';

/** What it says on each `search`, in order. */
function said(host: Element): unknown[] {
  const all: unknown[] = [];
  host.addEventListener('search', (event) => all.push((event as CustomEvent).detail));
  return all;
}

test('a label of the page reaches the input through the host', async () => {
  const t = await mount(FudSearch, { via: 'client', props: cases.bare });
  expect(shadowOf(t.host)).toMatchObject({ delegatesFocus: true, referenceTarget: 'field' });
  expect(t.query('label')).toBeNull();
});

test('with a control, its form holds what is written, and the cross empties it', async () => {
  const ctrl = form({ text: control('shoes') }).text;
  const t = await mount(FudSearch, { via: 'client', props: { ...cases.base, ctrl } });
  const field = t.getByRole<HTMLInputElement>('searchbox', { name: 'Product' });
  expect(field.value).toBe('shoes');
  await t.type(field, 'boots');
  expect(ctrl()).toContain('boots');
  const all = said(t.host);
  await t.click(t.getByRole('button', { name: 'Clear' }));
  expect(ctrl()).toBe('');
  expect(all).toEqual(['']);
});

test('with a control, its form says what is wrong with it', async () => {
  const f = form({ text: control('') });
  const t = await mount(FudSearch, { via: 'client', props: { ...cases.base, ctrl: f.text } });
  f.$setErrors({ text: { gone: true } });
  await expect.poll(() => t.getByRole('searchbox').getAttribute('aria-invalid')).toBe('true');
  expect(t.query('#said')).not.toBeEmptyDOMElement();
});

test('an Enter that chooses a word of the keyboard of another alphabet looks for nothing', async () => {
  const t = await mount(FudSearch, { via: 'client', props: cases.written });
  const all = said(t.host);
  const enter = (keyCode: number) => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', keyCode, bubbles: true, cancelable: true });
    t.getByRole('searchbox').dispatchEvent(event);
    // There is no form to send here.
    event.preventDefault();
  };
  enter(229);
  expect(all).toEqual([]);
  enter(13);
  expect(all).toEqual(['shoes']);
});

test('taken out of the page while it waits, it says nothing', async () => {
  const t = await mount(FudSearch, { via: 'client', props: { ...cases.waits, wait: 20 } });
  const all = said(t.host);
  await t.type(t.getByRole('searchbox'), 'a');
  t.host.remove();
  await new Promise((resolve) => setTimeout(resolve, 60));
  expect(all).toEqual([]);
});

test('with an action, the server paints a form that goes there by itself', async () => {
  const t = await mount(FudSearch, { props: cases.siteNamed });
  const root = t.host.shadowRoot!;
  const field = root.querySelector('input')!;
  expect(root.querySelector('form')!.getAttribute('action')).toBe('/results');
  expect(field).toMatchObject({ name: 'text', value: 'red shoes' });
  expect(field.getAttribute('form')).toBe(root.querySelector('form')!.id);
  expect(root.querySelector('[role=search]')!.getAttribute('aria-label')).toBe('Product');
});
