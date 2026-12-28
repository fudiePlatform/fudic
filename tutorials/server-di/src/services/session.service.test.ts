import { expect, test } from 'vitest';
import { createRoot, injectFrom } from '@fudic/di';
import { Session } from './session.service';

// Built by a container, as inject(Session) builds it: an inject() in one of its fields finds one.
test('creates a Session', () => {
  expect(injectFrom(createRoot(), Session)).toBeInstanceOf(Session);
});
