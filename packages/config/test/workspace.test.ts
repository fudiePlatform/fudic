import { describe, expect, it } from 'vitest';
import {
  appBase,
  findProjects,
  groupBases,
  nearestWith,
  normalizeBase,
  parentDir,
  workspaceOf,
  workspacePackages,
  type WorkspaceIo,
} from '../src/index.js';

/** A disk in memory: every file by its absolute path; directories are what files live under. */
function disk(files: Readonly<Record<string, string>>): WorkspaceIo {
  const paths = Object.keys(files);
  const isDirectory = (path: string): boolean => paths.some((p) => p.startsWith(`${path}/`));
  return {
    exists: (path) => path in files || isDirectory(path),
    read: (path) => files[path]!,
    isDirectory,
    list: (dir) => [...new Set(paths.filter((p) => p.startsWith(`${dir}/`)).map((p) => p.slice(dir.length + 1).split('/')[0]!))],
  };
}

const app = (extra = ''): string => `{"kind":"app"${extra}}`;
const group = (name: string): string => `,"deploy":{"target":"cloudflare","group":"${name}"}`;

describe('parentDir', () => {
  it.each([
    ['/repo/apps/site', '/repo/apps'],
    ['/repo', '/'],
    ['C:/repo', 'C:/'],
    ['C:/repo/apps/', 'C:/repo'],
  ])('%s → %s', (dir, parent) => {
    expect(parentDir(dir)).toBe(parent);
  });

  it.each(['/', 'C:/', 'repo'])('%s has none', (dir) => {
    expect(parentDir(dir)).toBeNull();
  });
});

describe('nearestWith', () => {
  const io = disk({ '/repo/pnpm-workspace.yaml': '', '/repo/apps/site/fudic.json': app() });

  it('finds the file at or above the folder', () => {
    expect(nearestWith('/repo/apps/site', 'fudic.json', io)).toBe('/repo/apps/site');
    expect(nearestWith('/repo/apps/site', 'pnpm-workspace.yaml', io)).toBe('/repo');
  });

  it('is null when no folder up to the top has it', () => {
    expect(nearestWith('/repo/apps/site', 'nothing.txt', io)).toBeNull();
  });

  it('joins on a folder that ends in a slash', () => {
    expect(nearestWith('/', 'top.txt', disk({ '/top.txt': '' }))).toBe('/');
  });
});

describe('workspacePackages', () => {
  it('is null with no file, or a file without packages', () => {
    expect(workspacePackages('/r', disk({}))).toBeNull();
    expect(workspacePackages('/r', disk({ '/r/pnpm-workspace.yaml': 'overrides: {}\n' }))).toBeNull();
  });

  it('reads a flow list', () => {
    expect(workspacePackages('/r', disk({ '/r/pnpm-workspace.yaml': "packages: ['apps/*', \"libs/*\", ]\n" }))).toEqual(['apps/*', 'libs/*']);
  });

  it('reads a block list, past blank lines and comments, up to the next key', () => {
    const yaml = "packages:\n  - 'apps/*'\n\n  # the libraries\n  - libs/* # all\nonlyBuiltDependencies:\n  - x\n";
    expect(workspacePackages('/r', disk({ '/r/pnpm-workspace.yaml': yaml }))).toEqual(['apps/*', 'libs/*']);
  });
});

describe('workspaceOf', () => {
  it('is the root that declares packages', () => {
    const io = disk({ '/r/pnpm-workspace.yaml': 'packages: [apps/*]\n', '/r/apps/a/fudic.json': app() });
    expect(workspaceOf('/r/apps/a', io)).toBe('/r');
  });

  it('is null outside one, or in an app whose file keeps only settings', () => {
    expect(workspaceOf('/r/apps/a', disk({ '/r/apps/a/fudic.json': app() }))).toBeNull();
    expect(workspaceOf('/r/a', disk({ '/r/a/pnpm-workspace.yaml': 'overrides: {}\n' }))).toBeNull();
  });
});

describe('findProjects', () => {
  it('takes the folders pnpm takes, with negations, and prunes what is never source', () => {
    const io = disk({
      '/r/pnpm-workspace.yaml': "packages:\n  - './apps/*/'\n  - 'libs/**'\n  - '!libs/old'\n",
      '/r/apps/site/fudic.json': app(),
      '/r/apps/site/node_modules/x/fudic.json': app(),
      '/r/apps/site/dist/fudic.json': app(),
      '/r/libs/ui/fudic.json': '{"kind":"lib"}',
      '/r/libs/old/fudic.json': '{"kind":"lib"}',
      '/r/tutorials/one/fudic.json': app(),
      '/r/apps/broken/fudic.json': '{',
    });
    expect(findProjects('/r/', io).map((p) => [p.name, p.path])).toEqual([
      ['site', '/r/apps/site'],
      ['ui', '/r/libs/ui'],
    ]);
  });

  it('walks only the folders a glob can lead to (finding 172)', () => {
    const io = disk({
      '/r/pnpm-workspace.yaml': "packages:\n  - 'web'\n  - 'web/apps/*'\n  - 'tools/**'\n",
      '/r/web/fudic.json': '{"kind":"lib"}',
      '/r/web/apps/site/fudic.json': app(),
      '/r/web/apps/site/src/deep/fudic.json': app(),
      '/r/web/docs/fudic.json': app(),
      '/r/tools/a/b/fudic.json': '{"kind":"lib"}',
      '/r/.claude/worktrees/w/web/apps/site/fudic.json': app(),
    });
    const listed: string[] = [];
    const watching: WorkspaceIo = { ...io, list: (dir) => (listed.push(dir), io.list(dir)) };
    expect(findProjects('/r', watching).map((p) => p.path)).toEqual(['/r/tools/a/b', '/r/web', '/r/web/apps/site']);
    // Never inside a folder no glob names, nor below a package no glob goes past.
    expect(listed.filter((dir) => dir.includes('.claude') || dir.includes('/docs') || dir.includes('/src'))).toEqual([]);
  });

  it('takes every folder when the root declares no packages', () => {
    const io = disk({ '/r/fudic.json': app(), '/r/x/fudic.json': app() });
    expect(findProjects('/r', io).map((p) => p.path)).toEqual(['/r', '/r/x']);
  });
});

describe('normalizeBase and appBase', () => {
  it.each([
    ['', '/'],
    ['/', '/'],
    ['admin', '/admin/'],
    ['/admin', '/admin/'],
    ['admin/', '/admin/'],
  ])('%j → %s', (raw, base) => {
    expect(normalizeBase(raw)).toBe(base);
  });

  it("reads the base of an app's vite.config.ts, and / without one or without the file", () => {
    const io = disk({
      '/r/mcp/vite.config.ts': "export default defineConfig({ base: '/mcp', plugins: [] });",
      '/r/site/vite.config.ts': 'export default defineConfig({ plugins: [] });',
    });
    expect(appBase('/r/mcp', io)).toBe('/mcp/');
    expect(appBase('/r/site', io)).toBe('/');
    expect(appBase('/r/none', io)).toBe('/');
  });
});

describe('groupBases (finding 157)', () => {
  const io = disk({
    '/r/pnpm-workspace.yaml': 'packages: [apps/*, libs/*]\n',
    '/r/apps/site/fudic.json': app(group('web')),
    '/r/apps/mcp/fudic.json': app(group('web')),
    '/r/apps/mcp/vite.config.ts': "defineConfig({ base: '/mcp/' })",
    '/r/apps/tutorials/fudic.json': app(group('web')),
    '/r/apps/tutorials/vite.config.ts': "defineConfig({ base: '/tutorials/' })",
    '/r/apps/shop/fudic.json': app(group('shop')),
    '/r/apps/shop/vite.config.ts': "defineConfig({ base: '/shop/' })",
    '/r/apps/alone/fudic.json': app(),
    '/r/libs/ui/fudic.json': `{"kind":"lib"${group('web')}}`,
  });

  it('are the bases of the apps of its group, its own included, longest first', () => {
    expect(groupBases('/r/apps/site', io)).toEqual(['/tutorials/', '/mcp/', '/']);
    expect(groupBases('/r/apps/mcp', io)).toEqual(['/tutorials/', '/mcp/', '/']);
  });

  it('of one length, in alphabetical order', () => {
    const pair = disk({
      '/p/pnpm-workspace.yaml': 'packages: [a, b]\n',
      '/p/a/fudic.json': app(group('pair')),
      '/p/a/vite.config.ts': "defineConfig({ base: '/ba/' })",
      '/p/b/fudic.json': app(group('pair')),
      '/p/b/vite.config.ts': "defineConfig({ base: '/ab/' })",
    });
    expect(groupBases('/p/a', pair)).toEqual(['/ab/', '/ba/']);
  });

  it('take its own base as the caller knows it', () => {
    expect(groupBases('/r/apps/site', io, '/docs/')).toEqual(['/tutorials/', '/docs/', '/mcp/']);
  });

  it('are its own alone without a group, or outside a workspace', () => {
    expect(groupBases('/r/apps/alone', io)).toEqual(['/']);
    expect(groupBases('/x/site', disk({ '/x/site/fudic.json': app(group('web')) }))).toEqual(['/']);
  });
});
