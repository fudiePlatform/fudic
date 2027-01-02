import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import { form, required, str } from '@fudic/forms/contract';
import cases from './fud-summary.fixture';
import * as FudSummary from './fud-summary.fud';

test('with a form of fudic it lists what the form says, and what is put right goes', async () => {
  const signup = form({ name: str('', [required]), email: str('', [required]) });
  signup.$setErrors({}, { server: 'Sign-ups are closed today.' });
  const t = await mount(FudSummary, { via: 'client', props: { issues: signup.$issues() } });
  expect(t.queryAll('li')).toHaveLength(1);
  signup.$setErrors({}, null);
  await t.props({ issues: signup.$issues() });
  expect(t.query('ul')).toBeNull();
});

test('a link to a field that is not there is left to the browser', async () => {
  const t = await mount(FudSummary, { via: 'client', props: cases.one });
  const link = t.getByRole('link', { name: 'Write your email.' });
  const heard = new Promise<boolean>((done) => {
    t.host.addEventListener('click', (event) => done(event.defaultPrevented), { once: true });
  });
  await t.click(link);
  expect(await heard).toBe(false);
});
