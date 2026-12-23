/**
 * SDD-19 §4.1/§4.2/§6.4: route discovery over the real fixtures. Only the page is a
 * route (the components under the dir are skipped), and a default for a missing
 * route is flagged (FUD0364).
 */

import { afterAll, describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverRoutes, pathsStamp,routeFolders } from '../src/discover.js';
import { resolveOptions } from '../src/options.js';

// The compiler fixtures (home.fud + its component siblings) act as a routes dir.
const root = fileURLToPath(new URL('../../compiler', import.meta.url));

describe('discoverRoutes', () => {
  it('keeps only the page as a route; components are skipped', () => {
    const { routes } = discoverRoutes(root, resolveOptions({ routesDir: 'fixtures' }).options);
    expect(routes.map((r) => r.route.pattern)).toEqual(['/home']);
    expect(routes[0]?.analysis.isPage).toBe(true);
  });

  it('flags a route default that matches no route (FUD0364)', () => {
    const { diagnostics } = discoverRoutes(
      root,
      resolveOptions({ routesDir: 'fixtures', defaults: { '/nope': { mode: 'exclude' } } }).options,
    );
    expect(diagnostics.map((d) => d.code)).toContain('FUD0364');
  });

  it('returns no routes when the dir is absent', () => {
    const { routes } = discoverRoutes(root, resolveOptions({ routesDir: 'no-such-dir' }).options);
    expect(routes).toEqual([]);
  });

  it('applies a matching route default to the mode decision', () => {
    const { routes } = discoverRoutes(
      root,
      resolveOptions({ routesDir: 'fixtures', defaults: { '/home': { mode: 'sw' } } }).options,
    );
    expect(routes[0]?.decision.mode).toBe('sw');
  });

  it('with prerender: false, a static page is rendered on demand (finding 19)', () => {
    const { routes } = discoverRoutes(root, resolveOptions({ routesDir: 'fixtures', prerender: false }).options);
    expect(routes[0]?.decision).toMatchObject({ mode: 'sw', prerender: false });
  });

  it('marks an excluded route as excluded', () => {
    const { routes } = discoverRoutes(
      root,
      resolveOptions({ routesDir: 'fixtures', defaults: { '/home': { mode: 'exclude' } } }).options,
    );
    expect(routes[0]?.decision.mode).toBe('excluded');
  });
});

describe('discoverRoutes — what parsing the routes said (SDD-35 §1.1)', () => {
  it('keeps every parse diagnostic, naming the file it is about', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fudic-discover-parse-'));
    mkdirSync(join(dir, 'routes'), { recursive: true });
    const broken = join(dir, 'routes', 'broken.fud');
    writeFileSync(broken, '<link rel="layout" href="./_layout.fud">\n<head><title>x</title></head>\n<p>hi</q></p>\n');
    writeFileSync(join(dir, 'routes', 'fine.fud'), '<link rel="layout" href="./_layout.fud">\n<head><title>x</title></head>\n');
    writeFileSync(join(dir, 'routes', '_layout.fud'), '<!DOCTYPE html>\n<html><head>@RenderHead()</head><body>@RenderBody()</body></html>\n');
    const { routes, parse } = discoverRoutes(dir, resolveOptions({ routesDir: 'routes' }).options);
    // A route that does not parse is still a route: discovery reports, it does not drop.
    expect(routes.map((r) => r.route.pattern).sort()).toEqual(['/broken', '/fine']);
    expect(parse).toEqual([expect.objectContaining({ code: 'FUD0051', file: broken, severity: 'error' })]);
  });

  it('a project whose routes parse has nothing to say', () => {
    expect(discoverRoutes(root, resolveOptions({ routesDir: 'fixtures' }).options).parse).toEqual([]);
  });
});

describe('the stamp of the routes folders (finding 172)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fudic-discover-stamp-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const turn = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

  it('lists the folder and every folder under it; none when it is not there', () => {
    mkdirSync(join(dir, 'routes', 'blog'), { recursive: true });
    writeFileSync(join(dir, 'routes', 'index.fud'), '<p>hola</p>\n');
    expect(routeFolders(join(dir, 'routes')).map((f) => f.replace(/\\/gu, '/'))).toEqual([
      join(dir, 'routes').replace(/\\/gu, '/'),
      join(dir, 'routes', 'blog').replace(/\\/gu, '/'),
    ]);
    expect(routeFolders(join(dir, 'nowhere'))).toEqual([]);
  });

  it('moves when a route is created or deleted in a folder, and when a folder goes', async () => {
    const folders = routeFolders(join(dir, 'routes'));
    const before = pathsStamp(folders);
    expect(pathsStamp(folders)).toBe(before);
    await turn();
    writeFileSync(join(dir, 'routes', 'blog', 'uno.fud'), '<p>uno</p>\n');
    const added = pathsStamp(folders);
    expect(added).not.toBe(before);
    await turn();
    unlinkSync(join(dir, 'routes', 'blog', 'uno.fud'));
    expect(pathsStamp(folders)).not.toBe(added);
    rmSync(join(dir, 'routes', 'blog'), { recursive: true });
    expect(pathsStamp(folders).split('\n')[1]).toBe('-');
  });
});
