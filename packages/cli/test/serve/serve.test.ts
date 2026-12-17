/**
 * BUG-50 §4.5, §6.9 — `fudic dev` and `fudic preview`: which apps, under which base, and what
 * is said once every one answers. The machine is a fake here; `proxy.test.ts` and
 * `node-deps.test.ts` exercise the real one.
 */

import type { Server } from 'node:http';
import { describe, expect, it } from 'vitest';
import { run } from '../../src/run.js';
import { appsToServe } from '../../src/serve/apps.js';
import {
  duration,
  serveBanner,
  serveHeading,
  serveWorkspace,
  type AppProcess,
  type AppStream,
  type PreviewGroup,
  type ServeDeps,
  type ServeKind,
} from '../../src/serve/workspace.js';
import { appFor, DEV_PORT, mainApp, normalizeBase, servedApps, type ServedApp } from '../../src/workspace/bases.js';
import { captureStreams, MemoryFs, RecordingRunner } from '../helpers.js';
import type { Project } from '../../src/workspace/discover.js';

const ROOT = '/w';
const WORKSPACE = { 'pnpm-workspace.yaml': "packages:\n  - 'apps/*'\n  - 'libs/*'\n", 'package.json': '{"name":"shop","private":true}' };
const app = (name: string, vite?: string): Record<string, string> => ({
  [`apps/${name}/fudic.json`]: JSON.stringify({ id: name, kind: 'app', prefix: name }),
  ...(vite === undefined ? {} : { [`apps/${name}/vite.config.ts`]: vite }),
});
const LIB = { 'libs/ui/fudic.json': '{"kind":"lib","prefix":"ui"}' };
const ADMIN_VITE = "export default defineConfig({\n  base: '/admin/',\n  server: { port: 5174 },\n  plugins: [fudic()],\n});\n";

function shop(extra: Readonly<Record<string, string>> = {}): MemoryFs {
  return new MemoryFs({ ...WORKSPACE, ...app('web', 'export default {}'), ...app('admin', ADMIN_VITE), ...LIB, ...extra }, ROOT);
}

describe('where each app is served', () => {
  it('normalizes a base however it is written', () => {
    expect(normalizeBase('admin')).toBe('/admin/');
    expect(normalizeBase('/admin')).toBe('/admin/');
    expect(normalizeBase('admin/')).toBe('/admin/');
    expect(normalizeBase('//a/b//')).toBe('/a/b/');
    expect(normalizeBase('')).toBe('/');
    expect(normalizeBase('/')).toBe('/');
  });

  it('reads base and port from each app\'s vite.config.ts, with Vite\'s defaults, apps only, longest base first', () => {
    const fs = shop(app('blog', 'export default { base: "/blog/" }'));
    const project = (name: string, kind: 'app' | 'lib'): Project =>
      ({ name, path: `${ROOT}/${kind === 'app' ? 'apps' : 'libs'}/${name}`, config: { kind } }) as unknown as Project;
    const apps = servedApps([project('web', 'app'), project('ui', 'lib'), project('blog', 'app'), project('admin', 'app'), project('none', 'app')], fs);
    expect(apps.map(({ name, base, port }) => ({ name, base, port }))).toEqual([
      { name: 'admin', base: '/admin/', port: 5174 },
      { name: 'blog', base: '/blog/', port: DEV_PORT },
      { name: 'none', base: '/', port: DEV_PORT },
      { name: 'web', base: '/', port: DEV_PORT },
    ]);
  });

  it('sends a path to the app with the longest base it starts with', () => {
    const apps = [{ base: '/' }, { base: '/admin/' }, { base: '/admin/reports/' }];
    expect(appFor(apps, '/admin/reports/x')).toEqual({ base: '/admin/reports/' });
    expect(appFor(apps, '/admin/x')).toEqual({ base: '/admin/' });
    expect(appFor(apps, '/admin')).toEqual({ base: '/admin/' });
    expect(appFor(apps, '/administrator')).toEqual({ base: '/' });
    expect(appFor([{ base: '/admin/' }], '/other')).toBeUndefined();
  });
});

describe('which apps fudic dev serves', () => {
  it('from the workspace, or a folder that holds apps: every app under it', () => {
    for (const cwd of [ROOT, `${ROOT}/apps`, `${ROOT}/apps/`]) {
      const { apps, errors } = appsToServe('dev', { cwd, force: false }, shop());
      expect(errors).toEqual([]);
      expect(apps.map((a) => `${a.name} ${a.base}`)).toEqual(['admin /admin/', 'web /']);
    }
  });

  it('inside an app, anywhere in it: that app alone (finding 8 of the CLI)', () => {
    for (const cwd of [`${ROOT}/apps/web`, `${ROOT}/apps/web/src/routes`]) {
      expect(appsToServe('dev', { cwd, force: false }, shop()).apps.map((a) => a.name), cwd).toEqual(['web']);
    }
  });

  it('in a monorepo, only the apps under the folder: not those of another part of the repository', () => {
    const repo = shop({
      // The workspace lists them: a folder pnpm does not list is no project (CLI-5).
      'pnpm-workspace.yaml': "packages:\n  - 'apps/*'\n  - 'libs/*'\n  - 'web/apps/*'\n",
      'web/apps/site/fudic.json': JSON.stringify({ id: 'site', kind: 'app', prefix: 'site' }),
      'web/apps/mcp/fudic.json': JSON.stringify({ id: 'mcp', kind: 'app', prefix: 'mcp' }),
      'web/apps/mcp/vite.config.ts': "export default { base: '/mcp/' }",
    });
    const { apps } = appsToServe('dev', { cwd: `${ROOT}/web/apps`, force: false }, repo);
    expect(apps.map((a) => `${a.name} ${a.base}`)).toEqual(['mcp /mcp/', 'site /']);
  });

  it('FUD0453 from a folder with no app under it', () => {
    expect(appsToServe('dev', { cwd: `${ROOT}/libs`, force: false }, shop()).errors.map((e) => e.code)).toEqual(['FUD0453']);
  });

  it('with --project, that one alone', () => {
    const { apps } = appsToServe('dev', { cwd: ROOT, force: false, project: 'admin' }, shop());
    expect(apps.map((a) => a.name)).toEqual(['admin']);
  });

  it('outside a workspace, the app it runs in', () => {
    const fs = new MemoryFs(app('solo'), ROOT);
    const { apps } = appsToServe('dev', { cwd: `${ROOT}/apps/solo`, force: false }, fs);
    expect(apps.map((a) => `${a.name} ${a.base} ${a.port}`)).toEqual(['solo / 5173']);
  });

  it('FUD0453 when there is no app: a workspace of libraries, or --project naming one', () => {
    const libs = new MemoryFs({ ...WORKSPACE, ...LIB }, ROOT);
    expect(appsToServe('dev', { cwd: ROOT, force: false }, libs).errors.map((e) => e.code)).toEqual(['FUD0453']);
    expect(appsToServe('dev', { cwd: ROOT, force: false, project: 'ui' }, shop()).errors.map((e) => e.code)).toEqual(['FUD0453']);
  });

  it('the project errors outside every project, and for a --project nobody has', () => {
    expect(appsToServe('dev', { cwd: '/elsewhere', force: false }, new MemoryFs({}, ROOT)).errors.map((e) => e.code)).toEqual(['FUD0781']);
    expect(appsToServe('dev', { cwd: ROOT, force: false, project: 'nope' }, shop()).errors.map((e) => e.code)).toEqual(['FUD0782']);
  });

  it('preview: FUD0454 for each app with nothing built', () => {
    const { errors } = appsToServe('preview', { cwd: ROOT, force: false }, shop({ 'apps/web/dist/index.html': '<!doctype html>' }));
    expect(errors.map((e) => e.code)).toEqual(['FUD0454']);
    expect(errors[0]?.message).toContain('"admin"');
    expect(appsToServe('dev', { cwd: ROOT, force: false }, shop()).errors).toEqual([]);
  });
});

const served = (name: string, base: string): ServedApp => ({ name, path: `${ROOT}/apps/${name}`, base, port: 0 });

describe('the heading and the banner (§6.9, BUG-51)', () => {
  it('the heading says what is about to be served, before anything starts', () => {
    expect(serveHeading('dev', [served('admin', '/admin/'), served('web', '/')])).toBe('fudic dev — 2 apps on one port\n\n');
    expect(serveHeading('preview', [served('web', '/')])).toBe('fudic preview — 1 app on one port\n\n');
  });

  it('lists every app on the one port, shortest base first, and how long it took — exactly', () => {
    expect(serveBanner('dev', [served('admin', '/admin/'), served('web', '/')], 5173, 2100)).toBe(`
  web     http://localhost:5173/
  admin   http://localhost:5173/admin/

  ready in 2.1 s · Ctrl+C stops it · fudic dev --port <n> serves on another port
`);
  });

  it('with a page, points every app at it and names fudic guide show (CLI-43)', () => {
    expect(serveBanner('dev', [served('admin', '/admin/'), served('web', '/')], 5173, 2100, '_guide')).toBe(`
  web     http://localhost:5173/_guide
  admin   http://localhost:5173/admin/_guide

  ready in 2.1 s · Ctrl+C stops it · fudic guide show --port <n> serves on another port
`);
  });

  it('widens for a long name, orders a tie by name, and names its own command', () => {
    expect(serveBanner('preview', [served('web', '/')], 4173, 850)).toBe(
      '\n  web     http://localhost:4173/\n\n  ready in 850 ms · Ctrl+C stops it · fudic preview --port <n> serves on another port\n',
    );
    expect(serveBanner('dev', [served('storefront', '/b/'), served('back', '/a/')], 1, 0)).toContain(
      '  back         http://localhost:1/a/\n  storefront   http://localhost:1/b/\n',
    );
  });
});

describe('duration', () => {
  it.each([
    [0, '0 ms'],
    [850, '850 ms'],
    [849.6, '850 ms'],
    [999, '999 ms'],
    [1000, '1.0 s'],
    [2149, '2.1 s'],
    [61_000, '61.0 s'],
  ])('%d ms is «%s»', (ms, said) => {
    expect(duration(ms)).toBe(said);
  });
});

/** A machine that records what was asked of it. */
function fakeDeps(
  options: {
    readonly failReady?: boolean;
    /** How many ports after the one asked for are in use. */
    readonly taken?: number;
    /** What each app's Vite writes, by app name, the moment it starts. */
    readonly lines?: Readonly<Record<string, readonly (readonly [string, AppStream])[]>>;
    /** What `now()` answers, one after another; then the last. */
    readonly times?: readonly number[];
  } = {},
) {
  const log: string[] = [];
  let next = 41000;
  let stop: () => void = () => undefined;
  const stoppedOnce = new Promise<void>((resolve) => {
    stop = resolve;
  });
  const times = [...(options.times ?? [0])];
  const deps: ServeDeps = {
    freePort: () => Promise.resolve(next++),
    start: (a: ServedApp, kind: ServeKind, port: number, line): AppProcess => {
      log.push(`start ${kind} ${a.name} ${port}`);
      for (const [text, stream] of options.lines?.[a.name] ?? []) line(text, stream);
      return {
        stop: () => {
          log.push(`stop ${a.name}`);
          return Promise.resolve();
        },
      };
    },
    ready: (port, base) => {
      log.push(`ready ${port} ${base}`);
      return options.failReady === true ? Promise.reject(new Error('nothing answered')) : Promise.resolve();
    },
    listen: (server: Server, port: number) => {
      log.push(`listen ${port}`);
      return Promise.resolve({ server: { close: () => log.push('close') } as unknown as Server, port: port + (options.taken ?? 0) });
    },
    stopped: () => stoppedOnce,
    out: (text) => log.push(`out ${text}`),
    err: (text) => log.push(`err ${text}`),
    now: () => (times.length > 1 ? times.shift()! : times[0]!),
  };
  return { deps, log, stop: () => stop() };
}

describe('serveWorkspace', () => {
  it('says what it serves, starts every app on a port of its own, says when each is up, listens, and stops them with it', async () => {
    const apps = [served('admin', '/admin/'), served('web', '/')];
    const machine = fakeDeps({ times: [0, 850, 1200, 2100] });
    const serving = serveWorkspace('dev', apps, 5173, machine.deps);
    await new Promise((resolve) => setTimeout(resolve, 10));
    machine.stop();
    expect(await serving).toBe(0);
    expect(machine.log).toEqual([
      'out fudic dev — 2 apps on one port\n\n',
      'start dev admin 41000',
      'out   admin   starting\n',
      'start dev web 41001',
      'out   web     starting\n',
      'ready 41000 /admin/',
      'ready 41001 /',
      'out   admin   started in 850 ms\n',
      'out   web     started in 1.2 s\n',
      'listen 5173',
      `out ${serveBanner('dev', apps, 5173, 2100)}`,
      'close',
      'stop admin',
      'stop web',
    ]);
  });

  it('says the page it was asked to point at in its banner', async () => {
    const machine = fakeDeps({ times: [0] });
    const serving = serveWorkspace('dev', [served('web', '/')], 5173, machine.deps, '_guide');
    await new Promise((resolve) => setTimeout(resolve, 10));
    machine.stop();
    expect(await serving).toBe(0);
    expect(machine.log).toContain(`out ${serveBanner('dev', [served('web', '/')], 5173, 0, '_guide')}`);
  });

  it('hands on what each Vite writes, under its app’s name and on its own stream', async () => {
    const machine = fakeDeps({
      lines: {
        web: [
          ['[vite] page reload src/routes/index.fud', 'out'],
          ['fudic: the typecheck is clean (850 ms)', 'out'],
          ['Error: something broke', 'err'],
        ],
      },
    });
    const serving = serveWorkspace('dev', [served('web', '/')], 5173, machine.deps);
    await new Promise((resolve) => setTimeout(resolve, 10));
    machine.stop();
    await serving;
    expect(machine.log.filter((l) => l.includes('[vite]') || l.includes('typecheck') || l.includes('broke'))).toEqual([
      'out   web     [vite] page reload src/routes/index.fud\n',
      'out   web     fudic: the typecheck is clean (850 ms)\n',
      'err   web     Error: something broke\n',
    ]);
  });

  it('drops Vite’s banner and key hints — read without colours, printed with them', async () => {
    const noise: (readonly [string, AppStream])[] = [
      ['', 'out'],
      ['   ', 'out'],
      ['  \u001b[32m\u001b[1mVITE\u001b[22m v8.0.3\u001b[39m  \u001b[2mready in \u001b[0m\u001b[1m412\u001b[22m ms\u001b[0m', 'out'],
      ['  \u001b[32m➜\u001b[39m  \u001b[1mLocal\u001b[22m:   http://127.0.0.1:41000/', 'out'],
      ['  ➜  Network: use --host to expose', 'out'],
      ['  ➜  press h + enter to show help', 'out'],
      ['ready in 300 ms', 'err'],
    ];
    const machine = fakeDeps({ lines: { web: [...noise, ['\u001b[31mkept\u001b[39m', 'err']] } });
    const serving = serveWorkspace('dev', [served('web', '/')], 5173, machine.deps);
    await new Promise((resolve) => setTimeout(resolve, 10));
    machine.stop();
    await serving;
    expect(machine.log.filter((l) => l.startsWith('err '))).toEqual(['err   web     \u001b[31mkept\u001b[39m\n']);
    expect(machine.log.filter((l) => l.includes('VITE') || l.includes('➜') || l.includes('412'))).toEqual([]);
  });

  it('says the port it serves on when the one asked for is taken (CLI-31)', async () => {
    const apps = [served('web', '/')];
    const machine = fakeDeps({ times: [0, 850, 900], taken: 1 });
    const serving = serveWorkspace('preview', apps, 4173, machine.deps);
    await new Promise((resolve) => setTimeout(resolve, 10));
    machine.stop();
    expect(await serving).toBe(0);
    expect(machine.log).toContain('out \n  port 4173 is in use by another server: serving on 4174\n');
    expect(machine.log).toContain(`out ${serveBanner('preview', apps, 4174, 900)}`);
  });

  it('deploy groups: one server per group for all its apps, each started once the one before answers', async () => {
    const machine = fakeDeps();
    const group = (name: string, apps: readonly string[]): PreviewGroup => ({
      paths: new Set(apps.map((app) => `${ROOT}/apps/${app}`)),
      start: (port) => {
        machine.log.push(`group ${name} ${port}`);
        return { stop: () => Promise.resolve() };
      },
    });
    const apps = [served('tienda', '/'), served('admin', '/admin/'), served('blog', '/blog/'), served('web', '/web/')];
    const serving = serveWorkspace('preview', apps, 4173, machine.deps, '', undefined, [group('shop', ['tienda', 'blog']), group('admin', ['admin'])]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    machine.stop();
    expect(await serving).toBe(0);
    const order = machine.log.filter((l) => /^(group|ready|start) /u.test(l));
    expect(order.slice(0, 5)).toEqual(['group shop 41000', 'ready 41000 /', 'group admin 41001', 'ready 41001 /admin/', 'start preview web 41002']);
  });

  it('stops what it started when an app never answers', async () => {
    const machine = fakeDeps({ failReady: true });
    await expect(serveWorkspace('preview', [served('web', '/')], 4173, machine.deps)).rejects.toThrow('nothing answered');
    expect(machine.log).toEqual([
      'out fudic preview — 1 app on one port\n\n',
      'start preview web 41000',
      'out   web     starting\n',
      'ready 41000 /',
      'stop web',
    ]);
  });
});

describe('fudic dev through the binary', () => {
  it('serves with the machine it is given', async () => {
    const machine = fakeDeps();
    const capture = captureStreams();
    const fs = shop();
    const serving = run(['dev', '--cwd', ROOT, '--port', '3000'], { readIo: fs, writeIo: fs, runner: new RecordingRunner(), streams: capture.streams, serve: machine.deps });
    await new Promise((resolve) => setTimeout(resolve, 10));
    machine.stop();
    expect(await serving).toBe(0);
    expect(machine.log).toContain('listen 3000');
  });

  it('says why it cannot serve, starts nothing and exits 1', async () => {
    const machine = fakeDeps();
    const capture = captureStreams();
    const fs = shop();
    expect(await run(['preview', '--cwd', ROOT], { readIo: fs, writeIo: fs, runner: new RecordingRunner(), streams: capture.streams, serve: machine.deps })).toBe(1);
    expect(capture.stderr()).toContain('app "web" has no build');
    expect(capture.stderr()).toContain('app "admin" has no build');
    expect(machine.log).toEqual([]);
  });
});

describe('mainApp: the app a hint names', () => {
  const project = (name: string): Project => ({ name, path: `${ROOT}/apps/${name}`, config: { kind: 'app' } }) as unknown as Project;
  const lib: Project = { name: 'ui', path: `${ROOT}/libs/ui`, config: { kind: 'lib' } } as unknown as Project;

  it('is the app at /, whatever its name', () => {
    expect(mainApp([project('admin'), project('web')], shop())).toBe('web');
  });

  it('else the first one served, longest base first', () => {
    const fs = new MemoryFs({ ...app('admin', ADMIN_VITE), ...app('blog', "export default { base: '/blog/' }") }, ROOT);
    expect(mainApp([project('blog'), project('admin')], fs)).toBe('admin');
  });

  it('none when there is no app', () => {
    expect(mainApp([lib], shop())).toBeUndefined();
    expect(mainApp([], shop())).toBeUndefined();
  });
});

describe('fudic dev with the machine of the system', () => {
  it('finds nothing to serve and starts nothing: FUD0453', async () => {
    const capture = captureStreams();
    const libs = new MemoryFs({ ...WORKSPACE, ...LIB }, ROOT);
    expect(await run(['dev', '--cwd', ROOT], { readIo: libs, writeIo: libs, runner: new RecordingRunner(), streams: capture.streams })).toBe(1);
    expect(capture.stderr()).toContain('FUD0453');
  });
});

describe('--https (SDD-90 §3.4)', () => {
  const NOW = new Date(Date.UTC(2026, 11, 9));

  /** The machine of `fakeDeps`, recording whether each app was started behind HTTPS and what the proxy is. */
  function httpsDeps() {
    const machine = fakeDeps();
    const servers: unknown[] = [];
    const deps: ServeDeps = {
      ...machine.deps,
      start: (a, kind, port, line, https) => {
        machine.log.push(`https ${a.name} ${String(https)}`);
        return machine.deps.start(a, kind, port, line);
      },
      listen: (server, port) => {
        servers.push(server);
        return machine.deps.listen(server, port);
      },
    };
    return { ...machine, deps, servers };
  }

  it('the banner writes https://localhost:<port><base> for every app', () => {
    const banner = serveBanner('preview', [served('mcp', '/mcp/'), served('site', '/'), served('tutorials', '/tutorials/')], 4173, 900, '', true);
    expect(banner).toMatch(/ {2}site +https:\/\/localhost:4173\/\n/u);
    expect(banner).toMatch(/ {2}mcp +https:\/\/localhost:4173\/mcp\/\n/u);
    expect(banner).toMatch(/ {2}tutorials +https:\/\/localhost:4173\/tutorials\/\n/u);
    expect(banner).not.toContain('http://');
  });

  it('criterion 11: without it, the banner is http, and every app starts as before', async () => {
    expect(serveBanner('preview', [served('web', '/')], 4173, 900)).toContain('http://localhost:4173/');
    const machine = httpsDeps();
    const serving = serveWorkspace('dev', [served('web', '/')], 5173, machine.deps);
    await new Promise((resolve) => setTimeout(resolve, 10));
    machine.stop();
    await serving;
    expect(machine.log).toContain('https web false');
  });

  it('with the certificate, each app starts behind HTTPS (FUDIC_FRONT) and the proxy is HTTP/2', async () => {
    const { generateCertificate } = await import('../../src/cert/create.js');
    const { Http2SecureServer } = await import('node:http2').then((m) => ({ Http2SecureServer: m.createSecureServer({ allowHTTP1: true }).constructor }));
    const machine = httpsDeps();
    const apps = [served('admin', '/admin/'), served('web', '/')];
    const serving = serveWorkspace('preview', apps, 4173, machine.deps, '', generateCertificate(NOW));
    await new Promise((resolve) => setTimeout(resolve, 10));
    machine.stop();
    expect(await serving).toBe(0);
    expect(machine.log.filter((l) => l.startsWith('https '))).toEqual(['https admin true', 'https web true']);
    expect(machine.servers[0]).toBeInstanceOf(Http2SecureServer);
    expect(machine.log).toContain(`out ${serveBanner('preview', apps, 4173, 0, '', true)}`);
  });

  describe('through the binary', () => {
    async function certMachine(trusted: boolean, failing = false) {
      const { CertMemoryFs } = await import('../cert/fakes.js');
      const fs = new CertMemoryFs();
      if (failing) fs.failOn = 'write';
      const check = () => ({ trusted, lines: [] });
      const nothing = () => ({ lines: [], diagnostics: [] });
      return { cert: { home: '/home/p', now: () => NOW, fs }, trust: { trust: nothing, check, clean: nothing } };
    }

    async function serve(argv: string[], cert: Awaited<ReturnType<typeof certMachine>>) {
      const machine = httpsDeps();
      const capture = captureStreams();
      const fs = shop();
      const serving = run([...argv, '--cwd', ROOT], { readIo: fs, writeIo: fs, runner: new RecordingRunner(), streams: capture.streams, serve: machine.deps, cert });
      await new Promise((resolve) => setTimeout(resolve, 20));
      machine.stop();
      return { code: await serving, log: machine.log, err: capture.stderr(), cert };
    }

    it('fudic dev --https: makes the certificate, serves https, says nothing when it is trusted', async () => {
      const result = await serve(['dev', '--https'], await certMachine(true));
      expect(result.code).toBe(0);
      expect(result.cert.cert.fs.files.size).toBe(2);
      expect(result.log.filter((l) => l.startsWith('https '))).toEqual(['https admin true', 'https web true']);
      expect(result.log.some((l) => l.includes('https://localhost:5173/'))).toBe(true);
      expect(result.err).toBe('');
    });

    it('criterion 14: not trusted, it serves anyway and writes FUD1601', async () => {
      const result = await serve(['dev', '--https'], await certMachine(false));
      expect(result.code).toBe(0);
      expect(result.err).toContain('FUD1601');
      expect(result.log).toContain('listen 5173');
    });

    it('the certificate cannot be made: FUD1600, nothing started, exit 1', async () => {
      const result = await serve(['dev', '--https'], await certMachine(true, true));
      expect(result.code).toBe(1);
      expect(result.err).toContain('FUD1600');
      expect(result.log).toEqual([]);
    });

    it('criterion 11: without --https the certificate is never touched', async () => {
      const result = await serve(['dev'], await certMachine(true));
      expect(result.cert.cert.fs.files.size).toBe(0);
      expect(result.log.filter((l) => l.startsWith('https '))).toEqual(['https admin false', 'https web false']);
    });
  });
});
