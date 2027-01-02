import { expect, test, vi } from 'vitest';
import { signal } from '@fudic/core';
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

test('the page opens and closes it with its signal, and is told when it is closed another way', async () => {
  const open = signal(false);
  const t = await mount(FudDialog, { via: 'client', props: { ...cases.base, open } });
  const dialog = t.query('dialog') as HTMLDialogElement;
  open.set(true);
  expect(dialog.open).toBe(true);
  open.set(false);
  expect(dialog.open).toBe(false);
  await t.click(t.query('slot[name="trigger"]')!);
  expect(open()).toBe(true);
  dialog.close();
  await vi.waitFor(() => expect(open()).toBe(false));
});

test('with a signal, sending the form leaves it open until the page closes it, and then it says the answer', async () => {
  const open = signal(false);
  const t = await mount(FudDialog, { via: 'client', props: { ...cases.base, open } });
  const dialog = t.query('dialog') as HTMLDialogElement;
  const heard = vi.fn();
  t.host.addEventListener('close', heard);
  open.set(true);
  const submitter = document.createElement('button');
  submitter.dataset['value'] = 'accept';
  const send = Object.assign(new Event('submit'), { submitter });
  t.query('.body slot')!.dispatchEvent(send);
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(dialog.open).toBe(true);
  open.set(false);
  await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(1));
  expect(heard.mock.calls[0]![0]).toMatchObject({ detail: 'accept' });
});

/** A form in the dialog, sent as a browser sends one. */
const sending = (t: Awaited<ReturnType<typeof opened>>['t'], stop?: (form: HTMLFormElement, event: Event) => void) => {
  const form = document.createElement('form');
  form.innerHTML = '<input name="email">';
  t.host.append(form);
  const field = form.querySelector('input')!;
  field.value = 'ana@example.com';
  const event = Object.assign(new Event('submit', { cancelable: true }), { submitter: null });
  Object.defineProperty(event, 'target', { value: form });
  stop?.(form, event);
  t.query('.body slot')!.dispatchEvent(event);
  return field;
};

test('what sends the form can still read it once closed: it is emptied on opening again', async () => {
  const { t, dialog } = await opened(cases.base);
  const field = sending(t);
  expect(dialog.open).toBe(false);
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(field.value).toBe('ana@example.com');
  await t.click(t.query('slot[name="trigger"]')!);
  expect(field.value).toBe('');
});

test('a form stopped by a rule of the page stays open, and one the page sends by itself closes', async () => {
  const { t, dialog } = await opened(cases.base);
  sending(t, (form, event) => {
    form.querySelector('input')!.setAttribute('aria-invalid', 'true');
    event.preventDefault();
  });
  expect(dialog.open).toBe(true);
  t.host.querySelector('form')!.remove();
  sending(t, (_form, event) => event.preventDefault());
  expect(dialog.open).toBe(false);
});
