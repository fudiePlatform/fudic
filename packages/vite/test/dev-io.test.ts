/**
 * `devIo` (finding 172): the io of `vite dev`, which remembers what it read, resolved and walked,
 * and checks it all against the disk before handing it out — no watcher involved.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { devIo } from '../src/io.js';
import { graphOf } from '../src/build-memory.js';

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const card = (text: string): string => `<x-card>\n  <template shadowrootmode="open"><p>${text}</p></template>\n</x-card>\n`;
const LAYOUT = '<!DOCTYPE html>\n<html lang="es">\n  <head>@RenderHead()</head>\n  <body>@RenderBody()</body>\n</html>\n';

/** An app with one route that links a card, written to a fresh folder. */
function app(): { readonly dir: string; readonly route: string; readonly card: string } {
  const dir = mkdtempSync(join(tmpdir(), 'fudic-dev-io-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'routes'));
  writeFileSync(join(dir, '_layout.fud'), LAYOUT);
  writeFileSync(join(dir, 'x-card.fud'), card('uno'));
  const route = join(dir, 'routes', 'index.fud');
  writeFileSync(route, '<link rel="layout" href="../_layout.fud">\n<link rel="component" href="../x-card.fud">\n<x-card></x-card>\n');
  return { dir, route, card: join(dir, 'x-card.fud') };
}

/** The next turn of the event loop: what a save and the request after it are apart, at least. */
const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('devIo (finding 172)', () => {
  it('reads a file once while it does not move, and again once it does', async () => {
    const { card: path } = app();
    const io = devIo();
    const first = io.read(path);
    expect(io.read(path)).toBe(first);
    await turn();
    writeFileSync(path, card('dos, más larga'));
    await turn();
    expect(io.read(path)).toContain('dos, más larga');
  });

  it('throws the host error for a file that is not there', () => {
    expect(() => devIo().read(join(tmpdir(), 'fudic-no-such-file.fud'))).toThrow(/ENOENT/u);
  });

  it('keeps where an href leads while that file is there, and resolves it again when it goes', async () => {
    const { dir, route } = app();
    const io = devIo();
    const target = io.resolve(route, '../x-card.fud');
    expect(target.replace(/\\/gu, '/')).toBe(join(dir, 'x-card.fud').replace(/\\/gu, '/'));
    expect(io.resolve(route, '../x-card.fud')).toBe(target);
    await turn();
    unlinkSync(join(dir, 'x-card.fud'));
    await turn();
    // Gone: asked again, and the answer is the path it names, as `nodeIo` gives.
    expect(io.resolve(route, '../x-card.fud').replace(/\\/gu, '/')).toBe(target.replace(/\\/gu, '/'));
  });

  it('hands out the graph it kept while nothing it asked moved, and walks it again when something did', async () => {
    const { route, card: path } = app();
    const io = devIo();
    const first = graphOf(route, io);
    expect(graphOf(route, io)).toBe(first);
    await turn();
    writeFileSync(path, card('otra, más larga'));
    await turn();
    const second = graphOf(route, io);
    expect(second).not.toBe(first);
    expect(second.components.get('x-card')!.source).toContain('otra, más larga');
  });

  it('a component that goes away is a graph walked again', async () => {
    const { route, card: path } = app();
    const io = devIo();
    expect(graphOf(route, io).components.has('x-card')).toBe(true);
    await turn();
    unlinkSync(path);
    io.forget();
    await turn();
    expect(graphOf(route, io).components.has('x-card')).toBe(false);
  });

  it('forget walks every graph again, for what it does not read itself: the contracts', () => {
    const { route } = app();
    const io = devIo(() => undefined);
    const first = graphOf(route, io);
    io.forget();
    expect(graphOf(route, io)).not.toBe(first);
  });

  it('warm resolves the graphs ahead, skips one it cannot, and waits for idle', async () => {
    const { route } = app();
    const io = devIo();
    let asked = 0;
    await io.warm([join(tmpdir(), 'fudic-no-such-route.fud'), route], () => {
      asked += 1;
      return Promise.resolve();
    });
    expect(asked).toBe(2);
  });
});
