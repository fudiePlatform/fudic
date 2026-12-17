/**
 * SDD-92 §4.7, §4.9, criterion 29: `fudic preview` runs `wrangler dev` on what was prepared, with
 * the developer's `.dev.vars` and a secret; `cloudflare:workers` in Node is `getPlatformProxy`'s env
 * from the developer's Wrangler file — beside `fudic.json`, or `wrangler.<group>.jsonc` up the tree.
 */

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BuiltApp, DeployIo, Prepared } from '@fudic/deploy';
import { devVars, previewUnit, randomSecret } from '../src/connector/preview.js';
import { groupWranglerFile, wranglerFileOf } from '../src/wrangler-file.js';

// The module's own `env` loads Wrangler from where the tests run: a stand-in there, the real
// lookup anywhere else.
vi.mock('@fudic/deploy', async (original) => {
  const actual = await original<typeof import('@fudic/deploy')>();
  return {
    ...actual,
    importFromProject: async (from: string, name: string) =>
      from === process.cwd() && name === 'wrangler'
        ? { getPlatformProxy: async () => ({ env: { FROM: 'the module' } }) }
        : actual.importFromProject(from, name),
  };
});

function onDisk(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

const temp = (): string => mkdtempSync(join(tmpdir(), 'fudic-cf-dev-'));

/** A prepared group of the app at `root`. */
function preparedAt(root: string): Prepared {
  const dir = join(root, '.fudic', 'cloudflare', 'g');
  mkdirSync(dir, { recursive: true });
  onDisk(join(root, 'node_modules', 'wrangler', 'package.json'), '{}');
  const app = { root } as BuiltApp;
  return { unit: { name: 'g', apps: [app], runtime: [app] }, dir, diagnostics: [] };
}

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise((resolve) => s.close(resolve))));
});

describe('the Wrangler file of an app', () => {
  it('wrangler.jsonc, .json or .toml beside fudic.json, in that order', () => {
    const root = temp();
    expect(wranglerFileOf(root)).toBeUndefined();
    onDisk(join(root, 'wrangler.toml'), '');
    expect(wranglerFileOf(root)).toBe(join(root, 'wrangler.toml'));
    onDisk(join(root, 'wrangler.jsonc'), '{}');
    expect(wranglerFileOf(root)).toBe(join(root, 'wrangler.jsonc'));
  });

  it('else wrangler.<group>.jsonc (or .json) up the tree, the group from deploy.group or the id', () => {
    const ws = temp();
    const app = join(ws, 'apps', 'tienda');
    onDisk(join(app, 'fudic.json'), JSON.stringify({ id: 'tienda', deploy: { target: 'cloudflare', group: 'shop' } }));
    expect(wranglerFileOf(app)).toBeUndefined();
    onDisk(join(ws, 'wrangler.shop.json'), '{}');
    expect(wranglerFileOf(app)).toBe(join(ws, 'wrangler.shop.json'));
    onDisk(join(ws, 'apps', 'wrangler.shop.jsonc'), '{}');
    expect(wranglerFileOf(app)).toBe(join(ws, 'apps', 'wrangler.shop.jsonc'));
    const byId = join(ws, 'apps', 'admin');
    onDisk(join(byId, 'fudic.json'), JSON.stringify({ id: 'admin' }));
    onDisk(join(ws, 'wrangler.admin.jsonc'), '{}');
    expect(wranglerFileOf(byId)).toBe(join(ws, 'wrangler.admin.jsonc'));
    expect(groupWranglerFile(ws, 'nobody-92')).toBeUndefined();
  });

  it('no fudic.json, or no group and no id: none', () => {
    const ws = temp();
    expect(wranglerFileOf(join(ws, 'x'))).toBeUndefined();
    const noId = join(ws, 'y');
    onDisk(join(noId, 'fudic.json'), JSON.stringify({ kind: 'app' }));
    expect(wranglerFileOf(noId)).toBeUndefined();
  });
});

describe('preview: wrangler dev on what was prepared', () => {
  it('.dev.vars: the developer’s, with a secret and cookies without Secure when it does not say', () => {
    const root = temp();
    const prepared = preparedAt(root);
    expect(devVars(prepared)).toMatch(/^FUDIC_SECRET=[\w-]{43}\nFUDIC_SECURE_COOKIES=false\n$/u);
    onDisk(join(root, 'wrangler.jsonc'), '{}');
    onDisk(join(root, '.dev.vars'), 'API_KEY=1');
    expect(devVars(prepared)).toMatch(/^API_KEY=1\nFUDIC_SECRET=[\w-]{43}\nFUDIC_SECURE_COOKIES=false\n$/u);
    onDisk(join(root, '.dev.vars'), 'FUDIC_SECRET=mine\nFUDIC_SECURE_COOKIES=true\n');
    expect(devVars(prepared)).toBe('FUDIC_SECRET=mine\nFUDIC_SECURE_COOKIES=true\n');
    expect(randomSecret()).not.toBe(randomSecret());
  });

  it('starts wrangler dev with the prepared config on the port, and is ready once it answers', async () => {
    const root = temp();
    const prepared = preparedAt(root);
    const server = createServer((_req, res) => res.end('ok')).listen(0, '127.0.0.1');
    servers.push(server);
    await new Promise((resolve) => server.once('listening', resolve));
    const port = (server.address() as AddressInfo).port;
    const started: { args: readonly string[]; cwd?: string }[] = [];
    const stop = vi.fn(async () => 0);
    const io = {
      root,
      log: () => undefined,
      run: async () => ({ code: 0, stdout: '', stderr: '' }),
      start: (_node: string, args: readonly string[], options: { cwd?: string }) => {
        started.push({ args, ...(options.cwd === undefined ? {} : { cwd: options.cwd }) });
        return { exited: new Promise<number>(() => undefined), stop };
      },
    } as unknown as DeployIo;
    const running = previewUnit(prepared, port, io);
    expect(await running.ready).toBe(`http://127.0.0.1:${port}/`);
    expect(started[0]!.cwd).toBe(prepared.dir);
    expect(started[0]!.args.slice(1)).toEqual(['dev', '--config', join(prepared.dir, 'wrangler.json'), '--port', String(port), '--ip', '127.0.0.1', '--show-interactive-dev-session=false']);
    expect(readFileSync(join(prepared.dir, '.dev.vars'), 'utf8')).toMatch(/^FUDIC_SECRET=/u);
    await running.close();
    expect(stop).toHaveBeenCalledOnce();
  });

  it('wrangler dev that ends before it answers: ready rejects', async () => {
    const root = temp();
    const io = {
      root,
      log: () => undefined,
      start: () => ({ exited: Promise.resolve(1), stop: async () => 1 }),
    } as unknown as DeployIo;
    // A port nobody listens on.
    const probe = createServer().listen(0, '127.0.0.1');
    await new Promise((resolve) => probe.once('listening', resolve));
    const port = (probe.address() as AddressInfo).port;
    await new Promise((resolve) => probe.close(resolve));
    await expect(previewUnit(preparedAt(root), port, io).ready).rejects.toThrow('wrangler dev stopped before it answered');
  });
});

describe('@fudic/cloudflare/dev (criterion 29)', () => {
  it('platformEnv: getPlatformProxy with the developer’s file, persisted; without one, Wrangler’s defaults', async () => {
    const { platformEnv } = await import('../src/dev/index.js');
    const proxy = vi.fn(async () => ({ env: { FUDIC_UPLOADS: 'r2', A: '1' } }));
    const root = temp();
    expect(await platformEnv(root, { getPlatformProxy: proxy })).toEqual({ FUDIC_UPLOADS: 'r2', A: '1' });
    expect(proxy).toHaveBeenLastCalledWith({ persist: true });
    onDisk(join(root, 'wrangler.jsonc'), '{}');
    await platformEnv(root, { getPlatformProxy: proxy });
    expect(proxy).toHaveBeenLastCalledWith({ configPath: join(root, 'wrangler.jsonc'), persist: true });
  });

  it('env: what the module gives, from where it runs', async () => {
    const { env } = await import('../src/dev/index.js');
    expect(env).toEqual({ FROM: 'the module' });
  });

  it('projectWrangler: the project’s own Wrangler; without one, FUD1615 with the command that installs it', async () => {
    const { projectWrangler } = await import('../src/dev/index.js');
    const root = temp();
    onDisk(join(root, 'node_modules', 'wrangler', 'package.json'), JSON.stringify({ exports: { '.': { default: './cli.mjs' } } }));
    onDisk(join(root, 'node_modules', 'wrangler', 'cli.mjs'), 'export const getPlatformProxy = async () => ({ env: { OWN: "1" } });\n');
    expect(await (await projectWrangler(root)).getPlatformProxy({})).toEqual({ env: { OWN: '1' } });
    await expect(projectWrangler(temp())).rejects.toThrow(/FUD1615[\s\S]*fudic add cloudflare/u);
  });
});
