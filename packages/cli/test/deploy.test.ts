/**
 * SDD-92 §3.6, §4.9, criteria 12, 13, 33, 34: `fudic deploy`, `fudic add <target>`, `fudic new
 * --target` and the build that prepares each group.
 *
 * The project lives in memory, but at a real folder of this run: the adapter is loaded from the
 * project's `node_modules` on disk, and the build's `deploy.json` is read from disk. The adapter
 * there is a stand-in for `@fudic/cloudflare` that writes down what it is asked.
 */

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseArgs } from '../src/args.js';
import { allowBuildsChange } from '../src/plans/target.js';
import { previewGroups, type DeployDeps } from '../src/deploy/command.js';
import { commonDir, nodeDeployIo, prepareGroups } from '../src/deploy/groups.js';
import { run } from '../src/run.js';
import { captureStreams, MemoryFs, RecordingRunner } from './helpers.js';

interface Calls {
  log: unknown[][];
  prepare?: unknown[];
  deploy?: unknown[];
  previewFails?: boolean;
  noise?: number;
}
const calls = (): Calls => (globalThis as unknown as { __fake92: Calls }).__fake92;

/** The stand-in adapter: what it is asked goes to `globalThis.__fake92`. */
const ADAPTER = `
const state = () => globalThis.__fake92;
export const adapter = {
  target: 'cloudflare',
  schema: { type: 'object', additionalProperties: false, properties: { limits: { type: 'object' } } },
  external: (id) => id.startsWith('cloudflare:'),
  devAliases: async () => ({}),
  async prepare(unit) {
    state().log.push(['prepare', unit.name, unit.apps.map((a) => a.base), unit.runtime.length]);
    return { unit, dir: '/prepared/' + unit.name, diagnostics: state().prepare ?? [] };
  },
  preview(prepared, port, io) {
    state().log.push(['preview', prepared.unit.name, port]);
    io.log('starting on ' + port);
    if (state().previewFails) {
      for (let i = 0; i < (state().noise ?? 0); i += 1) io.log('noise ' + i);
      io.log('Address already in use');
      return { ready: Promise.reject(new Error('wrangler dev stopped before it answered')), close: async () => {} };
    }
    return { ready: Promise.resolve('http://localhost:' + port), close: async () => {} };
  },
  async deploy(prepared, io, options) {
    state().log.push(['deploy', prepared.unit.name, options.dryRun]);
    return { urls: ['https://' + prepared.unit.name + '.example.dev'], diagnostics: state().deploy ?? [] };
  },
  scaffold(project) {
    state().log.push(['scaffold', project.id, project.group, project.workspace ?? null]);
    return {
      files: [{ path: project.root + '/wrangler.jsonc', content: '{ "compatibility_date": "2026-12-01" }\\n' }],
      devDependencies: { '@fudic/cloudflare': '0.0.1', wrangler: '4.172.1' },
      types: ['worker-configuration.d.ts'],
      allowBuilds: ['esbuild', 'workerd'],
      ignored: { dir: project.root, entries: ['.dev.vars*', '.wrangler/'] },
    };
  },
};
`;

/** A real folder of this run, as a POSIX path. */
function realRoot(): string {
  return mkdtempSync(join(tmpdir(), 'fudic-cli-deploy-')).replace(/\\/gu, '/');
}

function onDisk(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** Installs the stand-in adapter under `root`. */
function installAdapter(root: string): void {
  onDisk(`${root}/node_modules/@fudic/cloudflare/package.json`, JSON.stringify({ name: '@fudic/cloudflare', exports: { '.': { import: './index.mjs' } } }));
  onDisk(`${root}/node_modules/@fudic/cloudflare/index.mjs`, ADAPTER);
}

/** What the build leaves for an app at `path`. */
function built(path: string, id: string, base: string, deploy: Record<string, unknown> | undefined): void {
  const app = {
    id,
    root: path,
    base,
    dist: `${path}/dist`,
    server: `${path}/.fudic/edge/server.mjs`,
    runtimePrefix: '/_fudic/',
    pages: [],
    pageHeaders: {},
    assetsHeaders: [],
    ownFiles: { manifest: '/fudic-routes.json' },
    uploads: false,
    maxUpload: 0,
    ...(deploy === undefined ? {} : { deploy }),
  };
  onDisk(`${path}/.fudic/edge/deploy.json`, JSON.stringify(app));
}

const PACKAGE = (name: string): string =>
  JSON.stringify({ name, private: true, scripts: { build: 'node build.mjs' }, devDependencies: {} }, null, 2);

/** An app at a real folder: its fudic.json and package.json in memory. */
function appFs(config: Record<string, unknown>, extra: Readonly<Record<string, string>> = {}): { fs: MemoryFs; root: string } {
  const root = realRoot();
  const fs = new MemoryFs({ 'fudic.json': JSON.stringify({ kind: 'app', ...config }), 'package.json': PACKAGE(String(config['id'] ?? 'x')), ...extra }, root);
  return { fs, root };
}

interface Ran {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  readonly commands: readonly string[];
}

async function cli(fs: MemoryFs, ...argv: string[]): Promise<Ran> {
  const capture = captureStreams();
  const runner = new RecordingRunner();
  const code = await run([...argv, '--cwd', fs.cwd], { readIo: fs, writeIo: fs, runner, streams: capture.streams });
  // A plan's errors go to stdout with its report; a command's, to stderr: both are what the person reads.
  return { code, out: capture.stdout(), err: `${capture.stderr()}${code === 0 ? '' : capture.stdout()}`, commands: runner.commands };
}

beforeEach(() => {
  (globalThis as unknown as { __fake92: Calls }).__fake92 = { log: [] };
});

describe('the arguments', () => {
  it('deploy takes --project and --dry-run, and nothing else', () => {
    expect(parseArgs(['deploy', '--dry-run'])).toMatchObject({ kind: 'deploy', flags: { dryRun: true } });
    expect(parseArgs(['deploy', '--project', 'tienda'])).toMatchObject({ kind: 'deploy', opts: { project: 'tienda' } });
    expect(parseArgs(['deploy', 'tienda'])).toMatchObject({ kind: 'error' });
    expect(parseArgs(['deploy', '--group', 'g'])).toMatchObject({ kind: 'error' });
  });

  it('add --group only for a target', () => {
    expect(parseArgs(['add', 'cloudflare', '--group', 'shop'])).toMatchObject({ kind: 'add', opts: { group: 'shop' } });
    expect(parseArgs(['add', 'static', '--group', 'shop'])).toMatchObject({ kind: 'add', opts: { group: 'shop' } });
    expect(parseArgs(['add', 'forms', '--group', 'shop'])).toMatchObject({ kind: 'error' });
    expect(parseArgs(['add', 'agent', 'claude', '--group', 'shop'])).toMatchObject({ kind: 'error' });
    // A connector of another package: what it is, the plan knows.
    expect(parseArgs(['add', '@acme/fudic-host92', '--group', 'shop'])).toMatchObject({ kind: 'add', opts: { group: 'shop' } });
  });
});

describe('fudic deploy: nothing to publish (criterion 12)', () => {
  it('no app with deploy: FUD1610, exit 1', async () => {
    const { fs } = appFs({ id: 'demo' });
    const ran = await cli(fs, 'deploy');
    expect(ran.code).toBe(1);
    expect(ran.err).toContain('FUD1610');
    expect(ran.err).toContain('add one with `fudic add <target>`');
    expect(ran.commands).toEqual([]);
  });

  it('an app that deploys to static: FUD1610 naming it, exit 1', async () => {
    const { fs } = appFs({ id: 'demo', deploy: { target: 'static' } });
    const ran = await cli(fs, 'deploy');
    expect(ran.code).toBe(1);
    expect(ran.err).toContain('deploys to "static"');
  });
});

describe('fudic deploy: build, prepare, publish', () => {
  const DEPLOY = { target: 'cloudflare', group: 'demo', options: {} };

  it('criterion 34: --dry-run builds, prepares and says what it would publish, without publishing', async () => {
    const { fs, root } = appFs({ id: 'demo', deploy: { target: 'cloudflare' } });
    installAdapter(root);
    built(root, 'demo', '/', DEPLOY);
    const ran = await cli(fs, 'deploy', '--dry-run');
    expect(ran.err).toBe('');
    expect(ran.code).toBe(0);
    // The build ran first, as fudic build runs it.
    expect(ran.commands.length).toBeGreaterThan(0);
    expect(calls().log).toEqual([
      ['prepare', 'demo', ['/'], 1],
      ['deploy', 'demo', true],
    ]);
    expect(ran.out).toContain('prepared demo · / · /prepared/demo');
    expect(ran.out).toContain('▸ demo  would publish to cloudflare');
    expect(ran.out).toContain('https://demo.example.dev');
  });

  it('without --dry-run it publishes', async () => {
    const { fs, root } = appFs({ id: 'demo', deploy: { target: 'cloudflare' } });
    installAdapter(root);
    built(root, 'demo', '/', DEPLOY);
    const ran = await cli(fs, 'deploy');
    expect(ran.code).toBe(0);
    expect(calls().log.at(-1)).toEqual(['deploy', 'demo', false]);
    expect(ran.out).toContain('▸ demo  publishing to cloudflare');
  });

  it('a build that fails stops before preparing', async () => {
    const { fs, root } = appFs({ id: 'demo', deploy: { target: 'cloudflare' } });
    installAdapter(root);
    built(root, 'demo', '/', DEPLOY);
    const capture = captureStreams();
    const code = await run(['deploy', '--cwd', fs.cwd], { readIo: fs, writeIo: fs, runner: new RecordingRunner({ pnpm: 1, npm: 1, node: 1 }), streams: capture.streams });
    expect(code).not.toBe(0);
    expect(calls().log).toEqual([]);
  });

  it('an error the preparation finds: exit 1, nothing published', async () => {
    const { fs, root } = appFs({ id: 'demo', deploy: { target: 'cloudflare' } });
    installAdapter(root);
    built(root, 'demo', '/', DEPLOY);
    calls().prepare = [{ severity: 'error', code: 'FUD1612', message: 'too many rules' }];
    const ran = await cli(fs, 'deploy');
    expect(ran.code).toBe(1);
    expect(ran.err).toContain('too many rules');
    expect(calls().log.map((c) => c[0])).toEqual(['prepare']);
  });

  it('an error publishing: exit 1, said', async () => {
    const { fs, root } = appFs({ id: 'demo', deploy: { target: 'cloudflare' } });
    installAdapter(root);
    built(root, 'demo', '/', DEPLOY);
    calls().deploy = [{ severity: 'error', code: 'FUD1619', message: 'wrangler said no' }];
    const ran = await cli(fs, 'deploy');
    expect(ran.code).toBe(1);
    expect(ran.err).toContain('wrangler said no');
  });

  it('criterion 13: the adapter not installed: FUD1615 with the command', async () => {
    const { fs, root } = appFs({ id: 'demo', deploy: { target: 'cloudflare' } });
    built(root, 'demo', '/', DEPLOY);
    const ran = await cli(fs, 'deploy', '--dry-run');
    expect(ran.code).toBe(1);
    expect(ran.err).toContain('FUD1615');
    expect(ran.err).toContain('fudic add cloudflare');
  });
});

describe('the runtime each group carries (§4.2)', () => {
  const CF = (group: string) => ({ target: 'cloudflare', group, options: {} });

  it('the folder the apps meet in; none when they share none', () => {
    expect(commonDir(['/r/web/apps/site', '/r/web/apps/mcp'])).toBe('/r/web/apps');
    expect(commonDir(['/r/web/apps/site'])).toBe('/r/web/apps/site');
    expect(commonDir(['/r/web/apps/site', '/r/web/apps/site-two'])).toBe('/r/web/apps');
    expect(commonDir(['C:/a/x', 'D:/b/y'])).toBe('');
  });

  it('only the apps where the groups that go out meet: another project of the pnpm workspace is not theirs', async () => {
    const root = realRoot();
    installAdapter(root);
    const app = (path: string, id: string, base: string, group: string) => {
      built(`${root}/${path}`, id, base, CF(group));
      return { name: id, path: `${root}/${path}`, deploy: { target: 'cloudflare', group, options: {} } };
    };
    const site = app('web/apps/site', 'site', '/', 'web');
    const mcp = app('web/apps/mcp', 'mcp', '/mcp/', 'web');
    const example = app('examples/basic', 'basic', '/', 'basic');
    const unbuilt = { name: 'docs', path: `${root}/web/apps/docs` };
    const io = nodeDeployIo(root, () => {});

    await prepareGroups([site, mcp], [site, mcp, example, unbuilt], io);
    expect(calls().log).toEqual([['prepare', 'web', ['/', '/mcp/'], 2]]);

    // Going out together, they share their runtime.
    calls().log = [];
    await prepareGroups([site, mcp, example], [site, mcp, example], io);
    expect(calls().log).toEqual([
      ['prepare', 'web', ['/', '/mcp/'], 3],
      ['prepare', 'basic', ['/'], 3],
    ]);
  });
});

describe('fudic build with deploy prepares each group', () => {
  it('after a green build, the group is prepared and checked', async () => {
    const { fs, root } = appFs({ id: 'demo', deploy: { target: 'cloudflare' } });
    installAdapter(root);
    built(root, 'demo', '/', { target: 'cloudflare', group: 'demo', options: {} });
    const ran = await cli(fs, 'build');
    expect(ran.code).toBe(0);
    expect(calls().log).toEqual([['prepare', 'demo', ['/'], 1]]);
    expect(ran.out).toContain('prepared demo');
  });

  it('without deploy, nothing is prepared', async () => {
    const { fs, root } = appFs({ id: 'demo' });
    built(root, 'demo', '/', undefined);
    const ran = await cli(fs, 'build');
    expect(ran.code).toBe(0);
    expect(calls().log).toEqual([]);
  });

  it('a preparation error fails the build', async () => {
    const { fs, root } = appFs({ id: 'demo', deploy: { target: 'cloudflare' } });
    installAdapter(root);
    built(root, 'demo', '/', { target: 'cloudflare', group: 'demo', options: {} });
    calls().prepare = [{ severity: 'error', code: 'FUD1617', message: 'worker too big' }];
    const ran = await cli(fs, 'build');
    expect(ran.code).toBe(1);
    expect(ran.err).toContain('worker too big');
  });
});

describe('fudic preview of a group', () => {
  /** The groups of an app with deploy, started on 4500; the lines they hand to the proxy. */
  async function started(): Promise<{ lines: [string, string][]; err: string }> {
    const { fs, root } = appFs({ id: 'demo', deploy: { target: 'cloudflare' } });
    installAdapter(root);
    built(root, 'demo', '/', { target: 'cloudflare', group: 'demo', options: {} });
    let err = '';
    const deps: DeployDeps = { readIo: fs, io: (at) => nodeDeployIo(at, () => undefined), out: () => undefined, err: (text) => (err += text) };
    const groups = await previewGroups({ cwd: fs.cwd, force: false }, deps);
    const lines: [string, string][] = [];
    const app = groups![0]!.start(4500, (text, stream) => lines.push([stream, text]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await app.stop();
    return { lines, err };
  }

  it('its lines go to the proxy’s output', async () => {
    const { lines } = await started();
    expect(calls().log.at(-1)).toEqual(['preview', 'demo', 4500]);
    expect(lines).toEqual([['out', 'starting on 4500']]);
  });

  it('one that stops before it answers says so on stderr, with its last lines, and does not crash', async () => {
    calls().previewFails = true;
    const { lines } = await started();
    expect(lines.filter(([stream]) => stream === 'err')).toEqual([
      ['err', 'Error: wrangler dev stopped before it answered; its last lines:'],
      ['err', '  starting on 4500'],
      ['err', '  Address already in use'],
    ]);
  });

  it('of a long output, only its last 30 lines', async () => {
    calls().previewFails = true;
    calls().noise = 40;
    const said = (await started()).lines.filter(([stream]) => stream === 'err').map(([, text]) => text);
    expect(said.length).toBe(31);
    expect(said[1]).toBe('  noise 11');
    expect(said.at(-1)).toBe('  Address already in use');
  });
});

describe('fudic add <target> (criterion 33)', () => {
  const config = (fs: MemoryFs): Record<string, unknown> => JSON.parse(fs.at('fudic.json')) as Record<string, unknown>;

  it('static: only deploy in fudic.json, and nothing installed', async () => {
    const { fs } = appFs({ id: 'demo' });
    const ran = await cli(fs, 'add', 'static');
    expect(ran.code).toBe(0);
    expect(config(fs)['deploy']).toEqual({ target: 'static' });
    expect(ran.out).toContain('deploys to static: its dist/ goes to any file server');
    expect(ran.commands).toEqual([]);
  });

  it('--group writes the group', async () => {
    const { fs } = appFs({ id: 'demo' });
    await cli(fs, 'add', 'static', '--group', 'tienda');
    expect(config(fs)['deploy']).toEqual({ target: 'static', group: 'tienda' });
  });

  it('cloudflare: deploy, the adapter’s files, its packages at exact versions, the types file in the tsconfig include, and the install', async () => {
    const tsconfig = '{\n  // mine\n  "compilerOptions": { "strict": true },\n  "include": ["src"]\n}\n';
    const { fs, root } = appFs({ id: 'demo' }, { 'tsconfig.json': tsconfig });
    installAdapter(root);
    const ran = await cli(fs, 'add', 'cloudflare', '--group', 'tienda');
    expect(ran.err).toBe('');
    expect(ran.code).toBe(0);
    expect(config(fs)['deploy']).toEqual({ target: 'cloudflare', group: 'tienda' });
    expect(calls().log).toEqual([['scaffold', 'demo', 'tienda', null]]);
    expect(fs.at('wrangler.jsonc')).toContain('compatibility_date');
    const pkg = JSON.parse(fs.at('package.json')) as { devDependencies: Record<string, string> };
    expect(pkg.devDependencies).toEqual({ '@fudic/cloudflare': '0.0.1', wrangler: '4.172.1' });
    // Into the text: the author's comment and layout stay.
    expect(fs.at('tsconfig.json')).toBe('{\n  // mine\n  "compilerOptions": { "strict": true },\n  "include": ["worker-configuration.d.ts", "src"]\n}\n');
    expect(ran.commands.length).toBe(1);
    expect(ran.out).toContain('deploys to cloudflare: fudic build prepares it, fudic deploy publishes it');
    // A file the connector says nothing of is yours.
    expect(ran.out).toContain('  wrangler.jsonc: yours\n');
    // Wrangler's binaries come from install scripts: allowed in the pnpm-workspace.yaml pnpm reads.
    expect(fs.at('pnpm-workspace.yaml')).toBe('allowBuilds:\n  esbuild: true\n  workerd: true\n');
    expect(ran.out).toContain('esbuild, workerd allowed to build in pnpm-workspace.yaml');
    // The platform's local secrets and state, out of git.
    expect(fs.at('.gitignore')).toBe('.dev.vars*\n.wrangler/\n');
    expect(ran.out).toContain('.dev.vars*, .wrangler/ ignored by git in .gitignore');
  });

  it('a connector someone else wrote: installed in the project, added by its package name', async () => {
    const { fs, root } = appFs({ id: 'demo' });
    const name = '@acme/fudic-host92';
    onDisk(`${root}/node_modules/${name}/package.json`, JSON.stringify({ name, exports: { '.': './index.mjs' } }));
    onDisk(`${root}/node_modules/${name}/index.mjs`, ADAPTER.replace("target: 'cloudflare'", `target: '${name}'`).replace("{ path: project.root + '/wrangler.jsonc',", "{ about: 'the settings of your host account', path: project.root + '/host.json',"));
    const ran = await cli(fs, 'add', name, '--group', 'tienda');
    expect(ran.err).toBe('');
    expect(ran.code).toBe(0);
    expect(config(fs)['deploy']).toEqual({ target: name, group: 'tienda' });
    expect(calls().log).toEqual([['scaffold', 'demo', 'tienda', null]]);
    expect(ran.out).toContain(`deploys to ${name}: fudic build prepares it, fudic deploy publishes it`);
    // What the connector says of its own file.
    expect(ran.out).toContain('  host.json: the settings of your host account');
  });

  it('--group with what is neither a target nor a connector: an error, not a library added', async () => {
    const { fs } = appFs({ id: 'demo' });
    const ran = await cli(fs, 'add', 'nothing92', '--group', 'tienda');
    expect(ran.code).toBe(1);
    expect(ran.err).toContain('--group');
  });

  it('a .gitignore of the app gets what it lacks, once, after what it has', async () => {
    const { fs, root } = appFs({ id: 'demo' }, { '.gitignore': 'node_modules/\n.wrangler/' });
    installAdapter(root);
    expect((await cli(fs, 'add', 'cloudflare')).code).toBe(0);
    expect(fs.at('.gitignore')).toBe('node_modules/\n.wrangler/\n.dev.vars*\n');
    // A second add finds both: nothing to add.
    const again = await cli(fs, 'add', 'cloudflare');
    expect(again.out).not.toContain('ignored by git');
    expect(fs.at('.gitignore')).toBe('node_modules/\n.wrangler/\n.dev.vars*\n');
  });

  it('an app alone with a settings-only pnpm-workspace.yaml is not a workspace: wrangler.jsonc beside it, allowBuilds added there', async () => {
    const { fs, root } = appFs({ id: 'demo' }, { 'pnpm-workspace.yaml': 'overrides:\n  foo: 1.0.0\n' });
    installAdapter(root);
    const ran = await cli(fs, 'add', 'cloudflare');
    expect(ran.code).toBe(0);
    expect(calls().log).toEqual([['scaffold', 'demo', 'demo', null]]);
    expect(fs.exists(`${root}/wrangler.jsonc`)).toBe(true);
    expect(fs.at('pnpm-workspace.yaml')).toBe('overrides:\n  foo: 1.0.0\nallowBuilds:\n  esbuild: true\n  workerd: true\n');
  });

  it('in a workspace: the scaffold gets its root, and allowBuilds goes to the root file', async () => {
    const root = realRoot();
    const fs = new MemoryFs(
      {
        'pnpm-workspace.yaml': "packages:\n  - 'apps/*'\n",
        'package.json': JSON.stringify({ name: 'ws', private: true }),
        'apps/demo/fudic.json': JSON.stringify({ kind: 'app', id: 'demo' }),
        'apps/demo/package.json': PACKAGE('demo'),
      },
      root,
    );
    installAdapter(root);
    const ran = await cli(fs, 'add', 'cloudflare', '--project', 'demo');
    expect(ran.err).toBe('');
    expect(ran.code).toBe(0);
    expect(calls().log).toEqual([['scaffold', 'demo', 'demo', root]]);
    expect(fs.at('pnpm-workspace.yaml')).toBe("packages:\n  - 'apps/*'\nallowBuilds:\n  esbuild: true\n  workerd: true\n");
  });

  it('a second add keeps the wrangler file, installs nothing new, and keeps deploy.cloudflare', async () => {
    const { fs, root } = appFs(
      { id: 'demo', deploy: { target: 'cloudflare', cloudflare: { limits: { body: '200mb' } } } },
      {
        'wrangler.jsonc': '{ "mine": true }\n',
        'tsconfig.json': JSON.stringify({ include: ['src', 'worker-configuration.d.ts'] }),
      },
    );
    const pkg = JSON.parse(fs.at('package.json')) as Record<string, unknown>;
    fs.write(`${root}/package.json`, JSON.stringify({ ...pkg, devDependencies: { '@fudic/cloudflare': '0.0.1', wrangler: '4.172.1' } }));
    installAdapter(root);
    const tsBefore = fs.at('tsconfig.json');
    const ran = await cli(fs, 'add', 'cloudflare');
    expect(ran.code).toBe(0);
    expect(fs.at('wrangler.jsonc')).toBe('{ "mine": true }\n');
    expect(fs.at('tsconfig.json')).toBe(tsBefore);
    expect(ran.commands).toEqual([]);
    expect(config(fs)['deploy']).toEqual({ target: 'cloudflare', cloudflare: { limits: { body: '200mb' } } });
  });

  it('a tsconfig without include, or with an empty one', async () => {
    const bare = appFs({ id: 'demo' }, { 'tsconfig.json': '{ "compilerOptions": {} }\n' });
    installAdapter(bare.root);
    await cli(bare.fs, 'add', 'cloudflare');
    expect(bare.fs.at('tsconfig.json')).toBe('{ "compilerOptions": {} }\n');
    const empty = appFs({ id: 'demo' }, { 'tsconfig.json': '{ "include": [] }\n' });
    installAdapter(empty.root);
    await cli(empty.fs, 'add', 'cloudflare');
    expect(empty.fs.at('tsconfig.json')).toBe('{ "include": ["worker-configuration.d.ts"] }\n');
  });

  it('another target drops what the old one wrote', async () => {
    const { fs } = appFs({ id: 'demo', deploy: { target: 'cloudflare', group: 'g', cloudflare: { limits: {} } } });
    await cli(fs, 'add', 'static');
    expect(config(fs)['deploy']).toEqual({ target: 'static' });
  });

  it('criterion 33: cloudflare in an app that does not have the adapter yet — add is what installs it', async () => {
    const { fs } = appFs({ id: 'demo' });
    const ran = await cli(fs, 'add', 'cloudflare');
    expect(ran.err).toBe('');
    expect(ran.code).toBe(0);
    expect(config(fs)['deploy']).toEqual({ target: 'cloudflare' });
    const pkg = JSON.parse(fs.at('package.json')) as { devDependencies: Record<string, string> };
    expect(Object.keys(pkg.devDependencies)).toEqual(expect.arrayContaining(['@fudic/cloudflare', 'wrangler']));
    expect(ran.commands.length).toBe(1);
  });
});

describe('allowBuildsChange: the packages pnpm lets build', () => {
  const at = (files: Readonly<Record<string, string>>): MemoryFs => new MemoryFs(files, '/p');
  const PKGS = ['esbuild', 'workerd'];
  /** The text a change writes. */
  const text = (dir: string, files: Readonly<Record<string, string>>): string | undefined => {
    const change = allowBuildsChange(dir, PKGS, '/p', at(files));
    return change !== undefined && 'contents' in change ? change.contents : undefined;
  };

  it('nothing asked: no change', () => {
    expect(allowBuildsChange('/p', [], '/p', at({}))).toBeUndefined();
  });

  it('no file: created with the block', () => {
    expect(allowBuildsChange('/p', PKGS, '/p', at({}))).toEqual({ kind: 'create', path: 'pnpm-workspace.yaml', contents: 'allowBuilds:\n  esbuild: true\n  workerd: true\n' });
  });

  it('a file without the block, with or without its last newline, or empty: the block appended', () => {
    expect(text('/p', { 'pnpm-workspace.yaml': 'overrides: {}' })).toBe('overrides: {}\nallowBuilds:\n  esbuild: true\n  workerd: true\n');
    expect(text('/p', { 'pnpm-workspace.yaml': '' })).toBe('allowBuilds:\n  esbuild: true\n  workerd: true\n');
  });

  it("pnpm's placeholder, a false and a quoted key: rewritten to true; others and what follows the block kept", () => {
    const before = "allowBuilds:\n  esbuild: set this to true or false\n  'workerd': false\n  sharp: true\npackages:\n  - a\n";
    const change = allowBuildsChange('/p', PKGS, '/p', at({ 'pnpm-workspace.yaml': before }));
    expect(change).toEqual({
      kind: 'modify',
      path: 'pnpm-workspace.yaml',
      before,
      contents: 'allowBuilds:\n  esbuild: true\n  workerd: true\n  sharp: true\npackages:\n  - a\n',
    });
  });

  it('a block missing one: that one added at its end', () => {
    expect(text('/p', { 'pnpm-workspace.yaml': 'allowBuilds:\n  esbuild: true\n' })).toBe('allowBuilds:\n  esbuild: true\n  workerd: true\n');
  });

  it('all already true: no change', () => {
    expect(allowBuildsChange('/p', PKGS, '/p', at({ 'pnpm-workspace.yaml': 'allowBuilds:\n  workerd: true\n  esbuild: true\n' }))).toBeUndefined();
  });

  it('the path is relative to where the command runs', () => {
    expect(allowBuildsChange('/p', PKGS, '/p/apps/a', at({}))?.path).toBe('../../pnpm-workspace.yaml');
  });
});

describe('fudic new --target', () => {
  it('a target that does not exist: FUD0447 with the ones that do', async () => {
    const fs = new MemoryFs({}, realRoot());
    const ran = await cli(fs, 'new', 'demo', '--target', 'nowhere');
    expect(ran.code).toBe(1);
    expect(ran.err).toContain('FUD0447');
    expect(ran.err).toContain('cloudflare');
  });

  it('cloudflare: new, then this CLI’s add cloudflare in the new app', async () => {
    const fs = new MemoryFs({}, realRoot());
    const ran = await cli(fs, 'new', 'demo', '--target', 'cloudflare');
    expect(ran.code).toBe(0);
    expect(ran.commands.some((c) => /bin\.js add cloudflare @ .*\/demo$/u.test(c))).toBe(true);
    expect(ran.out).toContain('Ready to deploy to cloudflare');
    // The report names it as a person types it, not with this machine's paths.
    const dry = await cli(new MemoryFs({}, realRoot()), 'new', 'shop', '--target', 'cloudflare', '--dry-run');
    expect(dry.out).toContain('  run     fudic add cloudflare (in shop)');
    expect(dry.out).not.toContain('bin.js');
  });

  it('static: nothing more', async () => {
    const fs = new MemoryFs({}, realRoot());
    const ran = await cli(fs, 'new', 'demo');
    expect(ran.commands.some((c) => c.includes('bin.js add'))).toBe(false);
    expect(ran.out).not.toContain('Ready to deploy');
  });
});
