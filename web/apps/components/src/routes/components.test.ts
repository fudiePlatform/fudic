import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

const COMPONENTS = [
  ['button', 'Botón', 'fud-button-example'],
  ['submit', 'Botón de enviar', 'fud-submit-example'],
  ['reset', 'Botón de vaciar', 'fud-reset-example'],
  ['link-button', 'Enlace con aspecto de botón', 'fud-link-button-example'],
  ['spinner', 'Indicador de espera', 'fud-spinner-example'],
  ['progress', 'Barra de progreso', 'demo-progress'],
  ['checkbox', 'Casilla', 'demo-checkbox'],
  ['radio', 'Radio', 'demo-radio'],
  ['cards', 'Tarjetas para elegir', 'demo-cards'],
  ['segmented', 'Control segmentado', 'demo-segmented'],
  ['rating', 'Valoración', 'demo-rating'],
  ['fieldset', 'Grupo de campos', 'demo-fieldset'],
  ['switch', 'Interruptor', 'demo-switch'],
  ['text-field', 'Campo de texto', 'demo-text-field'],
  ['textarea', 'Área de texto', 'demo-textarea'],
  ['search', 'Búsqueda', 'demo-search'],
  ['code', 'Código de un solo uso', 'demo-code'],
  ['select', 'Lista', 'demo-select'],
  ['number', 'Número', 'demo-number'],
  ['date', 'Fecha y hora', 'demo-date'],
  ['slider', 'Deslizador', 'demo-slider'],
  ['color', 'Color', 'demo-color'],
  ['file', 'Ficheros', 'demo-file'],
  ['error', 'Error de un campo', 'fud-error-example'],
  ['summary', 'Resumen de errores', 'demo-summary'],
  ['icon', 'Icono', 'fud-icon-example'],
  ['dialog', 'Diálogo', 'fud-dialog-example'],
] as const;

test.each(COMPONENTS)('/%s shows the component alive, its code and its contract', async (path, title, example) => {
  const page = await visit(`/es/${path}`);
  expect(page.status).toBe(200);
  expect(page.getByRole('heading', { level: 1 })).toHaveTextContent(title);
  expect(page.query(`.live ${example}`)).toBeInTheDocument();
  expect(page.query('ui-code pre')).toHaveTextContent('@fudic/ui/');
  // Its contract: every one says what it is made with, and one with no props begins with its slots.
  expect(page.getByRole('heading', { level: 2, name: path === 'error' ? 'Slots' : 'Props' })).toBeInTheDocument();
  expect(page.getByRole('link', { current: 'page' })).toHaveAttribute('href', `/components/es/${path}`);
});

test.each(COMPONENTS)('/%s: its table of contents and its headings are the same', async (path) => {
  const page = await visit(`/es/${path}`);
  const ids = page.queryAll('ui-toc a').map((link) => link.getAttribute('href')!);
  expect(ids.length).toBeGreaterThan(0);
  expect(ids).toEqual(page.queryAll('main h2[id]').map((heading) => `#${heading.id}`));
});

test('/design says how they are and why, and each thing it names is there', async () => {
  const page = await visit('/es/design');
  expect(page.status).toBe(200);
  const ids = page.queryAll('ui-toc a').map((link) => link.getAttribute('href')!);
  expect(ids).toEqual(page.queryAll('main h2[id]').map((heading) => `#${heading.id}`));
  expect(page.getByRole('link', { current: 'page' })).toHaveAttribute('href', '/components/es/design');
});

test('the home lists every component', async () => {
  const page = await visit('/es/');
  const links = page.queryAll('main a').map((link) => link.getAttribute('href'));
  for (const [path] of COMPONENTS) expect(links).toContain(`/components/es/${path}`);
});
