/** SDD-92 §3.7, criterion 13: the adapter of a target, from the project's own `node_modules`. */

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adapterFor, adapterPackage, AVAILABLE_TARGETS, importFromProject, installCommand, KNOWN_TARGETS, packageDir } from '../src/index.js';
import { tempDir, write } from './helpers.js';

/** An adapter module exporting `adapter` with `target`. */
const MODULE = (target: string): string => `export const adapter = { target: ${JSON.stringify(target)}, schema: {} };\n`;

describe('the targets', () => {
  it('cloudflare has an adapter; static needs none', () => {
    expect(KNOWN_TARGETS).toEqual(['cloudflare']);
    expect(AVAILABLE_TARGETS).toEqual(['static', 'cloudflare']);
    expect(installCommand('cloudflare')).toBe('fudic add cloudflare');
  });

  it('the package of a target: fudic\'s under @fudic/, any other is its own name', () => {
    expect(adapterPackage('cloudflare')).toBe('@fudic/cloudflare');
    expect(adapterPackage('fudic-netlify')).toBe('fudic-netlify');
    expect(adapterPackage('@acme/fudic-netlify')).toBe('@acme/fudic-netlify');
  });
});

describe('packageDir', () => {
  it('the nearest node_modules up the tree', () => {
    const root = tempDir('pkg');
    write(root, { 'node_modules/@fudic/x/package.json': '{}', 'apps/a/src/.keep': '' });
    expect(packageDir(join(root, 'apps', 'a', 'src'), '@fudic/x')).toBe(join(root, 'node_modules', '@fudic', 'x'));
  });

  it('a folder without package.json is no package; up to the root, undefined', () => {
    const root = tempDir('pkg-none');
    write(root, { 'node_modules/@fudic/nothing-here-92/.keep': '' });
    expect(packageDir(root, '@fudic/nothing-here-92')).toBeUndefined();
  });
});

describe('adapterFor', () => {
  it('a known target not installed: FUD1615 with the command that installs it', async () => {
    const found = await adapterFor('cloudflare', tempDir('missing'));
    expect('diagnostic' in found && found.diagnostic.code).toBe('FUD1615');
    expect('diagnostic' in found && found.diagnostic.message).toContain('fudic add cloudflare');
  });

  it('a target nobody publishes: FUD0447 with the ones that exist', async () => {
    const found = await adapterFor('netlifyy-92', tempDir('unknown'));
    expect('diagnostic' in found && found.diagnostic.code).toBe('FUD0447');
    expect('diagnostic' in found && found.diagnostic.message).toContain('cloudflare');
  });

  it('loads the import of exports["."] as an object', async () => {
    const root = tempDir('obj');
    write(root, {
      'node_modules/obj92/package.json': JSON.stringify({ exports: { '.': { import: './dist/a.mjs' } } }),
      'node_modules/obj92/dist/a.mjs': MODULE('obj92'),
    });
    const found = await adapterFor('obj92', root);
    expect('adapter' in found && found.adapter.target).toBe('obj92');
  });

  it('exports["."] as a string, main, or index.js', async () => {
    const root = tempDir('entries');
    write(root, {
      'node_modules/str92/package.json': JSON.stringify({ exports: { '.': './s.mjs' } }),
      'node_modules/str92/s.mjs': MODULE('str92'),
      'node_modules/main92/package.json': JSON.stringify({ main: './m.mjs' }),
      'node_modules/main92/m.mjs': MODULE('main92'),
      'node_modules/bare92/package.json': JSON.stringify({ type: 'module' }),
      'node_modules/bare92/index.js': MODULE('bare92'),
      // exports without "." falls to main.
      'node_modules/sub92/package.json': JSON.stringify({ exports: { './x': './x.mjs' }, main: './m.mjs' }),
      'node_modules/sub92/m.mjs': MODULE('sub92'),
      // "." without import falls to main.
      'node_modules/req92/package.json': JSON.stringify({ exports: { '.': { require: './r.cjs' } }, main: './m.mjs' }),
      'node_modules/req92/m.mjs': MODULE('req92'),
    });
    for (const target of ['str92', 'main92', 'bare92', 'sub92', 'req92']) {
      const found = await adapterFor(target, root);
      expect('adapter' in found && found.adapter.target).toBe(target);
    }
  });

  it('a connector of another package, scoped or not, by its package name', async () => {
    const root = tempDir('third');
    write(root, {
      'node_modules/@acme/fudic-host92/package.json': JSON.stringify({ exports: { '.': './a.mjs' } }),
      'node_modules/@acme/fudic-host92/a.mjs': MODULE('@acme/fudic-host92'),
    });
    const found = await adapterFor('@acme/fudic-host92', root);
    expect('adapter' in found && found.adapter.target).toBe('@acme/fudic-host92');
  });

  it('importFromProject: a platform’s tool as the project installed it, exports["."].default too; undefined without it', async () => {
    const root = tempDir('tool');
    write(root, {
      'node_modules/tool92/package.json': JSON.stringify({ exports: { '.': { types: './t.d.ts', default: './t.mjs' } } }),
      'node_modules/tool92/t.mjs': 'export const name = "tool92";\n',
    });
    expect(await importFromProject(root, 'tool92')).toMatchObject({ name: 'tool92' });
    expect(await importFromProject(root, 'none92')).toBeUndefined();
  });

  it('a package without an adapter, or with another target’s: FUD0447', async () => {
    const root = tempDir('wrong');
    write(root, {
      'node_modules/none92/package.json': JSON.stringify({ main: './m.mjs' }),
      'node_modules/none92/m.mjs': 'export const other = 1;\n',
      'node_modules/other92/package.json': JSON.stringify({ main: './m.mjs' }),
      'node_modules/other92/m.mjs': MODULE('cloudflare'),
    });
    for (const target of ['none92', 'other92']) {
      const found = await adapterFor(target, root);
      expect('diagnostic' in found && found.diagnostic.code).toBe('FUD0447');
    }
  });
});
