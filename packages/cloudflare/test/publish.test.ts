/**
 * SDD-92 §4.6, §4.8, §3.8, criteria 32–34 and 38: publishing a prepared group with Wrangler (a
 * stand-in that writes down what it is asked), what `fudic add cloudflare` writes, and the connector.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { BuiltApp, CommandResult, DeployIo, Prepared } from '@fudic/deploy';
import { CONTRACT } from '@fudic/deploy';
import { connector, devAliasesOf } from '../src/connector/index.js';
import { listsBucket, publishUnit, undoOf, urlsOf, versionOf } from '../src/connector/publish.js';
import { scaffoldPlan, WRANGLER_VERSION, wranglerFileFor } from '../src/connector/scaffold.js';
import { SCHEMA } from '../src/connector/limits.js';
import { TYPES_FILE } from '../src/connector/types-file.js';

function onDisk(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** A prepared group of one app, in a project with Wrangler. */
function prepared(uploads: boolean, wranglerJson = '{}'): Prepared {
  const root = mkdtempSync(join(tmpdir(), 'fudic-cf-publish-'));
  onDisk(join(root, 'node_modules', 'wrangler', 'package.json'), '{}');
  const dir = join(root, '.fudic', 'cloudflare', 'tienda');
  for (const file of ['assets/index.html', 'assets/a/b.js', 'assets/_headers']) onDisk(join(dir, file), '');
  onDisk(join(dir, 'wrangler.json'), wranglerJson);
  const app = { root, base: '/', uploads } as BuiltApp;
  return { unit: { name: 'tienda', apps: [app], runtime: [app] }, dir, diagnostics: [] };
}

const ok = (stdout = ''): CommandResult => ({ code: 0, stdout, stderr: '' });

/** Wrangler's answers, by the words of the command; what it was asked, with the secret file read. */
function wrangler(answers: Readonly<Record<string, CommandResult>>) {
  const asked: string[] = [];
  const secrets: string[] = [];
  const logged: string[] = [];
  const io = {
    root: '/',
    log: (line: string) => void logged.push(line),
    run: async (_node: string, args: readonly string[], options: { readonly stream?: boolean } = {}) => {
      const words = args.slice(1);
      // The files it keeps for other versions have their own tests (kept-files.test.ts).
      if (words[0] === 'kv') return words[2] === 'list' && words[1] === 'namespace' ? ok('[{"id":"ns","title":"tienda-files"},{"id":"ns-staging","title":"tienda-staging-files"}]') : ok('[]');
      const at = words.indexOf('--secrets-file');
      if (at >= 0) secrets.push(readFileSync(words[at + 1]!, 'utf8'));
      asked.push(`${words.filter((w) => !w.includes('secrets.json') && !w.endsWith('wrangler.json')).join(' ')}${options.stream === true ? ' (streamed)' : ''}`);
      const key = Object.keys(answers).find((k) => words.join(' ').startsWith(k));
      return key === undefined ? ok() : answers[key]!;
    },
  } as unknown as DeployIo;
  return { io, asked, secrets, logged };
}

const DEPLOYED = ok('Uploaded tienda\nDeployed tienda triggers\n  https://tienda.example.workers.dev\n  https://tienda.example.workers.dev\n');

describe('publishUnit', () => {
  it('criterion 34: --dry-run says what it would publish and runs nothing', async () => {
    const { io, asked, logged } = wrangler({});
    const result = await publishUnit(prepared(true), io, { dryRun: true });
    expect(result).toEqual({ urls: [], diagnostics: [] });
    expect(asked).toEqual([]);
    expect(logged[0]).toBe('  Worker "tienda": / · 2 files · uploads in R2 "tienda-uploads"');
    expect(logged[1]).toMatch(/^ {2}nothing published: wrangler deploy --config .*wrangler\.json$/u);
    const { io: plain, logged: said } = wrangler({});
    await publishUnit(prepared(false), plain, { dryRun: true });
    expect(said[0]).toBe('  Worker "tienda": / · 2 files');
  });

  it('criterion 38: the first deploy creates the bucket and sends a new secret, from a file that is gone after', async () => {
    const { io, asked, secrets, logged } = wrangler({ 'r2 bucket list': ok('other-uploads\n'), deploy: DEPLOYED });
    const result = await publishUnit(prepared(true), io, { dryRun: false });
    expect(result).toEqual({ urls: ['https://tienda.example.workers.dev'], undo: 'npx wrangler rollback --name tienda', diagnostics: [] });
    expect(asked).toEqual(['r2 bucket list', 'r2 bucket create tienda-uploads', 'secret list --name tienda', 'deploy --config --secrets-file (streamed)']);
    expect(secrets).toHaveLength(1);
    const secret = (JSON.parse(secrets[0]!) as { FUDIC_SECRET: string }).FUDIC_SECRET;
    expect(secret.length).toBeGreaterThanOrEqual(32);
    expect(logged).toContain('  created R2 bucket tienda-uploads');
    expect(logged).toContain('  FUDIC_SECRET: a new one, with this deploy');
  });

  it('criterion 38: a second deploy leaves the secret it has and the bucket that exists', async () => {
    const { io, asked, secrets } = wrangler({
      'r2 bucket list': ok('tienda-uploads\n'),
      'secret list': ok('[{"name":"FUDIC_SECRET","type":"secret_text"}]'),
      deploy: DEPLOYED,
    });
    await publishUnit(prepared(true), io, { dryRun: false });
    expect(asked).toEqual(['r2 bucket list', 'secret list --name tienda', 'deploy --config (streamed)']);
    expect(secrets).toEqual([]);
  });

  it('without uploads, no bucket; a Worker not yet there (secret list fails) gets its secret', async () => {
    const { io, asked } = wrangler({ 'secret list': { code: 1, stdout: '', stderr: 'not found' }, deploy: DEPLOYED });
    await publishUnit(prepared(false), io, { dryRun: false });
    expect(asked).toEqual(['secret list --name tienda', 'deploy --config --secrets-file (streamed)']);
  });

  it('FUD1619 with what Wrangler said, wherever it fails; the secret file is gone all the same', async () => {
    const fail: CommandResult = { code: 1, stdout: '', stderr: '✘ [ERROR] Authentication error [code: 10000]\n    at x (y:1:1)' };
    for (const answers of [{ 'r2 bucket list': fail }, { 'r2 bucket list': ok(''), 'r2 bucket create': fail }, { deploy: fail }]) {
      const { io, secrets } = wrangler(answers);
      const result = await publishUnit(prepared(true), io, { dryRun: false });
      expect(result.urls).toEqual([]);
      expect(result.diagnostics.map((d) => d.code)).toEqual(['FUD1619']);
      expect(result.diagnostics[0]!.message).toContain('Authentication error [code: 10000]');
      expect(result.diagnostics[0]!.message).not.toContain('at x');
      for (const text of secrets) expect(text).toContain('FUDIC_SECRET');
    }
    expect(existsSync(join(tmpdir(), 'fudic-secret-'))).toBe(false);
  });

  it('publishes with the files of the version bound, in its environment when there is one', async () => {
    const read = (group: Prepared): Record<string, unknown> => JSON.parse(readFileSync(join(group.dir, 'wrangler.json'), 'utf8')) as Record<string, unknown>;
    const top = prepared(false);
    await publishUnit(top, wrangler({ deploy: DEPLOYED }).io, { dryRun: false });
    expect(read(top)['kv_namespaces']).toEqual([{ binding: 'FUDIC_FILES', id: 'ns' }]);
    const staging = prepared(false, JSON.stringify({ name: 'tienda', env: { staging: {} } }));
    await publishUnit(staging, wrangler({ deploy: DEPLOYED }).io, { dryRun: false, env: 'staging' });
    expect(read(staging)).toEqual({ name: 'tienda', env: { staging: { kv_namespaces: [{ binding: 'FUDIC_FILES', id: 'ns-staging' }] } } });
  });

  it('publishes without them when Cloudflare does not let it keep them', async () => {
    const { io, logged } = wrangler({ deploy: DEPLOYED });
    const group = prepared(false);
    const run: DeployIo['run'] = async (node, args, options) => (args[1] === 'kv' ? { code: 1, stdout: '', stderr: '✘ [ERROR] Authentication error [code: 10000]' } : io.run(node, args, options));
    const result = await publishUnit(group, { ...io, run }, { dryRun: false });
    expect(result.urls).toEqual(['https://tienda.example.workers.dev']);
    expect(logged).toEqual(expect.arrayContaining([expect.stringContaining('Authentication error [code: 10000]')]));
    expect(readFileSync(join(group.dir, 'wrangler.json'), 'utf8')).toBe('{}');
  });

  it('urlsOf: every https URL once', () => {
    expect(urlsOf('see https://a.dev and https://b.dev/x then https://a.dev')).toEqual(['https://a.dev', 'https://b.dev/x']);
    expect(urlsOf('nothing')).toEqual([]);
    // A custom domain, as Wrangler prints it among the triggers; with workers.dev off it is the only one.
    expect(urlsOf('Deployed shop triggers (1.02 sec)\n  shop.example.com (custom domain)\n  https://shop.example.com\n')).toEqual(['https://shop.example.com']);
    expect(urlsOf('  https://a.workers.dev\n  shop.example.com (custom domain)\n')).toEqual(['https://a.workers.dev', 'https://shop.example.com']);
  });

  it('versionOf: the id Wrangler prints after "Current Version ID:"; none without it', () => {
    expect(versionOf('Deployed tienda triggers\nCurrent Version ID: 3f2a9c1e-0b7d-4c55-9e10-6a2b8f4d1c07\n')).toBe('3f2a9c1e-0b7d-4c55-9e10-6a2b8f4d1c07');
    expect(versionOf('Deployed tienda triggers\n')).toBeUndefined();
  });

  it('undoOf: wrangler rollback of the Worker', () => {
    expect(undoOf('tienda-staging')).toBe('npx wrangler rollback --name tienda-staging');
  });

  it('listsBucket: a whole word of the list, not a name inside a longer one', () => {
    expect(listsBucket('name: tienda-uploads\ncreation_date: x\n', 'tienda-uploads')).toBe(true);
    expect(listsBucket('name: tienda-uploads-staging\n', 'tienda-uploads')).toBe(false);
    expect(listsBucket('', 'tienda-uploads')).toBe(false);
  });

  it('SDD-94 §3.4: a deploy that prints its version gives it, with the undo', async () => {
    const { io } = wrangler({ 'secret list': ok('FUDIC_SECRET'), deploy: ok(`${DEPLOYED.stdout}Current Version ID: v-94\n`) });
    const result = await publishUnit(prepared(false), io, { dryRun: false });
    expect(result).toEqual({ urls: ['https://tienda.example.workers.dev'], version: 'v-94', undo: 'npx wrangler rollback --name tienda', diagnostics: [] });
  });
});

describe('publishUnit by environment (SDD-94 §3.4, criterion 5)', () => {
  const STAGING = JSON.stringify({ name: 'tienda', env: { staging: { name: 'tienda-staging' }, qa: { name: 'tienda-qa' } } });

  it('--dry-run --env staging: the Worker and the bucket of the environment, and the --env Wrangler would get', async () => {
    const { io, asked, logged } = wrangler({});
    const result = await publishUnit(prepared(true, STAGING), io, { dryRun: true, env: 'staging' });
    expect(result).toEqual({ urls: [], diagnostics: [] });
    expect(asked).toEqual([]);
    expect(logged[0]).toBe('  Worker "tienda-staging": / · 2 files · uploads in R2 "tienda-uploads-staging"');
    expect(logged[1]).toMatch(/^ {2}nothing published: wrangler deploy --config .*wrangler\.json --env staging$/u);
  });

  it('an environment the file does not declare: FUD1631 with the ones it does, in a dry run too, nothing run', async () => {
    for (const dryRun of [true, false]) {
      const { io, asked } = wrangler({});
      const result = await publishUnit(prepared(true, STAGING), io, { dryRun, env: 'prod' });
      expect(result.urls).toEqual([]);
      expect(result.diagnostics.map((d) => d.code)).toEqual(['FUD1631']);
      expect(result.diagnostics[0]!.message).toMatch(/^environment "prod" is not declared in .*wrangler\.jsonc: it declares staging, qa$/u);
      expect(asked).toEqual([]);
    }
  });

  it('a file without env: FUD1631 says to add it under "env", naming the developer’s file when it has one', async () => {
    const group = prepared(false, JSON.stringify({ name: 'tienda' }));
    onDisk(join(group.unit.apps[0]!.root, 'wrangler.jsonc'), '{}');
    const { io } = wrangler({});
    const result = await publishUnit(group, { ...io, root: group.unit.apps[0]!.root }, { dryRun: true, env: 'staging' });
    expect(result.diagnostics[0]!.message).toBe('environment "staging" is not declared in wrangler.jsonc: it declares none; add it under "env"');
  });

  it('the first deploy of an environment: its own bucket (a longer name is not it), its own secret, --env, and its undo', async () => {
    const { io, asked, secrets, logged } = wrangler({
      'r2 bucket list': ok('tienda-uploads\ntienda-uploads-staging-old\n'),
      deploy: ok(`${DEPLOYED.stdout}Current Version ID: v-staging\n`),
    });
    const result = await publishUnit(prepared(true, STAGING), io, { dryRun: false, env: 'staging' });
    expect(asked).toEqual([
      'r2 bucket list',
      'r2 bucket create tienda-uploads-staging',
      'secret list --name tienda-staging',
      'deploy --config --env staging --secrets-file (streamed)',
    ]);
    expect(secrets).toHaveLength(1);
    expect(logged).toContain('  created R2 bucket tienda-uploads-staging');
    expect(result).toEqual({
      urls: ['https://tienda.example.workers.dev'],
      version: 'v-staging',
      undo: 'npx wrangler rollback --name tienda-staging',
      diagnostics: [],
    });
  });

  it('a second deploy of an environment leaves its bucket and its secret', async () => {
    const { io, asked, secrets } = wrangler({
      'r2 bucket list': ok('tienda-uploads-staging\n'),
      'secret list': ok('[{"name":"FUDIC_SECRET"}]'),
      deploy: DEPLOYED,
    });
    await publishUnit(prepared(true, STAGING), io, { dryRun: false, env: 'staging' });
    expect(asked).toEqual(['r2 bucket list', 'secret list --name tienda-staging', 'deploy --config --env staging (streamed)']);
    expect(secrets).toEqual([]);
  });
});

describe('scaffold (criteria 32, 33)', () => {
  it('an app alone: wrangler.jsonc beside fudic.json, the packages at exact versions, the types file', () => {
    const plan = scaffoldPlan({ root: '/apps/tienda', id: 'tienda', group: 'tienda' });
    expect(plan.files.map((f) => f.path)).toEqual([join('/apps/tienda', 'wrangler.jsonc')]);
    expect(plan.files[0]!.content).toContain('"compatibility_date": "2026-12-01"');
    expect(plan.files[0]!.content).toContain('group "tienda"');
    expect(plan.files[0]!.about).toBe("yours, for what is your account's (routes, vars, bindings)");
    expect(plan.devDependencies).toEqual({ '@fudic/cloudflare': '0.1.1', wrangler: WRANGLER_VERSION });
    expect(plan.types).toEqual([TYPES_FILE]);
    // Wrangler's binaries come from these install scripts.
    expect(plan.allowBuilds).toEqual(['esbuild', 'workerd']);
    // The secrets of `wrangler dev` and its state, out of git, beside the Wrangler file.
    expect(plan.ignored).toEqual({ dir: join('/apps/tienda'), entries: ['.dev.vars*', '.wrangler/'] });
  });

  it('in a workspace: always wrangler.<group>.jsonc at its root, a group of one included', () => {
    const ws = mkdtempSync(join(tmpdir(), 'fudic-cf-scaffold-'));
    const a = join(ws, 'apps', 'a');
    expect(wranglerFileFor({ root: a, id: 'a', group: 'a', workspace: ws })).toBe(join(ws, 'wrangler.a.jsonc'));
    expect(wranglerFileFor({ root: a, id: 'a', group: 'shop', workspace: ws })).toBe(join(ws, 'wrangler.shop.jsonc'));
  });

  it('in a workspace: the group’s file found above the app is the one, so a second app joins it', () => {
    const ws = mkdtempSync(join(tmpdir(), 'fudic-cf-scaffold-'));
    onDisk(join(ws, 'apps', 'wrangler.shop.json'), '{}');
    expect(wranglerFileFor({ root: join(ws, 'apps', 'b'), id: 'b', group: 'shop', workspace: ws })).toBe(join(ws, 'apps', 'wrangler.shop.json'));
  });
});

describe('the package', () => {
  it('wrangler is the project’s, never this package’s: a plain `fudic new` installs no Wrangler, and installing it moves no folder of the store', () => {
    // The CLI depends on this package. As a peer, installing Wrangler gave this package and the
    // CLI a new folder in pnpm's store, and on Windows the `fudic.cmd` running `fudic add
    // cloudflare` was rewritten under it: the command ended in an error after doing its work.
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      peerDependencies?: Record<string, string>;
      dependencies: Record<string, string>;
    };
    expect(Object.keys(pkg.peerDependencies ?? {})).not.toContain('wrangler');
    expect(Object.keys(pkg.dependencies)).not.toContain('wrangler');
    expect(WRANGLER_VERSION).toBe('4.172.1');
  });
});

describe('the connector', () => {
  it('cloudflare: its schema, cloudflare:* left to the platform, and its pieces', () => {
    expect(connector.target).toBe('cloudflare');
    expect(connector.contract).toBe(CONTRACT);
    expect(connector.schema).toBe(SCHEMA);
    expect(connector.external('cloudflare:workers')).toBe(true);
    expect(connector.external('node:fs')).toBe(false);
    expect(connector.scaffold).toBe(scaffoldPlan);
  });

  it('devAliases: cloudflare:workers is its dev module; the types written again only when stale and Wrangler is there', async () => {
    const root = mkdtempSync(join(tmpdir(), 'fudic-cf-alias-'));
    const aliases = await connector.devAliases(root);
    expect(Object.keys(aliases)).toEqual(['cloudflare:workers']);
    expect(aliases['cloudflare:workers']!.replace(/\\/gu, '/')).toMatch(/\/dev\/index\.js$/u);
    // A Wrangler file and a Wrangler that writes the types file when run.
    onDisk(join(root, 'wrangler.jsonc'), '{}');
    onDisk(join(root, 'node_modules', 'wrangler', 'package.json'), '{}');
    onDisk(join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), `require('node:fs').writeFileSync(${JSON.stringify(join(root, TYPES_FILE))}, process.argv.slice(2).join(' '));`);
    devAliasesOf(root);
    expect(readFileSync(join(root, TYPES_FILE), 'utf8')).toBe(`types ${TYPES_FILE} --config wrangler.jsonc --include-runtime=false`);
    // Fresh: not written again.
    writeFileSync(join(root, TYPES_FILE), 'mine');
    devAliasesOf(root);
    expect(readFileSync(join(root, TYPES_FILE), 'utf8')).toBe('mine');
  });
});
