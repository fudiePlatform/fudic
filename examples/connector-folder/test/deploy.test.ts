/** SDD-94 §3.6: publishing a prepared group as a release of the folder, with its secret, environments and undo. */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Prepared } from '@fudic/deploy';
import { deployUnit, releasesIn, targetOf } from '../src/deploy.js';
import { RUNTIME } from '../src/prepare.js';
import { builtApp, fakeIo, tempDir, unitOf, write } from './helpers.js';

/** A group of an app at `<root>/app`, prepared (one file is enough), publishing to `<root>/published`. */
function prepared(root: string): Prepared {
  const dir = join(root, 'app', '.fudic', 'folder', 'demo');
  write(dir, { 'public/index.html': '<p>home</p>', 'serve.mjs': '// serve' });
  return { unit: unitOf([builtApp(join(root, 'app'))]), dir, diagnostics: [] };
}

describe('releasesIn', () => {
  it('none without releases/; the numbered folders, in order, the rest left out', () => {
    const target = tempDir('releases');
    expect(releasesIn(target)).toEqual([]);
    write(target, { 'releases/2/x': '', 'releases/10/x': '', 'releases/1/x': '', 'releases/notes/x': '' });
    expect(releasesIn(target)).toEqual([1, 2, 10]);
  });

  it('targetOf: the folder, or the folder of the environment in it', () => {
    expect(targetOf(join('/p'))).toBe(join('/p'));
    expect(targetOf(join('/p'), 'staging')).toBe(join('/p', 'staging'));
  });
});

describe('deployUnit', () => {
  it('--dry-run says the release it would publish and where, and writes nothing', async () => {
    const root = tempDir('dry');
    const { io, logged } = fakeIo(root);
    const result = await deployUnit(prepared(root), io, { dryRun: true });
    expect(result).toEqual({ urls: [], diagnostics: [] });
    expect(logged).toEqual(['  would publish release 1 to published/releases/1']);
    expect(existsSync(join(root, 'published'))).toBe(false);
  });

  it('the first deploy: release 1, current, a new secret, start.mjs and undo.mjs; its version and undo', async () => {
    const root = tempDir('first');
    const { io, logged } = fakeIo(root);
    const result = await deployUnit(prepared(root), io, { dryRun: false });
    const target = join(root, 'published');
    expect(result).toEqual({ urls: [], version: '1', undo: 'node published/undo.mjs', diagnostics: [] });
    expect(readFileSync(join(target, 'releases', '1', 'public', 'index.html'), 'utf8')).toBe('<p>home</p>');
    expect(readFileSync(join(target, 'current'), 'utf8')).toBe('1\n');
    expect(readFileSync(join(target, 'secret'), 'utf8').trim().length).toBeGreaterThanOrEqual(43);
    for (const name of ['start.mjs', 'undo.mjs']) expect(readFileSync(join(target, name), 'utf8')).toBe(readFileSync(join(RUNTIME, name), 'utf8'));
    expect(logged).toEqual(['  FUDIC_SECRET: a new one, in secret', '  release 1 in published: node published/start.mjs serves it']);
  });

  it('a second deploy: release 2 beside the first, current moves, the secret stays as it was', async () => {
    const root = tempDir('second');
    const group = prepared(root);
    await deployUnit(group, fakeIo(root).io, { dryRun: false });
    const secret = readFileSync(join(root, 'published', 'secret'), 'utf8');
    const { io, logged } = fakeIo(root);
    const result = await deployUnit(group, io, { dryRun: false });
    expect(result.version).toBe('2');
    expect(releasesIn(join(root, 'published'))).toEqual([1, 2]);
    expect(readFileSync(join(root, 'published', 'current'), 'utf8')).toBe('2\n');
    expect(readFileSync(join(root, 'published', 'secret'), 'utf8')).toBe(secret);
    expect(logged).toEqual(['  release 2 in published: node published/start.mjs serves it']);
    // A dry run after it would publish the third.
    const dry = fakeIo(root);
    await deployUnit(group, dry.io, { dryRun: true });
    expect(dry.logged).toEqual(['  would publish release 3 to published/releases/3']);
  });

  it('--env: its own folder, releases, secret and undo; the default one untouched', async () => {
    const root = tempDir('env');
    const group = prepared(root);
    await deployUnit(group, fakeIo(root).io, { dryRun: false });
    const { io } = fakeIo(root);
    const result = await deployUnit(group, io, { dryRun: false, env: 'staging' });
    expect(result).toEqual({ urls: [], version: '1', undo: 'node published/staging/undo.mjs', diagnostics: [] });
    expect(readFileSync(join(root, 'published', 'staging', 'current'), 'utf8')).toBe('1\n');
    expect(existsSync(join(root, 'published', 'staging', 'secret'))).toBe(true);
    expect(readFileSync(join(root, 'published', 'secret'), 'utf8')).not.toBe(readFileSync(join(root, 'published', 'staging', 'secret'), 'utf8'));
    expect(releasesIn(join(root, 'published'))).toEqual([1]);
  });

  it('a folder outside where the command runs is shown as it is', async () => {
    const root = tempDir('outside');
    const { io, logged } = fakeIo(join(root, 'elsewhere'));
    await deployUnit(prepared(root), io, { dryRun: true });
    expect(logged).toEqual([`  would publish release 1 to ${join(root, 'published', 'releases', '1')}`]);
  });
});
