/**
 * BUG-50 §4.5 — the real machine behind `fudic dev`: free ports, a real Vite started from the
 * app's own install and stopped with it, the wait for it to answer, the proxy's listen, Ctrl-C.
 */

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { nodeServeDeps } from '../../src/serve/workspace.js';
import type { ServedApp } from '../../src/workspace/bases.js';

const deps = nodeServeDeps();

/**
 * A real Vite starting cold: a few seconds alone, far more while other suites compile beside it.
 * What each wait gives a server to say its line, and what a test with two of them gets in all.
 */
const SLOW_START = 60_000;
const SLOW_TEST = 180_000;
let root: string;

beforeAll(() => {
  // An app as `g app` leaves it, reduced to what Vite needs: its package, its page, its `vite`.
  root = mkdtempSync(join(tmpdir(), 'fudic-serve-')).replace(/\\/gu, '/');
  writeFileSync(join(root, 'package.json'), '{ "name": "app", "private": true, "type": "module" }');
  writeFileSync(join(root, 'index.html'), '<!doctype html><title>app</title>');
  mkdirSync(join(root, 'dist'));
  writeFileSync(join(root, 'dist', 'index.html'), '<!doctype html><title>built</title>');
  mkdirSync(join(root, 'node_modules'));
  const vite = dirname(createRequire(import.meta.url).resolve('vite/package.json'));
  symlinkSync(vite, join(root, 'node_modules', 'vite'), 'junction');
});

afterAll(() => {
  // Retried: on Windows a Vite just killed holds its folder for a moment after it is gone.
  rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const app = (): ServedApp => ({ name: 'app', path: root, base: '/', port: 0 });

describe('nodeServeDeps', () => {
  it('finds a port nothing listens on', async () => {
    const port = await deps.freePort();
    expect(port).toBeGreaterThan(0);
    const server = createServer();
    await deps.listen(server, port);
    server.close();
  });

  it.each(['dev', 'preview'] as const)('starts the app\'s own Vite for %s, waits for it, and stops it', async (kind) => {
    const port = await deps.freePort();
    const lines: [string, string][] = [];
    // No TTY, whoever runs the tests: a terminal of their own would ask for colour.
    const tty = process.stdout.isTTY;
    process.stdout.isTTY = false;
    const running = deps.start(app(), kind, port, (text, stream) => lines.push([text, stream]));
    process.stdout.isTTY = tty;
    try {
      await deps.ready(port);
      const page = await (await fetch(`http://127.0.0.1:${port}/`)).text();
      expect(page).toContain(kind === 'dev' ? '<title>app</title>' : '<title>built</title>');
      // Its lines come back one by one, whole, with no newline and the stream they came on —
      // with no colour: this terminal is no TTY.
      await vi.waitFor(() => expect(lines.some(([text]) => text.includes(String(port)))).toBe(true));
      expect(lines.every(([text, stream]) => !text.includes('\n') && stream === 'out')).toBe(true);
      expect(lines.some(([text]) => text.includes('\u001b['))).toBe(false);
    } finally {
      await running.stop();
    }
  }, SLOW_TEST);

  it('turns colour off with no TTY, even where the child would paint anyway (BUG-52)', async () => {
    // `picocolors` paints on Windows with no TTY, and anywhere with `FORCE_COLOR`: the second is
    // the first on every system. The child gets `NO_COLOR=1` and no `FORCE_COLOR`.
    const port = await deps.freePort();
    const lines: [string, string][] = [];
    const tty = process.stdout.isTTY;
    process.stdout.isTTY = false;
    vi.stubEnv('NO_COLOR', undefined);
    vi.stubEnv('FORCE_COLOR', '1');
    const running = deps.start(app(), 'dev', port, (text, stream) => lines.push([text, stream]));
    process.stdout.isTTY = tty;
    vi.unstubAllEnvs();
    try {
      await deps.ready(port);
      await vi.waitFor(() => expect(lines.some(([text]) => text.includes(String(port)))).toBe(true), { timeout: SLOW_START });
      expect(lines.some(([text]) => text.includes('\u001b[')), JSON.stringify(lines)).toBe(false);
      expect(lines.some(([text]) => text.includes('NO_COLOR'))).toBe(false);
    } finally {
      await running.stop();
    }
  }, SLOW_TEST);

  it('in colour when the terminal has colour, and what goes to stderr comes back as err', async () => {
    const port = await deps.freePort();
    // Both ports before either server starts: asked for after `dev` starts, before it binds, the
    // free port can be the one `dev` is about to take.
    let other = await deps.freePort();
    while (other === port) other = await deps.freePort();
    const lines: [string, string][] = [];
    const tty = process.stdout.isTTY;
    process.stdout.isTTY = true;
    // A `NO_COLOR` of the machine running the tests would win over the colour asked for.
    vi.stubEnv('NO_COLOR', undefined);
    // `preview` with no build: Vite says so on stderr.
    const bare = mkdtempSync(join(tmpdir(), 'fudic-serve-bare-')).replace(/\\/gu, '/');
    writeFileSync(join(bare, 'package.json'), '{ "name": "bare", "private": true, "type": "module" }');
    mkdirSync(join(bare, 'node_modules'));
    symlinkSync(dirname(createRequire(import.meta.url).resolve('vite/package.json')), join(bare, 'node_modules', 'vite'), 'junction');
    const coloured = deps.start(app(), 'dev', port, (text, stream) => lines.push([text, stream]));
    const failing = deps.start({ name: 'bare', path: bare, base: '/', port: 0 }, 'preview', other, (text, stream) =>
      lines.push([text, stream]),
    );
    process.stdout.isTTY = tty;
    vi.unstubAllEnvs();
    try {
      await deps.ready(port);
      await vi.waitFor(() => expect(lines.some(([text]) => text.includes('\u001b[')), JSON.stringify(lines)).toBe(true), {
        timeout: SLOW_START,
      });
      await vi.waitFor(() => expect(lines.some(([, stream]) => stream === 'err'), JSON.stringify(lines)).toBe(true), {
        timeout: SLOW_START,
      });
    } finally {
      await Promise.all([coloured.stop(), failing.stop()]);
      rmSync(bare, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
    }
  }, SLOW_TEST);

  it('keeps the NO_COLOR of the user on a TTY: no colour forced, and no warning of Node about both', async () => {
    const port = await deps.freePort();
    const lines: [string, string][] = [];
    const tty = process.stdout.isTTY;
    process.stdout.isTTY = true;
    vi.stubEnv('NO_COLOR', '1');
    const running = deps.start(app(), 'dev', port, (text, stream) => lines.push([text, stream]));
    process.stdout.isTTY = tty;
    vi.unstubAllEnvs();
    try {
      await deps.ready(port);
      await vi.waitFor(() => expect(lines.some(([text]) => text.includes(String(port)))).toBe(true), { timeout: SLOW_START });
      expect(lines.some(([text]) => text.includes('\u001b['))).toBe(false);
      expect(lines.some(([text]) => text.includes('NO_COLOR'))).toBe(false);
    } finally {
      await running.stop();
    }
  }, SLOW_TEST);

  it('gives up when nothing listens in time', async () => {
    const port = await deps.freePort();
    vi.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValueOnce(0).mockReturnValue(120_000);
    await expect(deps.ready(port)).rejects.toThrow(`nothing listened on port ${port} within 60 s`);
  });

  it('is ready the moment something listens, before it has answered anything (finding 172)', async () => {
    const port = await deps.freePort();
    let asked = false;
    // A server that never answers: listening is what the probe waits for, not a page.
    const server = createServer(() => {
      asked = true;
    });
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
    try {
      await deps.ready(port);
      expect(asked).toBe(false);
    } finally {
      server.close();
    }
  });

  // CLI-31: `localhost` is `::1` before `127.0.0.1`; a server on either one has the port.
  // `::` is CLI-31: on Windows the probe on `::1` and `127.0.0.1` does not collide with a server on
  // the wildcard, so only the real `listen` finds the port taken.
  it.each(['::1', '127.0.0.1', '::'])('takes the next port when another server has it on %s', async (host) => {
    const port = await deps.freePort();
    const other = createServer();
    await new Promise<void>((resolve) => other.listen(port, host, () => resolve()));
    const proxy = createServer();
    try {
      const listening = await deps.listen(proxy, port);
      expect(listening.server).toBe(proxy);
      expect(listening.port).toBeGreaterThan(port);
    } finally {
      proxy.close();
      other.close();
    }
  });

  it('CLI-31: a listen that fails for any other reason than a taken port is an error, not the next port', async () => {
    const port = await deps.freePort();
    const proxy = createServer();
    const refused = Object.assign(new Error('listen EACCES: permission denied'), { code: 'EACCES' });
    const tried: number[] = [];
    const before = proxy.listenerCount('listening');
    proxy.listen = ((at: number) => {
      tried.push(at);
      queueMicrotask(() => proxy.emit('error', refused));
      return proxy;
    }) as typeof proxy.listen;
    await expect(deps.listen(proxy, port)).rejects.toBe(refused);
    expect(tried).toEqual([port]);
    // Nothing of that attempt is left listening on the server.
    expect(proxy.listenerCount('listening')).toBe(before);
  });

  it('CLI-31: a port the probe saw free and the real listen finds taken goes to the next one, on any system', async () => {
    // What Windows does with a server on the wildcard; elsewhere the probe already sees it.
    const port = await deps.freePort();
    const proxy = createServer();
    const taken = Object.assign(new Error('listen EADDRINUSE: address already in use'), { code: 'EADDRINUSE' });
    const tried: number[] = [];
    const before = proxy.listenerCount('error');
    proxy.listen = ((at: number) => {
      tried.push(at);
      queueMicrotask(() => proxy.emit(at === port ? 'error' : 'listening', taken));
      return proxy;
    }) as typeof proxy.listen;
    expect((await deps.listen(proxy, port)).port).toBe(port + 1);
    expect(tried).toEqual([port, port + 1]);
    // Nothing of either attempt is left waiting on the server.
    expect(proxy.listenerCount('error')).toBe(before);
  });

  it('takes the port it is given when nothing has it', async () => {
    const port = await deps.freePort();
    const proxy = createServer();
    expect((await deps.listen(proxy, port)).port).toBe(port);
    proxy.close();
  });

  it('rejects a port no server can have', async () => {
    await expect(deps.listen(createServer(), 70_000)).rejects.toThrow(/port/u);
  });

  it('is stopped by Ctrl-C, or by whoever started it', async () => {
    for (const signal of ['SIGINT', 'SIGTERM']) {
      const handlers = new Map<string, () => void>();
      vi.spyOn(process, 'once').mockImplementation(((event: string, handler: () => void) => {
        handlers.set(event, handler);
        return process;
      }) as typeof process.once);
      const stopped = deps.stopped();
      handlers.get(signal)?.();
      await expect(stopped).resolves.toBeUndefined();
      vi.restoreAllMocks();
    }
  });

  it('writes the banner on stdout', () => {
    const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    deps.out('fudic dev\n');
    expect(write).toHaveBeenCalledWith('fudic dev\n');
  });

  it('writes an app’s errors on stderr, and tells the time of the system', () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    deps.err('  web     boom\n');
    expect(write).toHaveBeenCalledWith('  web     boom\n');
    vi.spyOn(Date, 'now').mockReturnValue(1234);
    expect(deps.now()).toBe(1234);
  });
});

describe('nodeServeDeps with --https (SDD-90 §3.5)', () => {
  let front: string;

  beforeAll(() => {
    // An app whose config says what it was started with, as @fudic/vite reads it.
    front = mkdtempSync(join(tmpdir(), 'fudic-serve-front-')).replace(/\\/gu, '/');
    writeFileSync(join(front, 'package.json'), '{ "name": "front", "private": true, "type": "module" }');
    writeFileSync(join(front, 'index.html'), '<!doctype html><title>front</title>');
    writeFileSync(join(front, 'vite.config.js'), "console.log(`FUDIC_FRONT=${process.env.FUDIC_FRONT ?? 'none'}`);\nexport default {};\n");
    mkdirSync(join(front, 'node_modules'));
    symlinkSync(dirname(createRequire(import.meta.url).resolve('vite/package.json')), join(front, 'node_modules', 'vite'), 'junction');
  });

  afterAll(async () => {
    // A Vite just killed holds its folder on Windows until it has gone: wait for that, then remove.
    for (let tries = 0; ; tries++) {
      try {
        rmSync(front, { recursive: true, force: true });
        return;
      } catch (error) {
        if (tries === 40) throw error;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
  }, 20_000);

  it.each([
    [true, 'FUDIC_FRONT=https'],
    [false, 'FUDIC_FRONT=none'],
    [undefined, 'FUDIC_FRONT=none'],
  ] as const)('https %s: the app starts with %s', async (https, said) => {
    const port = await deps.freePort();
    const lines: string[] = [];
    vi.stubEnv('FUDIC_FRONT', undefined);
    const running = deps.start({ name: 'front', path: front, base: '/', port: 0 }, 'dev', port, (text) => lines.push(text), ...(https === undefined ? [] : [https]));
    vi.unstubAllEnvs();
    try {
      await deps.ready(port);
      await vi.waitFor(() => expect(lines.some((l) => l.startsWith('FUDIC_FRONT='))).toBe(true), { timeout: SLOW_START });
      expect(lines.filter((l) => l.startsWith('FUDIC_FRONT='))[0]).toBe(said);
    } finally {
      await running.stop();
    }
  }, SLOW_TEST);
});
