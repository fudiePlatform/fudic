/**
 * `fudic dev` and `fudic preview` at the root of a workspace (BUG-50 §4.5, §6.9): every app on
 * one port, each under its base URL.
 *
 * Each app runs its OWN Vite — its config, its plugin, its version — on a free port nobody types,
 * started with the `vite` it has installed: `<app>/node_modules/vite`, with this Node and no shell,
 * so stopping it stops it on every platform. `preview` serves each app's `dist`, so it needs a
 * build first, which is the app's `build`. In front of them, `createProxy`.
 */

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { connect, createServer as createNetServer, type AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { createProxy, type ProxyServer, type ProxyTls } from './proxy.js';
import type { ServedApp } from '../workspace/bases.js';

export type ServeKind = 'dev' | 'preview';

/** The port the user opens: Vite's own, for `dev` and for `preview`. */
export const FRONT_PORT: Readonly<Record<ServeKind, number>> = { dev: 5173, preview: 4173 };

/** A running app server. */
export interface AppProcess {
  /** Stop it; resolves once it has exited, and what it held (its folder, its port) is free. */
  stop(): Promise<void>;
}

/** Which stream a line of an app's server came on. */
export type AppStream = 'out' | 'err';

/** What serving needs of the machine; the CLI gives the real one, a test a fake. */
/** The proxy, listening, and the port it got. */
export interface Listening {
  readonly server: ProxyServer;
  readonly port: number;
}

export interface ServeDeps {
  /** A port nothing listens on. */
  freePort(): Promise<number>;
  /**
   * Start `app`'s Vite (`dev`) or its `vite preview`, on `port`. Every line it writes is handed
   * to `line`, whole and without its newline.
   */
  start(app: ServedApp, kind: ServeKind, port: number, line: (text: string, stream: AppStream) => void, https?: boolean): AppProcess;
  /**
   * Resolves once something listens on `port`; rejects when nothing does in time. Listening, not
   * a page rendered: the URLs are said the moment they can be opened, and the first page is the
   * browser's to ask for (finding 172).
   */
  ready(port: number): Promise<void>;
  /**
   * Listen with the proxy on `port`, or on the next one when something else has it; resolves
   * with the server once it listens, and the port it took.
   */
  listen(server: ProxyServer, port: number): Promise<Listening>;
  /** Resolves when the user stops it: Ctrl-C. */
  stopped(): Promise<void>;
  out(text: string): void;
  err(text: string): void;
  /** Milliseconds, for the times the output says. */
  now(): number;
}

/** The width of the name column: every line of an app starts with its name, aligned. */
function nameWidth(apps: readonly ServedApp[]): number {
  return Math.max(8, ...apps.map((app) => app.name.length + 3));
}

/** A duration the way the terminal says it: `850 ms`, `2.1 s`. */
export function duration(ms: number): string {
  return ms < 1000 ? `${String(Math.round(ms))} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** The first line, said before anything starts: what is about to be served. */
export function serveHeading(kind: ServeKind, apps: readonly ServedApp[]): string {
  const count = apps.length === 1 ? '1 app' : `${apps.length} apps`;
  return `fudic ${kind} — ${count} on one port\n\n`;
}

/** The page `fudic guide show` opens in each app: the dev server's style guide (CLI-43). */
export const GUIDE_PAGE = '_guide';

/**
 * The lines §6.9 prints once every app answers, with how long it took and how to change it. With
 * `page`, each app's URL is that page's: `fudic guide show`.
 */
export function serveBanner(kind: ServeKind, apps: readonly ServedApp[], port: number, ms: number, page = '', https = false): string {
  const scheme = https ? 'https' : 'http';
  const width = nameWidth(apps);
  const ordered = [...apps].sort((a, b) => a.base.length - b.base.length || a.name.localeCompare(b.name));
  return [
    '',
    ...ordered.map((app) => `  ${app.name.padEnd(width)}${scheme}://localhost:${port}${app.base}${page}`),
    '',
    `  ready in ${duration(ms)} · Ctrl+C stops it · fudic ${page === '' ? kind : 'guide show'} --port <n> serves on another port`,
    '',
  ].join('\n');
}

/**
 * What Vite writes that says nothing here: its banner, which names the INTERNAL port nobody
 * should open, and its key hints, which no one can type into a server the CLI started.
 */
const VITE_NOISE = /^\s*$|VITE v\d|➜|press h|ready in \d|use --host to expose|Network: /u;

/** Strip the colours of a line, to read it — never to print it. */
const plain = (text: string): string => text.replace(/\u001b\[[0-9;]*m/gu, '');

/**
 * A deploy group `fudic preview` serves as its platform would (SDD-92 §4.9): one server for all
 * its apps, started once, behind the same proxy.
 */
export interface PreviewGroup {
  /** The paths of its apps, absolute, POSIX. */
  readonly paths: ReadonlySet<string>;
  /** Starts it on `port`; every line it writes is handed to `line`. */
  start(port: number, line: (text: string, stream: AppStream) => void): AppProcess;
}

/**
 * Serve every app until stopped; the exit code. With `tls` (`--https`, SDD-90 §3.4) the proxy
 * serves HTTPS and HTTP/2, and each app starts knowing it sits behind it (`FUDIC_FRONT=https`).
 * An app of one of `groups` is served by its group's server instead of its own `vite preview`.
 */
export async function serveWorkspace(
  kind: ServeKind,
  apps: readonly ServedApp[],
  port: number,
  deps: ServeDeps,
  page = '',
  tls?: ProxyTls,
  groups: readonly PreviewGroup[] = [],
): Promise<number> {
  const https = tls !== undefined;
  const running: AppProcess[] = [];
  const width = nameWidth(apps);
  const started = deps.now();
  try {
    deps.out(serveHeading(kind, apps));
    const backends = [];
    const groupPorts = new Map<PreviewGroup, number>();
    for (const app of apps) {
      const prefix = `  ${app.name.padEnd(width)}`;
      const say = (text: string, stream: AppStream): void => {
        if (VITE_NOISE.test(plain(text))) return;
        (stream === 'err' ? deps.err : deps.out)(`${prefix}${text}\n`);
      };
      const group = groups.find((g) => g.paths.has(app.path));
      let internal = group === undefined ? undefined : groupPorts.get(group);
      if (internal === undefined) {
        internal = await deps.freePort();
        if (group === undefined) running.push(deps.start(app, kind, internal, say, https));
        else {
          groupPorts.set(group, internal);
          running.push(group.start(internal, say));
          // One group at a time: two platform servers starting together pick the same free port
          // for their own sockets (wrangler dev: "Address already in use").
          await deps.ready(internal);
        }
      }
      deps.out(`${prefix}starting\n`);
      backends.push({ app, prefix, base: app.base, port: internal });
    }
    await Promise.all(
      backends.map(async (backend) => {
        await deps.ready(backend.port);
        deps.out(`${backend.prefix}started in ${duration(deps.now() - started)}\n`);
      }),
    );
    const { server, port: at } = await deps.listen(createProxy(backends, tls), port);
    // As Vite says it when its own port is taken: the banner below is the one to open.
    if (at !== port) deps.out(`\n  port ${port} is in use by another server: serving on ${at}\n`);
    deps.out(serveBanner(kind, apps, at, deps.now() - started, page, https));
    await deps.stopped();
    server.close();
    return 0;
  } finally {
    await Promise.all(running.map((app) => app.stop()));
  }
}

/**
 * Something listens on `port` of this machine, as the browser will reach it: `localhost` is
 * `::1` before `127.0.0.1`, and a listen on every address does not see a server on `::1` alone
 * (CLI-31). A machine without IPv6 refuses the probe of `::1` for another reason: not in use.
 */
async function inUse(port: number): Promise<boolean> {
  const taken = (host: string): Promise<boolean> =>
    new Promise((resolve) => {
      const probe = createNetServer();
      probe.once('error', (error: NodeJS.ErrnoException) => resolve(error.code === 'EADDRINUSE'));
      probe.listen({ port, host, exclusive: true }, () => probe.close(() => resolve(false)));
    });
  return (await taken('::1')) || (await taken('127.0.0.1'));
}

/** The real machine. */
export function nodeServeDeps(): ServeDeps {
  return {
    freePort: () =>
      new Promise((resolve, reject) => {
        const probe = createNetServer();
        probe.once('error', reject);
        probe.listen(0, '127.0.0.1', () => {
          // A TCP listen is always given an address with its port.
          const { port } = probe.address() as AddressInfo;
          probe.close(() => resolve(port));
        });
      }),
    start: (app, kind, port, line, https) => {
      const vite = join(dirname(createRequire(join(app.path, 'package.json')).resolve('vite/package.json')), 'bin', 'vite.js');
      const args = [vite, ...(kind === 'preview' ? ['preview'] : []), '--port', String(port), '--strictPort', '--host', '127.0.0.1'];
      // Piped, so every line can say which app it is; in colour when the terminal has colour and
      // the user did not turn it off — `NO_COLOR` is theirs, and Node warns when both are set.
      // Anything else is told no colour in so many words: Vite's `picocolors` paints on Windows
      // with no TTY, and a `FORCE_COLOR` of the environment would paint anywhere (BUG-52).
      const colour = process.stdout.isTTY && process.env['NO_COLOR'] === undefined;
      const { FORCE_COLOR: _forced, ...plain } = process.env;
      const painted = colour ? { ...process.env, FORCE_COLOR: '1' } : { ...plain, NO_COLOR: '1' };
      // Behind `--https`: the app trusts the proxy's headers and its cookies are `Secure` (SDD-90 §3.6).
      const env = https === true ? { ...painted, FUDIC_FRONT: 'https' } : painted;
      const child = spawn(process.execPath, args, { cwd: app.path, stdio: ['ignore', 'pipe', 'pipe'], env });
      createInterface({ input: child.stdout }).on('line', (text) => line(text, 'out'));
      createInterface({ input: child.stderr }).on('line', (text) => line(text, 'err'));
      // Listened for from the start, so a child that is already gone resolves it too.
      const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
      return {
        stop: () => {
          child.kill();
          return exited;
        },
      };
    },
    ready: async (port) => {
      const deadline = Date.now() + 60_000;
      const listening = (): Promise<boolean> =>
        new Promise((resolve) => {
          const socket = connect(port, '127.0.0.1');
          socket.once('connect', () => {
            socket.destroy();
            resolve(true);
          });
          socket.once('error', () => resolve(false));
        });
      while (Date.now() < deadline) {
        if (await listening()) return;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`nothing listened on port ${port} within 60 s`);
    },
    listen: async (server, port) => {
      // The probe misses a server on the wildcard on some systems (Windows does not refuse an
      // exclusive `::1` beside `::`), so the real `listen` is the last word: taken, the next one.
      const attempt = (at: number): Promise<boolean> =>
        new Promise((resolve, reject) => {
          const failed = (error: NodeJS.ErrnoException): void => {
            server.off('listening', listening);
            if (error.code === 'EADDRINUSE') resolve(false);
            else reject(error);
          };
          const listening = (): void => {
            server.off('error', failed);
            resolve(true);
          };
          server.once('error', failed);
          server.once('listening', listening);
          server.listen(at);
        });
      for (let at = port; ; at += 1) {
        if (!(await inUse(at)) && (await attempt(at))) return { server, port: at };
      }
    },
    // Ctrl-C, or whoever started it asking it to stop: either way the apps stop with it.
    stopped: () =>
      new Promise((resolve) => {
        process.once('SIGINT', () => resolve());
        process.once('SIGTERM', () => resolve());
      }),
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
    now: () => Date.now(),
  };
}
