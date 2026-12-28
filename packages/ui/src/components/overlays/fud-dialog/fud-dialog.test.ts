import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import fixtures from './fud-dialog.fixture';
import * as FudDialog from './fud-dialog.fud';

test('it starts closed, and its name is its visible title', async () => {
  const t = await mount(FudDialog, { props: fixtures.base });
  const dialog = t.query('dialog') as HTMLDialogElement;
  expect(dialog.open).toBe(false);
  expect(t.query(`#${dialog.getAttribute('aria-labelledby')}`)).toHaveTextContent('Delete the project?');
});

test('the cross has a name, in the language of the page', async () => {
  const t = await mount(FudDialog, { props: { ...fixtures.base, closeLabel: 'Cerrar' } });
  expect(t.query('.close')).toHaveAttribute('aria-label', 'Cerrar');
});
