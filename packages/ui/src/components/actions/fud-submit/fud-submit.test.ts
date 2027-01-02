import { expect, test, vi } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './fud-submit.fixture';
import * as FudSubmit from './fud-submit.fud';

const native = (host: Element) => host.querySelector<HTMLButtonElement>(':scope > button');

test('it gives the form a native button nobody sees, and takes it away when it leaves', async () => {
  const t = await mount(FudSubmit, { via: 'client', props: cases.text });
  expect(native(t.host)).toMatchObject({ type: 'submit', hidden: true, slot: 'native' });
  const { host } = t;
  host.remove();
  expect(native(host)).toBeNull();
});

test('the page hears one press, not the one of the native button too', async () => {
  const t = await mount(FudSubmit, { via: 'client', props: cases.text });
  const heard = vi.fn();
  t.host.addEventListener('click', heard);
  await t.click(t.getByRole('button', { name: 'Send' }));
  expect(heard).toHaveBeenCalledTimes(1);
});

test.each(['disabled', 'loading'] as const)('%s, the native button does nothing', async (state) => {
  const t = await mount(FudSubmit, { via: 'client', props: cases[state] });
  const press = new MouseEvent('click', { cancelable: true });
  native(t.host)!.dispatchEvent(press);
  expect(press.defaultPrevented).toBe(true);
});

test('it sends the form it names, wherever it is', async () => {
  const t = await mount(FudSubmit, { via: 'client', props: { ...cases.text, form: 'share' } });
  expect(native(t.host)!.getAttribute('form')).toBe('share');
});
