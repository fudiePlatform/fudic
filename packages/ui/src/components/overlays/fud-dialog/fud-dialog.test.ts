import { expect, test, vi } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './fud-dialog.fixture';
import * as FudDialog from './fud-dialog.fud';

const opened = async (props: (typeof cases)[keyof typeof cases]) => {
  const t = await mount(FudDialog, { props });
  // happy-dom takes no press from a slotted button to its slot: a browser does, in the criteria.
  await t.click(t.query('slot[name="trigger"]')!);
  const dialog = t.query('dialog') as HTMLDialogElement;
  expect(dialog.open).toBe(true);
  return { t, dialog };
};

test('the cross has a name, in the language of the page', async () => {
  const { t } = await opened({ ...cases.base, closeLabel: 'Cerrar' });
  expect(t.getByRole('button', { name: 'Cerrar' })).toBeTruthy();
});

test('a corner and the center have no edge to go against', async () => {
  for (const placement of ['center', 'top-start', 'bottom-end'] as const) {
    const { dialog } = await opened({ ...cases.base, placement, edge: true });
    expect(dialog.hasAttribute('data-edge')).toBe(false);
  }
});

test('its close stays in its tag, as the native one does, with no answer when nobody gave one', async () => {
  const { t, dialog } = await opened(cases.base);
  const heard = vi.fn();
  const above = vi.fn();
  t.host.addEventListener('close', heard);
  t.host.parentElement!.addEventListener('close', above);
  dialog.close();
  await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(1));
  expect(heard.mock.calls[0]![0]).toMatchObject({ type: 'close', bubbles: false, detail: '' });
  expect(above).not.toHaveBeenCalled();
});
