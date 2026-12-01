/**
 * SDD-41 criteria 11 and 12: the `id` is required exactly where its absence does damage.
 *
 * A project with a Service Worker and no identity has caches named after nothing, and two
 * such apps on one origin wipe each other's — so the build stops. A project without a
 * Service Worker has no caches at all, so asking it for an identity would be asking for a
 * value nobody reads, and it builds in green.
 */

import { describe, it, expect } from 'vitest';
import { build } from 'vite';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fudic } from '../src/index.js';
import { readProject } from '../src/config.js';
import { runtimeAlias } from './helpers/alias.js';

/** Every page links a layout (SDD-88): the smallest one, which adds nothing to the body. */
const LAYOUT = `<!DOCTYPE html>
<html>
<head>@RenderHead()</head>
<body>@RenderBody()</body>
</html>
`;

const PAGE = `<link rel="layout" href="./_layout.fud">
<head><title>Home</title></head>
<h1>Home</h1>
`;

interface Project {
  readonly sw?: boolean;
  readonly config?: string;
}

/** Build a project, returning the error it failed with, or `null` when it went green. */
async function buildProject(project: Project): Promise<string | null> {
  const root = mkdtempSync(join(tmpdir(), 'fudic-id-'));
  mkdirSync(join(root, 'routes'), { recursive: true });
  writeFileSync(join(root, 'routes', 'index.fud'), PAGE);
  writeFileSync(join(root, 'routes', '_layout.fud'), LAYOUT);
  if (project.sw === true) writeFileSync(join(root, 'sw.json'), JSON.stringify({ shell: [] }));
  if (project.config !== undefined) writeFileSync(join(root, 'fudic.json'), project.config);

  try {
    await build({
      root,
      logLevel: 'silent',
      resolve: { alias: { ...runtimeAlias } },
      plugins: [fudic()],
      build: { write: false, minify: false },
    });
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

describe('vite build — fudic.json and the id', () => {
  it('a project with sw.json and no id fails the build (criterion 11)', async () => {
    const failure = await buildProject({ sw: true });

    expect(failure).toContain('FUD0726');
  }, 180000);

  it('a fudic.json without an id is no better than none of it', async () => {
    const failure = await buildProject({ sw: true, config: JSON.stringify({ prefix: 'app' }) });

    expect(failure).toContain('FUD0726');
  }, 180000);

  it('a malformed fudic.json with an id stops on what is wrong, not on a missing id', async () => {
    const failure = await buildProject({ sw: true, config: JSON.stringify({ id: 'shop', baseline: { target: '2024' } }) });

    expect(failure).toContain('FUD0725');
    expect(failure).toContain('write the year without quotes');
    expect(failure).not.toContain('FUD0726');
  }, 180000);

  it('a project without sw.json and without an id builds green (criterion 12)', async () => {
    expect(await buildProject({})).toBeNull();
  }, 180000);

  it('a project with sw.json and an id builds green', async () => {
    expect(await buildProject({ sw: true, config: JSON.stringify({ id: 'shop' }) })).toBeNull();
  }, 180000);
});

describe('readProject — a broken fudic.json breaks the build (SDD-50 §4.6)', () => {
  const io = {
    exists: () => true,
    read: () => '{"id":"Shop"}',
  };

  it('a malformed file is an error, as it is in the CLI', () => {
    const result = readProject('/p', false, io);

    expect(result.config).toBeNull();
    expect(result.errors.map((d) => [d.code, d.severity])).toEqual([['FUD0725', 'error']]);
  });

  it('a malformed file under a Service Worker is only malformed: its id was not read, not missing', () => {
    const result = readProject('/p', true, io);

    expect(result.errors.map((d) => d.code)).toEqual(['FUD0725']);
  });

  it('a good id under a Service Worker is nothing at all', () => {
    const result = readProject('/p', true, { exists: () => true, read: () => '{"id":"shop"}' });

    expect(result.config?.id).toBe('shop');
    expect(result.errors).toEqual([]);
  });
});
