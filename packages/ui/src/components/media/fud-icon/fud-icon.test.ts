import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './fud-icon.fixture';
import * as FudIcon from './fud-icon.fud';

const render = async (props: Record<string, unknown>) => (await mount(FudIcon, { props })).host.shadowRoot!;

test('by name, it is one <use> and no drawing: the page has the drawing once', async () => {
  const root = await render(cases.named);
  expect(root.querySelector('use')!.getAttribute('href')).toBe('#close');
  expect(root.querySelector('path')).toBeNull();
  expect(root.querySelector('slot')).toBeNull();
});

test('with no name, it is what is written inside', async () => {
  const root = await render({});
  expect(root.querySelector('svg')).toBeNull();
  expect(root.querySelector('slot')).not.toBeNull();
});

test('with no label its own tag is hidden, so what is written inside is too; with one it is not', async () => {
  const hidden = async (props: Record<string, unknown>) => (await mount(FudIcon, { props })).host.getAttribute('aria-hidden');
  expect(await hidden({})).toBe('true');
  expect(await hidden({ label: '' })).toBe('true');
  expect(await hidden({ label: 'In stock' })).toBeNull();
});
