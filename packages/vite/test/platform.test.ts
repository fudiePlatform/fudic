/** SDD-92 §4.7: the platform of the app's deploy target, from its connector, as the build and dev ask it. */

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const register = vi.hoisted(() => vi.fn());
vi.mock('node:module', async (original) => ({ ...(await original<typeof import('node:module')>()), register }));

const { platformOf, registerAliases } = await import('../src/platform.js');

const CONNECTOR = `
export const connector = {
  target: 'cloudflare',
  contract: 1,
  schema: { type: 'object', additionalProperties: false, properties: { limits: { type: 'object' } } },
  external: (id) => id.startsWith('cloudflare:'),
  devAliases: async (root) => ({ 'cloudflare:workers': root + '/stand-in.mjs' }),
};
`;

function project(withConnector: boolean): string {
  const root = mkdtempSync(join(tmpdir(), 'fudic-platform-'));
  if (withConnector) {
    const dir = join(root, 'node_modules', '@fudic', 'cloudflare');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ exports: { '.': { import: './index.mjs' } } }));
    writeFileSync(join(dir, 'index.mjs'), CONNECTOR);
  }
  return root;
}

const deploy = (target: string, options: Record<string, unknown> = {}) => ({ target, group: 'g', options });

describe('platformOf', () => {
  it('no deploy, or static: no platform, nothing to say', async () => {
    expect(await platformOf(project(false), undefined)).toEqual({ platform: null, diagnostics: [] });
    expect(await platformOf(project(false), deploy('static'))).toEqual({ platform: null, diagnostics: [] });
  });

  it('a target whose connector is not installed: no platform, FUD1615', async () => {
    const found = await platformOf(project(false), deploy('cloudflare'));
    expect(found.platform).toBeNull();
    expect(found.diagnostics.map((d) => d.code)).toEqual(['FUD1615']);
  });

  it('the connector’s externals and its stand-ins in Node', async () => {
    const root = project(true);
    const found = await platformOf(root, deploy('cloudflare'));
    expect(found.diagnostics).toEqual([]);
    expect(found.platform!.external('cloudflare:workers')).toBe(true);
    expect(found.platform!.external('node:fs')).toBe(false);
    expect(found.platform!.aliases).toEqual({ 'cloudflare:workers': `${root}/stand-in.mjs` });
  });

  it('SDD-94 criterion 2: a connector of another contract: no platform, FUD1630', async () => {
    const root = project(true);
    writeFileSync(join(root, 'node_modules', '@fudic', 'cloudflare', 'index.mjs'), CONNECTOR.replace('  contract: 1,\n', ''));
    const found = await platformOf(root, deploy('cloudflare'));
    expect(found.platform).toBeNull();
    expect(found.diagnostics.map((d) => d.code)).toEqual(['FUD1630']);
  });

  it('deploy.<target> its schema refuses: FUD0725, and the platform all the same', async () => {
    const found = await platformOf(project(true), deploy('cloudflare', { limit: {} }));
    expect(found.platform).not.toBeNull();
    expect(found.diagnostics.map((d) => d.code)).toEqual(['FUD0725']);
    expect(found.diagnostics[0]!.message).toContain('deploy.cloudflare.limit');
  });
});

describe('registerAliases', () => {
  beforeEach(() => register.mockClear());

  it('teaches the loader each set once, as file URLs; an empty set, never', () => {
    const file = join(tmpdir(), 'stand-in-92.mjs');
    registerAliases({});
    expect(register).not.toHaveBeenCalled();
    registerAliases({ 'cloudflare:workers': file });
    registerAliases({ 'cloudflare:workers': file });
    expect(register).toHaveBeenCalledOnce();
    const [hooks, options] = register.mock.calls[0]! as [string, { data: Record<string, string> }];
    expect(options.data).toEqual({ 'cloudflare:workers': pathToFileURL(file).href });
    expect(hooks.startsWith('data:text/javascript,')).toBe(true);
    // Another set is taught on its own.
    registerAliases({ 'cloudflare:sockets': file });
    expect(register).toHaveBeenCalledTimes(2);
  });

  it('the hooks map a known specifier and pass the rest on', async () => {
    registerAliases({ 'x:92': join(tmpdir(), 'x92.mjs') });
    const hooks = decodeURIComponent((register.mock.calls.at(-1)![0] as string).slice('data:text/javascript,'.length));
    const mod = (await import(`data:text/javascript,${encodeURIComponent(hooks)}`)) as {
      initialize(data: Record<string, string>): Promise<void>;
      resolve(specifier: string, context: unknown, next: (s: string, c: unknown) => unknown): Promise<unknown>;
    };
    await mod.initialize({ 'x:92': 'file:///x92.mjs' });
    expect(await mod.resolve('x:92', {}, () => 'next')).toEqual({ url: 'file:///x92.mjs', shortCircuit: true });
    expect(await mod.resolve('other', {}, (s) => `next ${s}`)).toBe('next other');
  });
});
