/** SDD-92 §3.5, §4.2, criterion 16: the deploy groups of a project, and `readBuiltApp`. */

import { describe, expect, it } from 'vitest';
import { appName, deployUnits, readBuiltApp } from '../src/index.js';
import { app, deploy, tempDir, write } from './helpers.js';

describe('appName', () => {
  it('its id, or its folder without one', () => {
    expect(appName(app({ id: 'tienda' }))).toBe('tienda');
    expect(appName(app({ id: '', root: '/apps/x' }))).toBe('/apps/x');
  });
});

describe('deployUnits', () => {
  it('joins the apps with deploy by group, in the order their first app comes; the rest stay out', () => {
    const tienda = app({ id: 'tienda', base: '/', deploy: deploy('shop') });
    const admin = app({ id: 'admin', base: '/admin/', deploy: deploy('back') });
    const blog = app({ id: 'blog', base: '/blog/', deploy: deploy('shop') });
    const local = app({ id: 'local', base: '/local/' });
    const { units, diagnostics } = deployUnits([tienda, admin, local, blog]);
    expect(diagnostics).toEqual([]);
    expect(units.map((u) => [u.name, u.apps.map(appName)])).toEqual([
      ['shop', ['tienda', 'blog']],
      ['back', ['admin']],
    ]);
    // Every group carries the runtime of every app with deploy (§4.2).
    for (const u of units) expect(u.runtime.map(appName)).toEqual(['tienda', 'admin', 'blog']);
  });

  it('nothing with deploy: no unit', () => {
    expect(deployUnits([app()])).toEqual({ units: [], diagnostics: [] });
  });

  it('criterion 16: two apps of one group at the same base: FUD1614 naming both', () => {
    const a = app({ id: 'a', base: '/', deploy: deploy('g') });
    const b = app({ id: '', root: '/apps/b', base: '/', deploy: deploy('g') });
    const { diagnostics } = deployUnits([a, b]);
    expect(diagnostics.map((d) => d.code)).toEqual(['FUD1614']);
    expect(diagnostics[0]!.message).toContain('a and /apps/b');
    expect(diagnostics[0]!.message).toContain('"g"');
    // In two groups, the same base is no clash.
    expect(deployUnits([a, app({ id: 'c', base: '/', deploy: deploy('h') })]).diagnostics).toEqual([]);
  });

  it('one group, one target: an app that says another is FUD0725 on its fudic.json', () => {
    const a = app({ id: 'a', base: '/', deploy: deploy('g', 'cloudflare') });
    const b = app({ id: 'b', root: '/apps/b', base: '/b/', deploy: deploy('g', 'static') });
    const { diagnostics } = deployUnits([a, b]);
    expect(diagnostics.map((d) => d.code)).toEqual(['FUD0725']);
    expect(diagnostics[0]!.message).toContain('one group, one target');
    expect(JSON.stringify(diagnostics[0])).toContain('/apps/b/fudic.json');
  });
});

describe('readBuiltApp', () => {
  it('deploy.json as the build wrote it, or undefined when it was not built', () => {
    const root = tempDir('built');
    expect(readBuiltApp(root)).toBeUndefined();
    const built = app({ id: 'x' });
    write(root, { '.fudic/edge/deploy.json': JSON.stringify(built) });
    expect(readBuiltApp(root)).toEqual(built);
  });
});
