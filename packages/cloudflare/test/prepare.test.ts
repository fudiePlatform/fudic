/**
 * SDD-92 §3.8, criteria 14, 20–23: a group prepared for Cloudflare — `worker.mjs`, `wrangler.json`,
 * `assets/` with `_headers` — and checked: the plan's limits and the Worker as Wrangler bundles it.
 * Wrangler is a stand-in that writes down what it is asked and answers what the test says.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { BuiltApp, CommandResult, DeployIo, DeployUnit } from '@fudic/deploy';
import { assetPath, limitProblems, prepareUnit, workerModule } from '../src/connector/prepare.js';
import { FREE_LIMITS } from '../src/connector/limits.js';
import { typesArgs, typesStale, TYPES_FILE } from '../src/connector/types-file.js';
import { wranglerError } from '../src/connector/wrangler.js';

const MB = 1024 * 1024;

function onDisk(path: string, text: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** A project folder with Wrangler installed (a script nobody runs: the io answers for it). */
function project(withWrangler = true): string {
  const root = mkdtempSync(join(tmpdir(), 'fudic-cf-prepare-'));
  if (withWrangler) onDisk(join(root, 'node_modules', 'wrangler', 'package.json'), '{"name":"wrangler"}');
  return root;
}

/** An app at `root/<name>`, built: its dist with `files`. */
function app(root: string, name: string, base: string, files: Readonly<Record<string, string | Uint8Array>>, over: Partial<BuiltApp> = {}): BuiltApp {
  const dir = join(root, name);
  for (const [path, text] of Object.entries(files)) onDisk(join(dir, 'dist', path), text);
  onDisk(join(dir, 'fudic.json'), JSON.stringify({ id: name, deploy: { target: 'cloudflare', group: 'g' } }));
  return {
    id: name,
    root: dir,
    base,
    dist: join(dir, 'dist'),
    server: join(dir, '.fudic', 'edge', 'server.mjs'),
    runtimePrefix: '/_fudic/',
    pages: [],
    links: [[]],
    pageHeaders: { 'X-Content-Type-Options': 'nosniff' },
    assetsHeaders: [{ pattern: '/**', headers: { 'X-Content-Type-Options': 'nosniff' } }],
    ownFiles: { manifest: '/fudic-routes.json' },
    uploads: false,
    maxUpload: 0,
    deploy: { target: 'cloudflare', group: 'g', options: {} },
    ...over,
  };
}

const unit = (apps: readonly BuiltApp[], name = 'g'): DeployUnit => ({ name, apps, runtime: apps });

/** The io of a test: Wrangler's answers by subcommand, and what it was asked. */
function fakeIo(root: string, answers: { deploy?: CommandResult; bundleBytes?: number; types?: CommandResult } = {}) {
  const asked: { args: readonly string[]; cwd: string | undefined }[] = [];
  const logged: string[] = [];
  const io: DeployIo = {
    root,
    log: (line: string) => void logged.push(line),
    run: async (_command: string, args: readonly string[], options: { readonly cwd?: string } = {}) => {
      asked.push({ args: args.slice(1), cwd: options.cwd });
      const sub = args[1];
      if (sub === 'deploy') {
        const out = args[args.indexOf('--outdir') + 1]!;
        // A Worker of incompressible bytes, so its gzip is about its size.
        const bytes = new Uint8Array(answers.bundleBytes ?? 1000).map(() => Math.floor(Math.random() * 256));
        onDisk(join(out, 'worker.js'), bytes);
        onDisk(join(out, 'README.md'), 'not a script');
        return answers.deploy ?? { code: 0, stdout: '', stderr: '' };
      }
      if (sub === 'types') return answers.types ?? { code: 0, stdout: '', stderr: '' };
      return { code: 0, stdout: '', stderr: '' };
    },
    start: () => ({ exited: new Promise(() => undefined), stop: async () => undefined }),
  } as unknown as DeployIo;
  return { io, asked, logged };
}

describe('prepareUnit', () => {
  it('writes worker.mjs, wrangler.json and assets/ with _headers, and bundles with Wrangler', async () => {
    const root = project();
    const site = app(
      root,
      'site',
      '/',
      { 'index.html': '<p>home</p>', 'about/index.html': '<p>about</p>', 'cuenta/index.html': '<p>nonce</p>', '_fudic/0.0.1-a/r.js': 'r', 'logo.svg': '<svg/>' },
      {
        pages: [
          // Each names the app's one list of Link values: the empty one.
          { path: '/', static: true, link: 0 },
          { path: '/about', static: true, link: 0 },
          { path: '/cuenta', static: false, link: 0 },
        ],
      },
    );
    const { io, asked } = fakeIo(root);
    const prepared = await prepareUnit(unit([site]), io);
    expect(prepared.diagnostics).toEqual([]);
    expect(prepared.dir).toBe(join(site.root, '.fudic', 'cloudflare', 'g'));
    const at = (p: string) => join(prepared.dir, p);
    // A page by its path with .html, the home under its base, the runtime at the root.
    for (const p of ['assets/index.html', 'assets/about.html', 'assets/cuenta.html', 'assets/_fudic/0.0.1-a/r.js', 'assets/logo.svg', 'assets/_headers']) {
      expect(existsSync(at(p)), p).toBe(true);
    }
    expect(readFileSync(at('assets/_headers'), 'utf8')).toContain('/*\n  X-Content-Type-Options: nosniff');
    const wrangler = JSON.parse(readFileSync(at('wrangler.json'), 'utf8')) as Record<string, unknown>;
    expect(wrangler['name']).toBe('g');
    expect((wrangler['assets'] as Record<string, unknown>)['run_worker_first']).toEqual(['/cuenta']);
    expect(wrangler).not.toHaveProperty('r2_buckets');
    // An app that asks for no maps: the Worker's do not go up (finding 154).
    expect(wrangler['upload_source_maps']).toBe(false);
    expect(readFileSync(at('worker.mjs'), 'utf8')).toContain('await worker.ready;');
    expect(asked.map((a) => a.args[0])).toEqual(['deploy']);
    expect(asked[0]!.args).toEqual(['deploy', '--dry-run', '--outdir', at('bundle'), '--config', at('wrangler.json')]);
  });

  it('finding 154: one app of the group that asks for maps sends the Worker’s', async () => {
    const root = project();
    const site = app(root, 'site', '/', { 'index.html': '' });
    const admin = app(root, 'admin', '/admin/', { 'index.html': '' }, { sourcemap: true });
    const prepared = await prepareUnit(unit([site, admin]), fakeIo(root).io);
    expect(JSON.parse(readFileSync(join(prepared.dir, 'wrangler.json'), 'utf8'))['upload_source_maps']).toBe(true);
  });

  it('prepared again: what it had is gone but what a running preview keeps, .wrangler/ and .dev.vars', async () => {
    const root = project();
    const site = app(root, 'site', '/', { 'index.html': '<p>home</p>' });
    const dir = join(site.root, '.fudic', 'cloudflare', 'g');
    onDisk(join(dir, 'assets', 'gone.html'), 'old');
    onDisk(join(dir, '.wrangler', 'state', 'r2.sqlite'), 'kept');
    onDisk(join(dir, '.dev.vars'), 'FUDIC_SECRET=s\n');
    const prepared = await prepareUnit(unit([site]), fakeIo(root).io);
    expect(prepared.diagnostics).toEqual([]);
    expect(existsSync(join(dir, 'assets', 'gone.html'))).toBe(false);
    expect(existsSync(join(dir, 'assets', 'index.html'))).toBe(true);
    expect(readFileSync(join(dir, '.wrangler', 'state', 'r2.sqlite'), 'utf8')).toBe('kept');
    expect(readFileSync(join(dir, '.dev.vars'), 'utf8')).toBe('FUDIC_SECRET=s\n');
  });

  it('the developer’s Wrangler file is read (JSONC), its clashes are FUD1611, and nothing is bundled after an error', async () => {
    const root = project();
    const site = app(root, 'site', '/', { 'index.html': '' });
    onDisk(join(site.root, 'wrangler.jsonc'), '{\n  // mine\n  "main": "src/index.ts",\n  "vars": { "A": "1" },\n}\n');
    const { io, asked } = fakeIo(root);
    const prepared = await prepareUnit(unit([site]), io);
    expect(prepared.diagnostics.map((d) => d.code)).toEqual(['FUD1611']);
    expect(prepared.diagnostics[0]!.message).toContain('wrangler.jsonc writes "main"');
    expect(JSON.parse(readFileSync(join(prepared.dir, 'wrangler.json'), 'utf8'))['vars']).toEqual({ A: '1' });
    // The types of its bindings, since there is a file; no bundle after an error.
    expect(asked.map((a) => a.args[0])).toEqual(['types']);
    expect(asked[0]!.cwd).toBe(site.root);
  });

  it('criterion 20: an upload limit over the plan’s body is FUD1613 naming its field; within it, nothing', async () => {
    const root = project();
    const big = app(root, 'site', '/', { 'index.html': '' }, { uploads: true, maxUpload: 300 * MB, maxUploadField: 'routes/a send.docs' });
    const prepared = await prepareUnit(unit([big]), fakeIo(root).io);
    expect(prepared.diagnostics.map((d) => d.code)).toEqual(['FUD1613']);
    expect(prepared.diagnostics[0]!.message).toContain('routes/a send.docs lets a file be 300 MB, and the plan takes a request of 100 MB');
    const wrangler = JSON.parse(readFileSync(join(prepared.dir, 'wrangler.json'), 'utf8')) as Record<string, unknown>;
    expect(wrangler['r2_buckets']).toEqual([{ binding: 'FUDIC_UPLOADS', bucket_name: 'g-uploads' }]);
    const business = app(project(), 'site', '/', { 'index.html': '' }, {
      uploads: true,
      maxUpload: 150 * MB,
      deploy: { target: 'cloudflare', group: 'g', options: { limits: { body: '200mb' } } },
    });
    expect((await prepareUnit(unit([business]), fakeIo(business.root).io)).diagnostics).toEqual([]);
  });

  it('criterion 22: a Worker over limits.workerSize, compressed, is FUD1617', async () => {
    const root = project();
    const site = app(root, 'site', '/', { 'index.html': '' }, { deploy: { target: 'cloudflare', group: 'g', options: { limits: { workerSize: 2000 } } } });
    const prepared = await prepareUnit(unit([site]), fakeIo(root, { bundleBytes: 5000 }).io);
    expect(prepared.diagnostics.map((d) => d.code)).toEqual(['FUD1617']);
    expect(prepared.diagnostics[0]!.message).toContain('the Worker of group "g" is 5 KiB compressed, and the plan takes 2 KiB');
  });

  it('criterion 21: Wrangler that cannot bundle is FUD1616 with what it said, without its stack', async () => {
    const root = project();
    const site = app(root, 'site', '/', { 'index.html': '' });
    const stderr = [
      '⛅️ wrangler 4.172.1',
      '✘ [ERROR] Could not resolve "pg"',
      '',
      '    src/server/db.ts:3:17:',
      '      3 │ import pg from "pg";',
      '',
      '    at bundle (wrangler.js:1:1)',
      'If you think this is a bug then please create an issue',
    ].join('\n');
    const prepared = await prepareUnit(unit([site]), fakeIo(root, { deploy: { code: 1, stdout: '', stderr } }).io);
    expect(prepared.diagnostics.map((d) => d.code)).toEqual(['FUD1616']);
    const message = prepared.diagnostics[0]!.message;
    expect(message).toContain('Could not resolve "pg"');
    expect(message).toContain('src/server/db.ts:3:17');
    expect(message).not.toContain('at bundle');
    expect(message).not.toContain('If you think');
  });

  it('a project without Wrangler: FUD1615, nothing prepared', async () => {
    const root = project(false);
    const prepared = await prepareUnit(unit([app(root, 'site', '/', {})]), fakeIo(root).io);
    expect(prepared.dir).toBe('');
    expect(prepared.diagnostics.map((d) => d.code)).toEqual(['FUD1615']);
    expect(prepared.diagnostics[0]!.message).toContain('needs wrangler');
  });

  it('several apps: prepared where they meet, or beside the group’s Wrangler file', async () => {
    const root = project();
    const site = app(root, 'apps/site', '/', { 'index.html': '' });
    const admin = app(root, 'apps/admin', '/admin/', { 'index.html': '' });
    const met = await prepareUnit(unit([site, admin]), fakeIo(root).io);
    expect(met.dir).toBe(join(root, 'apps', '.fudic', 'cloudflare', 'g'));
    expect(existsSync(join(met.dir, 'assets', 'admin', 'index.html'))).toBe(true);
    onDisk(join(root, 'wrangler.g.jsonc'), '{}');
    const beside = await prepareUnit(unit([site, admin]), fakeIo(root).io);
    expect(beside.dir).toBe(join(root, '.fudic', 'cloudflare', 'g'));
  });

  it('types that are fresh are not written again; an app without deploy takes the free plans’ limits', async () => {
    const root = project();
    const site = app(root, 'site', '/', { 'index.html': '' });
    const { deploy: _dropped, ...bare } = site;
    onDisk(join(site.root, 'wrangler.jsonc'), '{}');
    onDisk(join(site.root, TYPES_FILE), '');
    utimesSync(join(site.root, 'wrangler.jsonc'), new Date(1000), new Date(1000));
    const { io, asked } = fakeIo(root, { bundleBytes: 4 * MB });
    const prepared = await prepareUnit(unit([bare as BuiltApp]), io);
    expect(asked.map((a) => a.args[0])).toEqual(['deploy']);
    // 4 MB of noise is over the free 3 MB.
    expect(prepared.diagnostics.map((d) => d.code)).toEqual(['FUD1617']);
  });

  it('two apps of a group that read different Wrangler files: FUD1621 naming both, nothing prepared', async () => {
    const root = project();
    const site = app(root, 'apps/site', '/', { 'index.html': '' });
    const admin = app(root, 'apps/admin', '/admin/', { 'index.html': '' });
    onDisk(join(site.root, 'wrangler.jsonc'), '{}');
    onDisk(join(admin.root, 'wrangler.jsonc'), '{}');
    const { io, asked } = fakeIo(root);
    const prepared = await prepareUnit(unit([site, admin]), io);
    expect(prepared.dir).toBe('');
    expect(prepared.diagnostics.map((d) => d.code)).toEqual(['FUD1621']);
    expect(prepared.diagnostics[0]!.message).toContain('the apps of group "g" read different Wrangler files');
    expect(prepared.diagnostics[0]!.message).toContain(join(admin.root, 'wrangler.jsonc'));
    expect(asked).toEqual([]);
  });

  it('a types file failing is said, and does not stop the group', async () => {
    const root = project();
    const site = app(root, 'site', '/', { 'index.html': '' });
    onDisk(join(site.root, 'wrangler.jsonc'), '{}');
    const { io, logged } = fakeIo(root, { types: { code: 1, stdout: '', stderr: 'no' } });
    expect((await prepareUnit(unit([site]), io)).diagnostics).toEqual([]);
    expect(logged).toEqual([`  ${TYPES_FILE} was not written: wrangler types failed`]);
  });
});

describe('limitProblems (criterion 23)', () => {
  const laid = (path: string) => ({ from: path, path, kind: 'other' as const, app: {} as BuiltApp });

  it('more files than limits.files, and one over 25 MiB: FUD1618 each', () => {
    const found = limitProblems(unit([]), [laid('/a'), laid('/big.mp4'), laid('/c')], { ...FREE_LIMITS, files: 2 }, (p) => (p === '/big.mp4' ? 26 * MB : 1));
    expect(found.map((d) => d.code)).toEqual(['FUD1618', 'FUD1618']);
    expect(found[0]!.message).toContain('group "g" has 3 files, and a version takes 2');
    expect(found[1]!.message).toContain('/big.mp4 of group "g" is 26 MiB, and Cloudflare serves files of at most 25 MiB');
  });

  it('an app with uploads and no field of its own names serve.uploads.maxFileSize', () => {
    const big = { uploads: true, maxUpload: 200 * MB } as BuiltApp;
    expect(limitProblems(unit([big]), [], FREE_LIMITS, () => 0)[0]!.message).toContain('serve.uploads.maxFileSize');
  });
});

describe('the pieces', () => {
  it('worker.mjs imports every app’s server relative to where it is, with its base and its uploads', () => {
    const root = project();
    const a = app(root, 'site', '/', {}, { uploads: true });
    const text = workerModule(unit([a]), join(root, 'site', '.fudic', 'cloudflare', 'g'), join(root, 'site', 'node_modules', 'w.js'));
    expect(text).toContain("import { createWorker } from \"../../../node_modules/w.js\";");
    expect(text).toContain('import * as app0 from "../../edge/server.mjs";');
    expect(text).toContain('createWorker([{ ...app0, base: "/", uploads: true }], env);');
    // A file in the folder itself.
    expect(workerModule(unit([a]), join(root, 'site', '.fudic', 'edge'), join(root, 'site', '.fudic', 'edge', 'w.js'))).toContain('from "./w.js"');
  });

  it('assetPath: a page as <path>.html, an app’s home and the rest as laid', () => {
    const at = { base: '/mcp/' } as BuiltApp;
    expect(assetPath({ from: '', path: '/mcp/about/index.html', kind: 'page', app: at, page: '/mcp/about' })).toBe('/mcp/about.html');
    expect(assetPath({ from: '', path: '/mcp/index.html', kind: 'page', app: at, page: '/mcp/' })).toBe('/mcp/index.html');
    expect(assetPath({ from: '', path: '/mcp/logo.svg', kind: 'other', app: at })).toBe('/mcp/logo.svg');
  });

  it('wranglerError: the ✘ [ERROR] blocks, or the last lines', () => {
    expect(wranglerError({ code: 1, stdout: 'a\nb\nc\nd\ne\nf\ng', stderr: '' })).toBe('c\n  d\n  e\n  f\n  g');
    expect(wranglerError({ code: 1, stdout: '\u001b[31m✘ [ERROR]\u001b[0m one\n✘ [ERROR] two', stderr: '' })).toBe('one\n  two');
  });

  it('types: stale when missing or older than the Wrangler file; its args relative', () => {
    const root = project();
    onDisk(join(root, 'wrangler.jsonc'), '{}');
    expect(typesStale(join(root, 'wrangler.jsonc'), root)).toBe(true);
    onDisk(join(root, TYPES_FILE), '');
    utimesSync(join(root, 'wrangler.jsonc'), new Date(1000), new Date(1000));
    expect(typesStale(join(root, 'wrangler.jsonc'), root)).toBe(false);
    utimesSync(join(root, 'wrangler.jsonc'), new Date(), new Date(Date.now() + 10_000));
    expect(typesStale(join(root, 'wrangler.jsonc'), root)).toBe(true);
    expect(typesArgs(join(root, '..', 'wrangler.g.jsonc'), root)).toEqual(['types', TYPES_FILE, '--config', '../wrangler.g.jsonc', '--include-runtime=false']);
  });
});
