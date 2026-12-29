/** What the server found wrong is of the value it read: it stays while the value does. */

import { describe, expect, it } from 'vitest';
import { asyncValidator, control, form, required, str } from '../src/contract/index.js';

const signup = () => form({ email: str('ana@x.es', [required]), name: str('Ana') });

describe('leaving a field the server refused', () => {
  it('keeps what it said, of the field and of the form, while nothing has changed', async () => {
    const f = signup();
    f.$setErrors({ email: { taken: true } }, { server: 'Closed today.' });
    expect(await f.email.validate()).toBe(false);
    await f.name.validate();
    expect(f.email.errors()).toEqual({ taken: true });
    expect(f.$summary()).toEqual({ server: 'Closed today.' });
  });

  it('never takes it away for a moment: what the user is pressing would move', async () => {
    const f = signup();
    f.$setErrors({ email: { taken: true } });
    const done = f.email.validate();
    expect(f.email.errors()).toEqual({ taken: true });
    await done;
  });

  it('forgets it once the value changes', async () => {
    const f = signup();
    f.$setErrors({ email: { taken: true } }, { server: 'Closed today.' });
    f.email.set('bea@x.es');
    expect(await f.email.validate()).toBe(true);
    expect(f.$errors()).toBeNull();
    expect(f.$summary()).toBeNull();
  });

  it('gives way to what the browser finds by itself', async () => {
    const f = form({ email: str('', [required]) });
    f.$setErrors({ email: { taken: true } });
    await f.email.validate();
    expect(f.email.errors()).toEqual({ required: true });
  });

  it('is asked again when the form is sent, even with the same value', async () => {
    const f = signup();
    f.$setErrors({ email: { taken: true } }, { server: 'Closed today.' });
    expect(await f.$validate()).toBe(true);
    await f.email.validate();
    expect(f.$errors()).toBeNull();
    expect(f.$summary()).toBeNull();
  });

  it('does not come back once somebody has cleared it', async () => {
    const f = signup();
    f.$setErrors({ email: { taken: true } }, { server: 'Closed today.' });
    f.$setErrors(null);
    f.$setErrors({}, null);
    f.email.set('');
    f.email.set('ana@x.es');
    await f.email.validate();
    expect(f.$errors()).toBeNull();
    expect(f.$summary()).toBeNull();
  });

  it('waits for the rules that answer later', async () => {
    const f = form({ email: control('ana', [asyncValidator(async () => null)]) });
    f.$setErrors({ email: { taken: true } });
    await f.email.validate();
    expect(f.email.errors()).toEqual({ taken: true });
  });
});
