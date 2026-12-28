import { expect, test } from 'vitest';
import { renderSnippet } from '@fudic/testing';

test('header renders the wordmark and the main navigation', async () => {
  const t = await renderSnippet('./site.fud', 'header()');
  expect(t.query('.site-header')).toBeInTheDocument();
  expect(t.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument();
  expect(t.getByRole('link', { name: 'Documentación' })).toHaveAttribute('href', '/docs/getting-started');
  expect(t.getByRole('link', { name: 'Tutoriales' })).toHaveAttribute('href', '/tutorials/');
  expect(t.getByRole('link', { name: 'Componentes' })).toHaveAttribute('href', '/components/');
});

test('header has a button that opens the menu, with the links, the languages and the theme in it', async () => {
  const t = await renderSnippet('./site.fud', 'header()');
  const menu = t.query('#site-menu');
  expect(t.getByRole('button', { name: 'Menú' })).toHaveAttribute('popovertarget', 'site-menu');
  expect(menu).toHaveAttribute('popover');
  expect(menu?.querySelectorAll('nav')).toHaveLength(2);
  expect(menu?.querySelector('ui-theme')).not.toBeNull();
});

test('footer closes with the motto and links the MIT license on GitHub', async () => {
  const t = await renderSnippet('./site.fud', 'footer()');
  expect(t.query('.site-footer .motto')?.textContent).toContain('Lo que aprendes con Fudic es la web, no Fudic.');
  // Alone in a paragraph, big and short, it would look like a heading, and it is none.
  expect(t.query('.site-footer .motto')?.parentElement).toHaveTextContent('Solo estándares');
  expect(t.getByRole('link', { name: 'Licencia MIT' })).toHaveAttribute(
    'href',
    'https://github.com/fudiePlatform/fudic/blob/main/LICENSE',
  );
});

test('docsNav marks the current chapter', async () => {
  const t = await renderSnippet('./site.fud', 'docsNav("getting-started")');
  expect(t.getByRole('link', { name: 'Empezar con Fudic' })).toHaveAttribute('aria-current', 'page');
});

test('docsNav marks nothing on another page', async () => {
  const t = await renderSnippet('./site.fud', 'docsNav("elsewhere")');
  expect(t.getByRole('link', { name: 'Empezar con Fudic' })).not.toHaveAttribute('aria-current');
});

test('pager links the previous page on the left and the next one on the right, by their titles', async () => {
  const t = await renderSnippet('./site.fud', 'pager(prev: "/docs/a", prevTitle: "A", next: "/docs/b", nextTitle: "B")');
  const nav = t.getByRole('navigation', { name: 'Anterior y siguiente' });
  expect(nav).toBeInTheDocument();
  expect(t.getByRole('link', { name: 'Anterior A' })).toHaveAttribute('href', '/docs/a');
  expect(t.getByRole('link', { name: 'Siguiente B' })).toHaveAttribute('href', '/docs/b');
});

test('pager leaves out the side a page passes nothing for', async () => {
  const t = await renderSnippet('./site.fud', 'pager(next: "/docs/b", nextTitle: "B")');
  expect(t.query('.prev')).toBeNull();
  expect(t.getByRole('link', { name: 'Siguiente B' })).toHaveAttribute('rel', 'next');
});
