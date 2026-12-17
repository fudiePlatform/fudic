/**
 * SDD-94 criterion 7 — fudic-connector-folder from end to end, as a person would use it: this
 * branch's CLI, run here, adds the connector, builds, previews, deploys twice, to an environment,
 * dry, with --json, and the published folder is undone and served.
 *
 *   node --test e2e.test.mjs
 *
 * fudic.json and .gitignore are put back after, whatever happened; what it publishes and prepares
 * is removed before it starts (both are ignored by git).
 */

import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const CLI = fileURLToPath(new URL('../../../packages/cli/dist/bin.js', import.meta.url));
const PUBLISHED = join(HERE, 'published');
const KEPT = ['fudic.json', '.gitignore'];
const NOT_FUDIC = 'fudic-connector-folder 0.0.0 is not part of fudic: it runs on this machine with your session of its platform.';

/** `fudic <args>` here: its exit code and what it wrote. */
function fudic(...args) {
  const run = spawnSync(process.execPath, [CLI, ...args], { cwd: HERE, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  return { code: run.status, out: run.stdout, err: run.stderr, all: `${run.stdout}${run.stderr}` };
}

/** A port nothing listens on. */
async function freePort() {
  const server = createServer();
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address();
  await new Promise((done) => server.close(done));
  return port;
}

/** Starts `args` with Node here; resolves once `url` answers. */
async function serving(args, url, env = {}) {
  const child = spawn(process.execPath, args, { cwd: HERE, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let said = '';
  child.stdout.on('data', (chunk) => (said += chunk));
  child.stderr.on('data', (chunk) => (said += chunk));
  const deadline = Date.now() + 120_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`it stopped before it answered:\n${said}`);
    if (Date.now() > deadline) throw new Error(`nothing answered at ${url}:\n${said}`);
    try {
      await fetch(url, { method: 'HEAD' });
      return { said: () => said, stop: () => new Promise((done) => (child.exitCode !== null ? done() : (child.once('exit', done), child.kill()))) };
    } catch {
      await new Promise((done) => setTimeout(done, 200));
    }
  }
}

const read = (path) => readFileSync(join(PUBLISHED, path), 'utf8');

describe('fudic-connector-folder, end to end', () => {
  const kept = Object.fromEntries(KEPT.map((name) => [name, readFileSync(join(HERE, name), 'utf8')]));

  before(() => {
    for (const dir of [PUBLISHED, join(HERE, '.fudic', 'folder')]) rmSync(dir, { recursive: true, force: true });
  });

  after(() => {
    for (const [name, text] of Object.entries(kept)) writeFileSync(join(HERE, name), text);
  });

  it('fudic add: the connector, said not to be part of fudic', () => {
    const ran = fudic('add', 'fudic-connector-folder');
    assert.equal(ran.code, 0, ran.all);
    assert.ok(ran.out.includes(NOT_FUDIC), ran.out);
    assert.ok(readFileSync(join(HERE, '.gitignore'), 'utf8').includes('.fudic/folder/'));
  });

  it('fudic build: prepared, naming the connector and its version', () => {
    const ran = fudic('build');
    assert.equal(ran.code, 0, ran.all);
    assert.match(ran.out, /prepared demo with fudic-connector-folder 0\.0\.0 · \/ · \.fudic\/folder\/demo/u);
    assert.ok(existsSync(join(HERE, '.fudic', 'folder', 'demo', 'files.json')));
  });

  it('fudic preview: the page painted at build with its ETag, a 304 for it, and a route of the server', async () => {
    const port = await freePort();
    const preview = await serving([CLI, 'preview', '--port', String(port)], `http://localhost:${port}/`);
    try {
      const home = await fetch(`http://localhost:${port}/`);
      assert.equal(home.status, 200);
      assert.ok((await home.text()).includes('Published to a folder'));
      const etag = home.headers.get('etag');
      assert.ok(etag !== null && etag.length > 2, `an ETag, not ${etag}`);
      const again = await fetch(`http://localhost:${port}/`, { headers: { 'If-None-Match': etag } });
      assert.equal(again.status, 304);
      const hello = await fetch(`http://localhost:${port}/hello/ana`);
      assert.equal(hello.status, 200);
      assert.ok((await hello.text()).includes('Hello, ana'));
    } finally {
      await preview.stop();
    }
  });

  it('fudic deploy --dry-run: what it would publish, nothing published', () => {
    const ran = fudic('deploy', '--dry-run');
    assert.equal(ran.code, 0, ran.all);
    assert.ok(ran.out.includes('▸ demo  would publish to fudic-connector-folder 0.0.0'), ran.out);
    assert.ok(ran.out.includes('would publish release 1 to published/releases/1'), ran.out);
    assert.equal(existsSync(PUBLISHED), false);
  });

  it('fudic deploy: release 1 with a new secret, its version and how to undo it', () => {
    const ran = fudic('deploy');
    assert.equal(ran.code, 0, ran.all);
    assert.ok(ran.out.includes('FUDIC_SECRET: a new one, in secret'), ran.out);
    assert.ok(ran.out.includes('version 1  ·  to undo: node published/undo.mjs'), ran.out);
    assert.equal(read('current'), '1\n');
  });

  it('fudic deploy again: release 2, the secret untouched', () => {
    const secret = read('secret');
    const ran = fudic('deploy');
    assert.equal(ran.code, 0, ran.all);
    assert.ok(!ran.out.includes('FUDIC_SECRET'), ran.out);
    assert.ok(ran.out.includes('version 2  ·  to undo: node published/undo.mjs'), ran.out);
    assert.equal(read('current'), '2\n');
    assert.equal(read('secret'), secret);
  });

  it('fudic deploy --env staging: its own folder and secret, the default one untouched', () => {
    const ran = fudic('deploy', '--env', 'staging');
    assert.equal(ran.code, 0, ran.all);
    assert.ok(ran.out.includes('▸ demo (staging)  publishing to fudic-connector-folder 0.0.0'), ran.out);
    assert.ok(ran.out.includes('to undo: node published/staging/undo.mjs'), ran.out);
    assert.equal(read('staging/current'), '1\n');
    assert.notEqual(read('staging/secret'), read('secret'));
    assert.equal(read('current'), '2\n');
  });

  it('fudic deploy --json: only JSON on stdout, release 3', () => {
    const ran = fudic('deploy', '--json');
    assert.equal(ran.code, 0, ran.all);
    const { groups } = JSON.parse(ran.out);
    assert.deepEqual(groups, [
      {
        group: 'demo',
        target: 'fudic-connector-folder',
        connector: { name: 'fudic-connector-folder', version: '0.0.0' },
        urls: [],
        version: '3',
        undo: 'node published/undo.mjs',
        diagnostics: [],
      },
    ]);
  });

  it('undo: current goes back to release 2, and start.mjs serves it with the folder’s secret', async () => {
    const undo = spawnSync(process.execPath, [join(PUBLISHED, 'undo.mjs')], { cwd: HERE, encoding: 'utf8' });
    assert.equal(undo.status, 0, undo.stderr);
    assert.ok(undo.stdout.includes('current: release 2 (was 3)'), undo.stdout);
    assert.equal(read('current'), '2\n');
    const port = await freePort();
    const site = await serving([join(PUBLISHED, 'start.mjs')], `http://127.0.0.1:${port}/`, { PORT: String(port) });
    try {
      assert.ok(site.said().includes('release 2'), site.said());
      const home = await fetch(`http://127.0.0.1:${port}/`);
      assert.equal(home.status, 200);
      const hello = await fetch(`http://127.0.0.1:${port}/hello/ana`);
      assert.equal(hello.status, 200);
      assert.ok((await hello.text()).includes('Hello, ana'));
    } finally {
      await site.stop();
    }
  });

  it('undo of the first release: it says there is none before it', () => {
    const undo = spawnSync(process.execPath, [join(PUBLISHED, 'staging', 'undo.mjs')], { cwd: HERE, encoding: 'utf8' });
    assert.equal(undo.status, 1);
    assert.ok(undo.stderr.includes('release 1 is the first: there is none before it'), undo.stderr);
  });
});
