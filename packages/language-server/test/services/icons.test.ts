/** Whose icons the type `Icon` of the editor's one program holds, and when they are gathered again. */

import { describe, expect, it } from 'vitest';
import { iconFsOf, IconRegistry } from '@fudic/typecheck';
import { workspaceIcons } from '../../src/services/icons.js';

const SVG = '<svg viewBox="0 0 1 1"/>';
const project = (root: string, icon: string): Record<string, string> => ({
  [`${root}/package.json`]: JSON.stringify({ name: root.slice(1) }),
  [`${root}/fudic.json`]: JSON.stringify({ guide: { pieces: 'g' } }),
  [`${root}/g/icons/${icon}.svg`]: SVG,
});

describe('the icons of the open folders', () => {
  it('are those of every project with a .fud, and of the folder itself; gathered when one can change', () => {
    const files: Record<string, string> = { ...project('/w', 'root'), ...project('/w/a', 'one') };
    let reads = 0;
    const fs = {
      readFile: (path: string) => files[path],
      realPath: (path: string) => path,
      readDirectory: (dir: string) => (reads++, Object.keys(files).filter((p) => p.startsWith(`${dir}/`)).map((p) => p.slice(dir.length + 1))),
    };
    // One of the files is in no package at all: it has the icons of the folder.
    const index = { revision: 1, all: () => ['/w/a/x.fud', '/w/a/y.fud', '/out/z.fud'].map((path) => ({ path })) };
    const icons = new IconRegistry(iconFsOf(fs));
    const names = workspaceIcons(index as never, icons, fs, '/w');
    expect(names()).toEqual(['one', 'root']);
    names();
    expect(reads).toBe(2);
    files['/w/a/g/icons/two.svg'] = SVG;
    icons.invalidate('/w/a/g/icons/two.svg');
    expect(names()).toEqual(['one', 'root', 'two']);
  });
});
