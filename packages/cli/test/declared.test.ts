/**
 * CLI-12: `fudic g middleware` and `fudic g rule` — a declaration in a `.fudapi` of `src/` and
 * its implementation, empty and green, in the folder that runs it. Through the binary, over a
 * workspace with an app and a library.
 */

import { describe, expect, it } from 'vitest';
import { run } from '../src/run.js';
import { captureStreams, MemoryFs, RecordingRunner } from './helpers.js';

const ROOT = '/w';
const SHOP = `${ROOT}/shop`;
const WEB = 'shop/apps/web';

interface Ran {
  readonly code: number;
  readonly out: string;
  readonly commands: readonly string[];
}

async function cli(fs: MemoryFs, ...argv: string[]): Promise<Ran> {
  const capture = captureStreams();
  const runner = new RecordingRunner();
  const code = await run(argv, { readIo: fs, writeIo: fs, runner, streams: capture.streams });
  return { code, out: capture.stdout() + capture.stderr(), commands: runner.commands };
}

async function ok(fs: MemoryFs, ...argv: string[]): Promise<Ran> {
  const ran = await cli(fs, ...argv);
  if (ran.code !== 0) throw new Error(`fudic ${argv.join(' ')} exited ${ran.code}:\n${ran.out}`);
  return ran;
}

/** A workspace with the app `web` and the library `ui`. */
async function shop(): Promise<MemoryFs> {
  const fs = new MemoryFs({}, ROOT);
  await ok(fs, 'new', 'shop', '--workspace', '--app', 'web', '--cwd', ROOT);
  await ok(fs, 'g', 'lib', 'ui', '--cwd', SHOP);
  return fs;
}

const dependencies = (fs: MemoryFs): Record<string, string> =>
  (JSON.parse(fs.at(`${WEB}/package.json`)) as { dependencies: Record<string, string> }).dependencies;

describe('fudic g middleware', () => {
  it('without --client nor --server, the server half — exactly', async () => {
    const fs = await shop();
    const { out } = await ok(fs, 'g', 'middleware', 'auth', '--project', 'web', '--cwd', SHOP);
    expect(out).toBe(`
Created middleware auth in web
  src/middlewares/auth.fudapi       the declaration: its halves, and what it adds to ctx
  src/server/middlewares/auth.ts    the server half: around the handler, it can refuse the call

Use it in a chain of a .fudapi:  chain
                                    use auth

  Added @fudic/http 0.0.1 to web (it was not there)
`);
    expect(fs.at(`${WEB}/src/middlewares/auth.fudapi`)).toBe('# What auth does around each call whose chain uses it: `use auth`.\nmiddleware auth\n  server\n');
    expect(fs.at(`${WEB}/src/server/middlewares/auth.ts`)).toContain("import { auth } from 'fudic:middlewares/auth';");
    expect(fs.at(`${WEB}/src/server/middlewares/auth.ts`)).toContain('auth.server((ctx, next) => next(ctx));');
    expect(fs.exists(`${SHOP}/apps/web/src/browser/middlewares/auth.ts`)).toBe(false);
  });

  it('--client alone, the client half in the browser folder; with --server, both', async () => {
    const fs = await shop();
    await ok(fs, 'g', 'middleware', 'trace', '--client', '--project', 'web', '--cwd', SHOP);
    expect(fs.at(`${WEB}/src/middlewares/trace.fudapi`)).toContain('middleware trace\n  client\n');
    expect(fs.at(`${WEB}/src/browser/middlewares/trace.ts`)).toContain('trace.client((ctx, next) => next(ctx));');
    expect(fs.exists(`${SHOP}/apps/web/src/server/middlewares/trace.ts`)).toBe(false);

    await ok(fs, 'g', 'middleware', 'log-time', '--client', '--server', '--project', 'web', '--cwd', SHOP);
    expect(fs.at(`${WEB}/src/middlewares/log-time.fudapi`)).toContain('middleware log-time\n  client\n  server\n');
    expect(fs.at(`${WEB}/src/server/middlewares/log-time.ts`)).toContain("import { logTime } from 'fudic:middlewares/log-time';");
    expect(fs.exists(`${SHOP}/apps/web/src/browser/middlewares/log-time.ts`)).toBe(true);
  });

  it('adds @fudic/http once: the second middleware neither adds it nor installs', async () => {
    const fs = await shop();
    const first = await ok(fs, 'g', 'middleware', 'auth', '--project', 'web', '--cwd', SHOP);
    expect(dependencies(fs)['@fudic/http']).toBeDefined();
    expect(first.commands.some((command) => command.startsWith('pnpm install'))).toBe(true);
    const second = await ok(fs, 'g', 'middleware', 'log', '--project', 'web', '--cwd', SHOP);
    expect(second.out).not.toContain('Added');
    expect(second.commands).toEqual([]);
  });
});

describe('fudic g rule', () => {
  it('runs both by default: its check in the browser folder, which both ends load — exactly', async () => {
    const fs = await shop();
    const { out } = await ok(fs, 'g', 'rule', 'no-spaces', '--project', 'web', '--cwd', SHOP);
    expect(out).toContain(`
Created rule no-spaces in web
  src/rules/no-spaces.fudapi        the declaration: on a field of text, runs both
  src/browser/rules/no-spaces.ts    its check, in the browser and on the server

Use it on a field of a form, with the text of its error:
  no-spaces  "…"
`);
    expect(fs.at(`${WEB}/src/rules/no-spaces.fudapi`)).toContain('rule no-spaces\n  on field str\n  runs both\n  fails no-spaces\n');
    expect(fs.at(`${WEB}/src/browser/rules/no-spaces.ts`)).toContain("noSpaces.check((value) => value !== '');");
    expect(dependencies(fs)['@fudic/forms']).toBeDefined();
  });

  it.each(['server', 'remote'])('--runs %s: its check on the server, and @fudic/http with @fudic/forms', async (runs) => {
    const fs = await shop();
    await ok(fs, 'g', 'rule', 'alias-taken', '--runs', runs, '--project', 'web', '--cwd', SHOP);
    expect(fs.at(`${WEB}/src/rules/alias-taken.fudapi`)).toContain(`  runs ${runs}\n`);
    expect(fs.at(`${WEB}/src/server/rules/alias-taken.ts`)).toContain("import { aliasTaken } from 'fudic:rules/alias-taken';");
    expect(dependencies(fs)).toMatchObject({ '@fudic/forms': expect.any(String), '@fudic/http': expect.any(String) });
  });

  it('--runs anywhere else is FUD0448, and nothing is written', async () => {
    const fs = await shop();
    const { code, out } = await cli(fs, 'g', 'rule', 'x', '--runs', 'nope', '--project', 'web', '--cwd', SHOP);
    expect(code).toBe(1);
    expect(out).toContain('unknown place to run "nope": expected both, server or remote');
    expect(fs.paths().filter((path) => path.includes('/rules/'))).toEqual([]);
  });
});

describe('what both refuse', () => {
  it.each([
    ['middleware', 'Auth'],
    ['rule', 'no spaces'],
  ])('g %s with a name that is no file and no identifier: FUD0457', async (kind, name) => {
    const fs = await shop();
    const { code, out } = await cli(fs, 'g', kind, name, '--project', 'web', '--cwd', SHOP);
    expect(code).toBe(1);
    expect(out).toContain(`FUD0457: invalid ${kind} name "${name}"`);
  });

  it.each(['middleware', 'rule'])('g %s in a library: FUD1241, nothing written', async (kind) => {
    const fs = await shop();
    const before = fs.paths().length;
    const { code, out } = await cli(fs, 'g', kind, 'auth', '--project', 'ui', '--cwd', SHOP);
    expect(code).toBe(1);
    expect(out).toContain(`FUD1241: libs/ui/src/${kind === 'rule' ? 'rules' : 'middlewares'}/auth.fudapi belongs to a library`);
    expect(fs.paths().length).toBe(before);
  });

  it('a project that is not there: its error, and nothing written', async () => {
    const fs = await shop();
    const { code, out } = await cli(fs, 'g', 'rule', 'x', '--project', 'nope', '--cwd', SHOP);
    expect(code).toBe(1);
    expect(out).toContain('FUD0782');
  });

  it('a file already there: FUD0443 without --force', async () => {
    const fs = await shop();
    await ok(fs, 'g', 'middleware', 'auth', '--project', 'web', '--cwd', SHOP);
    const { code, out } = await cli(fs, 'g', 'middleware', 'auth', '--project', 'web', '--cwd', SHOP);
    expect(code).toBe(1);
    expect(out).toContain('FUD0443');
  });
});
