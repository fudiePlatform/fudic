/**
 * Hallazgo 104, its third point: a `runs remote` rule in a mounted form asks the in-memory server
 * as the browser does — while the user types, on leaving the field and on submit.
 */

import { expect, test } from 'vitest';
import { mount } from '../../src/index.js';
import * as XHeld from './src/components/x-held.fud';

test('typing a held alias and leaving the field paints the rule’s text', async () => {
  const t = await mount(XHeld);
  await t.type(t.getByLabelText('Alias'), 'root');
  await t.blur(t.getByLabelText('Alias'));
  await expect.poll(() => t.errorOf('Alias')).toBe('That alias is held.');
});

test('submitting a held alias paints it too', async () => {
  const t = await mount(XHeld);
  await t.type(t.getByLabelText('Alias'), 'root');
  await t.submit();
  await expect.poll(() => t.errorOf('Alias')).toBe('That alias is held.');
});

test('a free alias leaves no error', async () => {
  const t = await mount(XHeld);
  await t.type(t.getByLabelText('Alias'), 'ana');
  await t.blur(t.getByLabelText('Alias'));
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(t.errorOf('Alias')).toBeNull();
});
