/** SDD-92 §4.5, criterion 30: what the Worker says of a server's warning, in `workerd`. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { FUD1604, FUD1610 } from '@fudic/diagnostics';
import { workerWarning } from '../../src/worker/index.js';

afterEach(() => vi.restoreAllMocks());

describe('workerWarning', () => {
  it('FUD1604 stays quiet: in a Worker request.url is already the public one', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    workerWarning(FUD1604());
    expect(warn).not.toHaveBeenCalled();
  });

  it('any other warning is said, with its code', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const other = FUD1610({ reason: 'none' });
    workerWarning(other);
    expect(warn).toHaveBeenCalledWith(`FUD1610: ${other.message}`);
  });
});
