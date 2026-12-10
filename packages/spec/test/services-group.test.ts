/**
 * The group of a component fixture's `services` a paint provides when no criterion names one
 * (finding 149).
 */

import { describe, expect, it } from 'vitest';
import { servicesGroup } from '../src/index.js';

describe('servicesGroup', () => {
  it('the group asked for, when it is one; the groups there are, when it is not', () => {
    expect(servicesGroup(['guest', 'member'], 'full', 'member')).toEqual({ group: 'member' });
    expect(servicesGroup(['guest'], undefined, 'vip')).toEqual({ asked: 'vip', groups: ['guest'] });
  });

  it('without one asked: the one named after the case, the only one, or none', () => {
    expect(servicesGroup(['guest', 'member'], 'member', undefined)).toEqual({ group: 'member' });
    expect(servicesGroup(['cart'], 'full', undefined)).toEqual({ group: 'cart' });
    expect(servicesGroup(['cart'], undefined, undefined)).toEqual({ group: 'cart' });
    expect(servicesGroup([], 'full', undefined)).toEqual({});
  });

  it('several, and none named after the case: not guessed', () => {
    expect(servicesGroup(['guest', 'member'], 'full', undefined)).toEqual({ groups: ['guest', 'member'] });
    expect(servicesGroup(['guest', 'member'], undefined, undefined)).toEqual({ groups: ['guest', 'member'] });
  });
});
