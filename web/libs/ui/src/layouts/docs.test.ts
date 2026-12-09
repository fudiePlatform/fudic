import { expect, test } from 'vitest';
import { renderLayout } from '@fudic/testing';
import * as Docs from './docs.fud';

test('renders the page inside it', async () => {
  const page = await renderLayout(Docs, { body: '<p>Hello</p>' });
  expect(page.document.querySelector('main')?.textContent).toContain('Hello');
});

test('reads the stored theme before any stylesheet, so a dark page never paints light first', async () => {
  const page = await renderLayout(Docs, { body: '' });
  const head = [...page.document.head.children];
  const script = head.findIndex((el) => el.tagName === 'SCRIPT' && el.textContent?.includes('localStorage.getItem("fudic-theme")'));
  const sheet = head.findIndex((el) => el.tagName === 'STYLE' || (el.tagName === 'LINK' && el.getAttribute('rel') === 'stylesheet'));
  expect(script).toBeGreaterThan(-1);
  expect(sheet === -1 || script < sheet).toBe(true);
});
