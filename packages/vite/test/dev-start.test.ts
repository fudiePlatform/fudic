/**
 * Dev's start (finding 172): the server listens before it reads the app, says what the app's
 * routes and links have to say once it listens — without stopping —, starts the live check after
 * its own start, and keeps its route table until something moves.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createLogger, createServer, type Plugin, type ViteDevServer } from 'vite';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type AddressInfo } from 'node:net';

/** How many live checkers dev started: none for a server closed before its start was done. */
const checkers = vi.hoisted(() => ({ started: 0, before: undefined as (() => void) | undefined }));
vi.mock('../src/live-checker.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/live-checker.js')>();
  return {
    ...actual,
    startLiveChecker: (...args: Parameters<typeof actual.startLiveChecker>) => {
      checkers.started += 1;
      checkers.before?.();
      return actual.startLiveChecker(...args);
    },
  };
});

const { fudic } = await import('../src/index.js');
const { runtimeAlias, writeTypecheckConfig } = await import('./helpers/alias.js');
const { SW_ID } = await import('../src/constants.js');

const LAYOUT = '<!DOCTYPE html>\n<html>\n<head>@RenderHead()</head>\n<body>@RenderBody()</body>\n</html>\n';
const page = (body: string): string => `<link rel="layout" href="./_layout.fud">\n<head><title>t</title></head>\n${body}\n`;

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/**
 * A project with an index, a route whose component link names a package nobody installed
 * (FUD0760, an error of the link check), and a sheet of its own no component adopts (FUD0742, a
 * warning).
 */
function project(): string {
  const root = mkdtempSync(join(tmpdir(), 'fudic-dev-start-'));
  roots.push(root);
  writeTypecheckConfig(root);
  mkdirSync(join(root, 'src', 'routes'), { recursive: true });
  writeFileSync(join(root, 'src', 'routes', '_layout.fud'), LAYOUT);
  writeFileSync(join(root, 'src', 'routes', 'index.fud'), page('<h1>inicio</h1>'));
  writeFileSync(
    join(root, 'src', 'routes', 'roto.fud'),
    '<link rel="layout" href="./_layout.fud">\n<link rel="component" href="@nope/no-esta.fud">\n<head><title>r</title></head>\n<p>roto</p>\n',
  );
  writeFileSync(join(root, 'panel.css'), '.panel { padding: 0; }\n');
  writeFileSync(join(root, 'fudic.json'), JSON.stringify({ id: 'start', styles: { panel: 'panel.css' } }));
  return root;
}

async function serve(root: string, said: string[], plugins: readonly Plugin[] = []): Promise<{ server: ViteDevServer; origin: string }> {
  const logger = createLogger('info');
  logger.error = (message) => void said.push(`error ${message}`);
  logger.warn = (message) => void said.push(`warn ${message}`);
  logger.info = (message) => void said.push(`info ${message}`);
  const server = await createServer({
    root,
    configFile: false,
    customLogger: logger,
    plugins: [fudic(), ...plugins],
    resolve: { alias: { ...runtimeAlias } },
    server: { port: 0, host: '127.0.0.1' },
  });
  await server.listen();
  const { port } = server.httpServer!.address() as AddressInfo;
  return { server, origin: `http://127.0.0.1:${port}` };
}

describe('dev start (finding 172)', () => {
  let server: ViteDevServer;
  let origin: string;
  let root: string;
  const said: string[] = [];

  beforeAll(async () => {
    root = project();
    ({ server, origin } = await serve(root, said));
  }, 60_000);

  afterAll(async () => {
    await server.close();
  });

  it('does not watch what fudic writes under .fudic', () => {
    expect(server.config.server.watch?.ignored).toEqual(expect.arrayContaining(['**/.fudic/**']));
  });

  it('says what the links and the sheets have to say once it listens, and goes on serving', async () => {
    await vi.waitFor(() => expect(said.some((line) => line.startsWith('error') && line.includes('FUD0760'))).toBe(true), {
      timeout: 30_000,
    });
    expect(said.some((line) => line.startsWith('warn') && line.includes('FUD0742'))).toBe(true);
    const home = await fetch(`${origin}/`, { headers: { accept: 'text/html' } });
    expect(home.status).toBe(200);
    expect(await home.text()).toContain('inicio');
  });

  it('answers two pages at once', async () => {
    const both = await Promise.all(['/', '/roto'].map((path) => fetch(`${origin}${path}`, { headers: { accept: 'text/html' } })));
    expect(both.map((res) => res.status)).toEqual([200, 200]);
  });

  it('starts the live check after its own start', async () => {
    await vi.waitFor(() => expect(checkers.started).toBeGreaterThanOrEqual(1), { timeout: 30_000 });
  });

  it('serves its coordinator once the graphs are resolved', async () => {
    const main = await fetch(`${origin}/fudic-main.js`);
    expect(main.status).toBe(200);
    expect(await main.text()).toContain('$hydrate(');
  });

  it('a route written a moment ago is routable at once, and one deleted is gone', async () => {
    const nuevo = join(root, 'src', 'routes', 'nuevo.fud');
    // Asked twice before, so the table is the kept one when the file appears.
    expect((await fetch(`${origin}/nuevo`, { headers: { accept: 'text/html' } })).status).toBe(404);
    expect((await fetch(`${origin}/nuevo`, { headers: { accept: 'text/html' } })).status).toBe(404);
    writeFileSync(nuevo, page('<p>nuevo</p>'));
    const found = await fetch(`${origin}/nuevo`, { headers: { accept: 'text/html' } });
    expect(found.status).toBe(200);
    expect(await found.text()).toContain('nuevo');
    rmSync(nuevo);
    await vi.waitFor(async () => expect((await fetch(`${origin}/nuevo`, { headers: { accept: 'text/html' } })).status).toBe(404), {
      timeout: 10_000,
    });
  });
});

describe('a file deleted during the start', () => {
  it('is said, and dev goes on', async () => {
    const root = project();
    const said: string[] = [];
    checkers.before = () => rmSync(join(root, 'src', 'routes', 'roto.fud'));
    const { server, origin } = await serve(root, said);
    try {
      await vi.waitFor(() => expect(said.some((line) => line.includes("dev's start failed") && line.includes('roto.fud'))).toBe(true), {
        timeout: 30_000,
      });
      expect((await fetch(`${origin}/`, { headers: { accept: 'text/html' } })).status).toBe(200);
    } finally {
      checkers.before = undefined;
      await server.close();
    }
  }, 60_000);
});

describe('a script fudic serves, asked during the start', () => {
  it('comes before the background resolution: the start waits until the worker is answered', async () => {
    // The worker's module, held until the test lets it go: while it is being answered the
    // background resolution steps aside, and the start — which ends by starting the live
    // check — is not done.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const holdWorker: Plugin = {
      name: 'hold-worker',
      async transform(code, id) {
        if (id !== SW_ID) return null;
        await held;
        return code;
      },
    };
    const before = checkers.started;
    const { server, origin } = await serve(project(), [], [holdWorker]);
    try {
      const worker = fetch(`${origin}/fudic-sw.js`);
      await new Promise((resolve) => setTimeout(resolve, 1500));
      expect(checkers.started).toBe(before);
      release();
      expect((await worker).status).toBe(200);
      await vi.waitFor(() => expect(checkers.started).toBe(before + 1), { timeout: 30_000 });
    } finally {
      release();
      await server.close();
    }
  }, 60_000);
});

describe('a dev server closed before its start is done', () => {
  it('starts no live check: nobody would stop it', async () => {
    const before = checkers.started;
    const { server } = await serve(project(), []);
    await server.close();
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(checkers.started).toBe(before);
  });
});
