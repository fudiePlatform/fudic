/**
 * `.fudic/edge/server.mjs` (SDD-81 §3.10): the module the build leaves for preview and any
 * adapter, written to disk and imported as an adapter would, then asked what `createServer` asks.
 */

import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ServerApp } from '@fudic/server';
import { emitServerModule, type ServerModuleInput } from '../src/server-module.js';

interface Built {
  readonly createApp: (io: { prerendered(pathname: string): Promise<string | null> }) => ServerApp;
  readonly config: unknown;
  readonly bench?: boolean;
}

/** The module of `input`, with `chunks` beside it, imported. */
async function load(input: Partial<ServerModuleInput>, chunks: Record<string, string> = {}): Promise<{ text: string; mod: Built }> {
  const dir = mkdtempSync(join(tmpdir(), 'fudic-server-mjs-'));
  for (const [file, text] of Object.entries(chunks)) writeFileSync(join(dir, file), text);
  const text = emitServerModule({
    base: '/app/',
    locales: [],
    headers: { page: { 'Content-Security-Policy': "script-src 'nonce-{nonce}'" }, sw: { 'Content-Security-Policy': "script-src 'self' 'unsafe-eval'" }, assets: [] },
    files: { manifest: '/fudic-routes.json', worker: '/fudic-sw.js' },
    routes: [],
    errorPages: [],
    errorHints: [],
    config: {},
    ...input,
  });
  writeFileSync(join(dir, 'server.mjs'), text);
  return { text, mod: (await import(pathToFileURL(join(dir, 'server.mjs')).href)) as Built };
}

const page = (name: string): string => `export const name = ${JSON.stringify(name)};\nexport function render() {}\n`;
const none = { prerendered: async () => null };

describe('server.mjs', () => {
  it('carries the app: base, locales, headers, its own files, and fudic.json’s serve as config', async () => {
    const { mod } = await load({ config: { trustProxy: true, uploads: { maxFiles: 3 } } });
    const app = mod.createApp(none);
    expect(app.base).toBe('/app/');
    expect(app.locales).toEqual([]);
    expect(app).not.toHaveProperty('prefixFirstLocale');
    expect(app.headers.page).toEqual({ 'Content-Security-Policy': "script-src 'nonce-{nonce}'" });
    expect(app.files).toEqual({ manifest: '/fudic-routes.json', worker: '/fudic-sw.js' });
    expect(mod.config).toEqual({ trustProxy: true, uploads: { maxFiles: 3 } });
  });

  it('routes in order; one with a chunk renders, one without only has its prerendered page', async () => {
    const { mod, text } = await load(
      { routes: [{ pattern: '/a', hints: ['</a.css>; rel=preload'], file: 'a.js' }, { pattern: '/b', hints: [] }] },
      { 'a.js': page('a') },
    );
    // Fixed text: a bundler of an adapter follows it.
    expect(text).toContain('() => import("./a.js")');
    const app = mod.createApp(none);
    const routes = app.routes();
    expect(routes.map((r) => [r.pattern, r.renders])).toEqual([
      ['/a', true],
      ['/b', false],
    ]);
    expect(await routes[0]!.hints()).toEqual(['</a.css>; rel=preload']);
    expect(((await app.module('/a')) as unknown as { name: string }).name).toBe('a');
    expect(() => app.module('/b')).toThrow('no render module for /b');
  });

  it('each list of hints once: routes that announce the same one share it', async () => {
    const main = '</main.js>; rel=modulepreload';
    const { mod, text } = await load({
      routes: [
        { pattern: '/a', hints: [main], file: 'a.js' },
        { pattern: '/b', hints: ['</b.css>; rel=preload'], file: 'a.js' },
        { pattern: '/c', hints: [main], file: 'a.js' },
      ],
    }, { 'a.js': page('a') });
    expect(text.split(main)).toHaveLength(2); // the list is written once
    expect(text).toContain(`const HINTS = [${JSON.stringify([main])}, ${JSON.stringify(['</b.css>; rel=preload'])}];`);
    const routes = mod.createApp(none).routes();
    expect(await Promise.all(routes.map((r) => r.hints()))).toEqual([[main], ['</b.css>; rel=preload'], [main]]);
  });

  it('a route the build only prerendered (paramFallback: notFound) says so; any other does not (finding 16)', async () => {
    const { mod } = await load(
      { routes: [{ pattern: '/blog/:slug', hints: [], file: 'a.js', prerenderedOnly: true }, { pattern: '/a', hints: [], file: 'a.js' }] },
      { 'a.js': page('a') },
    );
    expect(mod.createApp(none).routes().map((r) => r.prerenderedOnly)).toEqual([true, undefined]);
  });

  it('prerendered is what the host gives it', async () => {
    const { mod } = await load({});
    const app = mod.createApp({ prerendered: async (path) => (path === '/x' ? '<p>x</p>' : null) });
    expect(await app.prerendered('/x')).toBe('<p>x</p>');
    expect(await app.prerendered('/y')).toBeNull();
  });

  it('one locale: its single error page, with the hints of the app’s', async () => {
    const { mod } = await load({ errorPages: [{ locale: '', file: 'error.js' }], errorHints: ['</e.css>'] }, { 'error.js': page('error') });
    const found = await mod.createApp(none).errorPage(undefined);
    expect((found!.module as unknown as { name: string }).name).toBe('error');
    expect(found!.hints).toEqual(['</e.css>']);
  });

  it('two or more locales: each its own, the first without one, none for an unknown one', async () => {
    const { mod } = await load(
      { locales: ['es', 'en'], errorPages: [{ locale: 'es', file: 'es.js' }, { locale: 'en', file: 'en.js' }] },
      { 'es.js': page('es'), 'en.js': page('en') },
    );
    const app = mod.createApp(none);
    const nameOf = async (locale: string | undefined): Promise<string | undefined> =>
      ((await app.errorPage(locale))?.module as unknown as { name: string } | undefined)?.name;
    expect(await nameOf('en')).toBe('en');
    expect(await nameOf(undefined)).toBe('es');
    expect(await app.errorPage('fr')).toBeNull();
  });

  it('prefixFirstLocale, when the app asks for it: the server sends a URL without a prefix to its language', async () => {
    const { mod } = await load({ locales: ['es', 'en'], prefixFirstLocale: true });
    expect(mod.createApp(none).prefixFirstLocale).toBe(true);
  });

  it('no _error.fud: null, the minimal page', async () => {
    const { mod } = await load({});
    expect(await mod.createApp(none).errorPage(undefined)).toBeNull();
  });

  it('functions: the server root’s handler when the app has them, none otherwise', async () => {
    const { mod } = await load(
      { functions: 'functions.mjs' },
      { 'functions.mjs': 'export const handler = (o) => o;\nexport const ready = Promise.resolve("loaded");\n' },
    );
    expect(mod.createApp(none).functions?.({ base: '/app/', dev: false, secureCookies: true }) as unknown).toEqual({
      base: '/app/',
      dev: false,
      secureCookies: true,
    });
    // The root's `ready` goes with it: what a Worker awaits at start.
    expect(await mod.createApp(none).ready).toBe('loaded');
    const { mod: bare, text } = await load({});
    expect(text).not.toContain('handler');
    expect(bare.createApp(none).functions).toBeUndefined();
    expect(bare.createApp(none).ready).toBeUndefined();
    // A functions.mjs without `ready`, written before it existed, still loads: no ready, same handler.
    const { mod: older } = await load({ functions: 'functions.mjs' }, { 'functions.mjs': 'export const handler = (o) => o;\n' });
    expect(older.createApp(none).ready).toBeUndefined();
    expect(older.createApp(none).functions).toBeTypeOf('function');
  });
});

describe('the workbench’s own build (SDD-82 §4.7)', () => {
  it('says so in a bench export; any other build has none', async () => {
    expect((await load({ bench: true })).mod.bench).toBe(true);
    expect((await load({})).mod.bench).toBeUndefined();
  });
});
