/** SDD-92 criterion 35: `fudic_status` says where each app is deployed, its target and its group. */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Session } from '../src/session.js';
import { statusOf } from '../src/status.js';
import type { Checks } from '../src/checks.js';
import { fakeProject, tempDir } from './helpers.js';

/** Checks with nothing to say: what is asked here is the project block. */
const quiet = (folders: readonly string[]): Checks =>
  ({
    run: async () => ({ problems: [], project: [], inputs: [] }),
    repairs: async () => [],
    service: async () => ({ pieces: () => [], handlers: () => undefined, repairs: () => [] }),
    folders: async () => folders,
    fudic: async () => ({ cli: { nodeReadIo: () => ({}), workspaceRoot: () => null } }),
  }) as unknown as Checks;

function app(dir: string, config: Record<string, unknown> | string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'fudic.json'), typeof config === 'string' ? config : JSON.stringify({ kind: 'app', ...config }));
}

async function projectBlock(root: string, folders: readonly string[] = [root]): Promise<Record<string, unknown>> {
  const answer = await statusOf(fakeProject(root), quiet(folders), new Session());
  return answer.body['project'] as Record<string, unknown>;
}

describe('fudic_status: deploy (criterion 35)', () => {
  it('an app with deploy: its target and its group', async () => {
    const root = tempDir().root;
    app(root, { id: 'tienda', deploy: { target: 'cloudflare', group: 'shop' } });
    expect((await projectBlock(root))['deploy']).toEqual({ target: 'cloudflare', group: 'shop' });
  });

  it('without group, the id', async () => {
    const root = tempDir().root;
    app(root, { id: 'tienda', deploy: { target: 'static' } });
    expect((await projectBlock(root))['deploy']).toEqual({ target: 'static', group: 'tienda' });
  });

  it('without group and without id, the group is empty', async () => {
    const root = tempDir().root;
    app(root, { deploy: { target: 'cloudflare' } });
    expect((await projectBlock(root))['deploy']).toEqual({ target: 'cloudflare', group: '' });
  });

  it('without deploy, or one that is not read, or a file that does not parse: none', async () => {
    for (const config of [{ id: 'a' }, { id: 'a', deploy: { group: 'g' } }, '{ not json']) {
      const root = tempDir().root;
      app(root, config);
      expect(await projectBlock(root)).not.toHaveProperty('deploy');
    }
  });

  it('a workspace: each app with deploy, by its folder', async () => {
    const root = tempDir().root;
    writeFileSync(join(root, 'pnpm-workspace.yaml'), "packages: ['apps/*']\n");
    const tienda = join(root, 'apps', 'tienda');
    const admin = join(root, 'apps', 'admin');
    const local = join(root, 'apps', 'local');
    app(tienda, { id: 'tienda', deploy: { target: 'cloudflare', group: 'shop' } });
    app(admin, { id: 'admin', deploy: { target: 'cloudflare' } });
    app(local, { id: 'local' });
    const block = await projectBlock(root, [admin, local, tienda]);
    expect(block['kind']).toBe('workspace');
    expect(block['deploy']).toEqual([
      { project: 'apps/admin', target: 'cloudflare', group: 'admin' },
      { project: 'apps/tienda', target: 'cloudflare', group: 'shop' },
    ]);
  });

  it('a workspace with no app deployed says nothing of deploy', async () => {
    const root = tempDir().root;
    writeFileSync(join(root, 'pnpm-workspace.yaml'), "packages: ['apps/*']\n");
    const web = join(root, 'apps', 'web');
    app(web, { id: 'web' });
    expect(await projectBlock(root, [web])).not.toHaveProperty('deploy');
  });
});
