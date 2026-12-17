import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { shownPath } from '../src/index.js';

describe('shownPath', () => {
  const root = resolve('/work/my-app');

  it('inside the folder the command runs in: relative, with /', () => {
    expect(shownPath(root, join(root, '.fudic', 'cloudflare', 'my-app'))).toBe('.fudic/cloudflare/my-app');
  });

  it('outside it: as it is', () => {
    const outside = resolve('/work/other/.fudic');
    expect(shownPath(root, outside)).toBe(outside);
  });
});
