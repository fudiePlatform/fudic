import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import { file, form, required } from '@fudic/forms/contract';
import cases from './fud-file.fixture';
import * as FudFile from './fud-file.fud';

const notes = new File(['hello'], 'notes.txt', { type: 'text/plain' });
const plan = new File(['01234'], 'plan.pdf', { type: 'application/pdf' });

test('with a control, its form is given the file', async () => {
  const ctrl = form({ photo: file(null, [required]) }).photo;
  const t = await mount(FudFile, { via: 'client', props: { ...cases.base, ctrl } });
  await t.upload(t.query('input')!, notes);
  expect(ctrl()).toBe(notes);
  expect(t.query('li')).toHaveTextContent('notes.txt');
});

test('when its form is emptied, so is the list', async () => {
  const claim = form({ photo: file(null, [required]) });
  const t = await mount(FudFile, { via: 'client', props: { ...cases.base, ctrl: claim.photo } });
  await t.upload(t.query('input')!, notes);
  claim.$reset();
  await expect.poll(() => t.query('li')).toBeNull();
  // And what is chosen after it is there.
  await t.upload(t.query('input')!, plan);
  expect(t.query('li')).toHaveTextContent('plan.pdf');
  expect(claim.photo()).toBe(plan);
});

test('a screen reader hears what is added', async () => {
  const t = await mount(FudFile, { via: 'client', props: cases.many });
  await t.upload(t.query('input')!, [notes, plan]);
  expect(t.getByText('2 files added.')).toHaveAttribute('role', 'status');
});

test('the bars follow what the page says of its task', async () => {
  const t = await mount(FudFile, { via: 'client', props: cases.many });
  await t.upload(t.query('input')!, [notes, plan]);
  const bars = () => [...t.queryAll('progress')].map((bar) => bar.getAttribute('value'));
  expect(bars()).toEqual([]);
  await t.props({ progress: { loaded: 6, total: 10, phase: 'up' } });
  expect(bars()).toEqual(['1', '0.2']);
  await t.props({ progress: { loaded: 1, total: 2, phase: 'down' } });
  expect(bars()).toEqual(['1', '1']);
  await t.props({ progress: null });
  expect(bars()).toEqual([]);
});
