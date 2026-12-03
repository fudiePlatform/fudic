/**
 * CLI-38: an app starts without a Service Worker, and `fudic g sw` gives it one — the same two
 * files `fudic new --sw` writes. Through the binary over a memory disk: what it writes, what it
 * keeps, and the two refusals, FUD0789 (the app has one) and FUD0788 (a library is not served).
 */

import { describe, expect, it } from 'vitest';
import { HEADERS_TEMPLATES } from '@fudic/config';
import { run } from '../src/run.js';
import { renderTemplate } from '../src/templates.js';
import { captureStreams, MemoryFs, RecordingRunner } from './helpers.js';

const ROOT = '/w';
const APP = `${ROOT}/demo`;

interface Ran {
  readonly code: number;
  readonly out: string;
}

async function cli(fs: MemoryFs, ...argv: string[]): Promise<Ran> {
  const capture = captureStreams();
  const code = await run(argv, { readIo: fs, writeIo: fs, runner: new RecordingRunner(), streams: capture.streams });
  return { code, out: capture.stdout() + capture.stderr() };
}

/** `fudic new demo`, with whatever else is asked. */
async function app(...flags: string[]): Promise<MemoryFs> {
  const fs = new MemoryFs({}, ROOT);
  const ran = await cli(fs, 'new', 'demo', '--no-install', '--no-git', ...flags, '--cwd', ROOT);
  if (ran.code !== 0) throw new Error(ran.out);
  return fs;
}

const SW_JSON = renderTemplate('sw.json.tmpl', {});
const swFilesOf = (fs: MemoryFs): readonly string[] => fs.paths().filter((path) => /\/sw\.(json|headers)$/u.test(path));

describe('fudic g sw (CLI-38)', () => {
  it('gives an app without one the sw.json and sw.headers fudic new --sw writes', async () => {
    const fs = await app();
    expect(swFilesOf(fs)).toEqual([]);

    const ran = await cli(fs, 'g', 'sw', '--cwd', APP);
    expect(ran.code).toBe(0);
    expect(swFilesOf(fs)).toEqual(['demo/sw.headers', 'demo/sw.json']);
    expect(fs.at('demo/sw.json')).toBe(SW_JSON);
    expect(fs.at('demo/sw.headers')).toBe(HEADERS_TEMPLATES.sw);
    expect(ran.out).toContain('Service Worker for demo');
    expect(ran.out).toContain('sw.headers  the headers of /fudic-sw.js');

    // The same two files, byte for byte, as an app that started with it.
    const withSw = await app('--sw');
    expect(withSw.at('demo/sw.json')).toBe(fs.at('demo/sw.json'));
    expect(withSw.at('demo/sw.headers')).toBe(fs.at('demo/sw.headers'));
  });

  it('refuses with FUD0789 when the app has both, and --force writes them anew', async () => {
    const fs = await app('--sw');
    fs.write(`${APP}/sw.json`, '{ "shell": ["/"] }');

    const ran = await cli(fs, 'g', 'sw', '--cwd', APP);
    expect(ran.code).toBe(1);
    expect(ran.out).toContain('FUD0789: demo already has a Service Worker');
    expect(fs.at('demo/sw.json')).toBe('{ "shell": ["/"] }');

    expect((await cli(fs, 'g', 'sw', '--force', '--cwd', APP)).code).toBe(0);
    expect(fs.at('demo/sw.json')).toBe(SW_JSON);
  });

  it('keeps the one already there and writes the other', async () => {
    const fs = await app();
    fs.write(`${APP}/sw.json`, '{ "shell": ["/"] }');

    const ran = await cli(fs, 'g', 'sw', '--cwd', APP);
    expect(ran.code).toBe(0);
    expect(fs.at('demo/sw.json')).toBe('{ "shell": ["/"] }');
    expect(fs.at('demo/sw.headers')).toBe(HEADERS_TEMPLATES.sw);
    expect(ran.out).toContain('sw.json     kept as it was');
  });

  it('refuses a library with FUD0788 and writes nothing', async () => {
    const fs = new MemoryFs({}, ROOT);
    expect((await cli(fs, 'new', 'shop', '--workspace', '--lib', 'ui', '--no-install', '--no-git', '--cwd', ROOT)).code).toBe(0);
    const before = fs.paths();

    const ran = await cli(fs, 'g', 'sw', '--project', 'ui', '--cwd', `${ROOT}/shop`);
    expect(ran.code).toBe(1);
    expect(ran.out).toContain('FUD0788: ui is a library');
    expect(fs.paths()).toEqual(before);
  });

  it('answers what --project names, and nothing when it names no project', async () => {
    const fs = await app();
    expect((await cli(fs, 'g', 'sw', '--project', 'nope', '--cwd', APP)).code).toBe(1);
    expect(swFilesOf(fs)).toEqual([]);
  });
});
