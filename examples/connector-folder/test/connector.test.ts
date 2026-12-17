/** SDD-94 §3.6: the connector as fudic loads it, its preview, and what `fudic add` writes. */

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CONTRACT, type Prepared } from '@fudic/deploy';
import { connector } from '../src/index.js';
import { deployUnit } from '../src/deploy.js';
import { SCHEMA, TARGET } from '../src/options.js';
import { prepareUnit } from '../src/prepare.js';
import { answering, previewUnit, randomSecret } from '../src/preview.js';
import { scaffoldPlan } from '../src/scaffold.js';
import { builtApp, fakeIo, unitOf } from './helpers.js';

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

/** A port where something answers. */
async function listening(): Promise<number> {
  const server = createServer((_req, res) => res.end('ok'));
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return (server.address() as AddressInfo).port;
}

/** A port where nothing does. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  await new Promise((done) => server.close(done));
  return port;
}

describe('the connector', () => {
  it('speaks this contract, by its package name, with every member in its own file', async () => {
    expect(connector.target).toBe(TARGET);
    expect(connector.contract).toBe(CONTRACT);
    expect(connector.schema).toBe(SCHEMA);
    expect(connector.prepare).toBe(prepareUnit);
    expect(connector.preview).toBe(previewUnit);
    expect(connector.deploy).toBe(deployUnit);
    expect(connector.scaffold).toBe(scaffoldPlan);
  });

  it('the folder gives no modules of its own: nothing external, nothing to stand in for', async () => {
    expect(connector.external('node:fs')).toBe(false);
    expect(connector.external('cloudflare:workers')).toBe(false);
    expect(await connector.devAliases('/x')).toEqual({});
  });

  it('scaffold: nothing to install or write but the prepared folder, out of git', () => {
    expect(scaffoldPlan({ root: '/apps/demo', id: 'demo', group: 'demo' })).toEqual({
      files: [],
      devDependencies: {},
      types: [],
      allowBuilds: [],
      ignored: { dir: '/apps/demo', entries: ['.fudic/folder/'] },
    });
  });
});

describe('preview', () => {
  it('randomSecret: 32 random bytes, base64url', () => {
    const one = randomSecret();
    expect(one).toMatch(/^[\w-]{43}$/u);
    expect(randomSecret()).not.toBe(one);
  });

  it('answering: the URL once something answers there, after waiting for it', async () => {
    const port = await closedPort();
    const url = `http://127.0.0.1:${port}/`;
    const late = createServer((_req, res) => res.end('ok'));
    servers.push(late);
    setTimeout(() => late.listen(port, '127.0.0.1'), 50);
    expect(await answering(url, new Promise(() => {}), 10)).toBe(url);
  });

  it('answering: an error when the server stops before it answers', async () => {
    const port = await closedPort();
    await expect(answering(`http://127.0.0.1:${port}/`, Promise.resolve(1), 10)).rejects.toThrow('the server stopped before it answered');
  });

  it('previewUnit: serve.mjs of the prepared folder with this Node, its port, a secret and cookies for http; ready, then closed', async () => {
    const port = await listening();
    const dir = join('/apps', 'demo', '.fudic', 'folder', 'demo');
    const group: Prepared = { unit: unitOf([builtApp('/apps/demo')]), dir, diagnostics: [] };
    const { io, started, stops, logged } = fakeIo('/apps/demo');
    const running = previewUnit(group, port, io);
    expect(await running.ready).toBe(`http://127.0.0.1:${port}/`);
    expect(started).toHaveLength(1);
    const [start] = started;
    expect(start!.command).toBe(process.execPath);
    expect(start!.args).toEqual([join(dir, 'serve.mjs')]);
    expect(start!.options.cwd).toBe(dir);
    expect(start!.options.env).toMatchObject({ PORT: String(port), FUDIC_SECURE_COOKIES: 'false' });
    expect(start!.options.env!['FUDIC_SECRET']).toMatch(/^[\w-]{43}$/u);
    // Its lines go to the person.
    start!.options.line('serving');
    expect(logged).toEqual(['serving']);
    await running.close();
    expect(stops()).toBe(1);
  });
});
