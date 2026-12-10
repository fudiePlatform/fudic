/**
 * Discovery (SDD-44 §3.3, §4.3, criterion 3).
 *
 * There is no workspace file listing the projects and there is not going to be one: every
 * assertion here goes through `fudic.json` on the disk, which is the whole rule.
 */

import { describe, expect, it } from 'vitest';
import { findProjects, targetProject, workspacePackages, workspaceRoot } from '../../src/workspace/discover.js';
import { resolveTarget } from '../../src/workspace/target.js';
import { MemoryFs } from '../helpers.js';

const ROOT = '/ws';

/** A `fudic.json`, written the way the generators write it. */
function config(fields: Readonly<Record<string, unknown>>): string {
  return JSON.stringify(fields);
}

/** A workspace with two apps and one library, which is the shape §4.1 describes. */
function workspace(): MemoryFs {
  return new MemoryFs(
    {
      'pnpm-workspace.yaml': "packages:\n  - 'apps/*'\n  - 'libs/*'\n",
      'package.json': '{"private":true}',
      'apps/tienda/fudic.json': config({ id: 'tienda', kind: 'app', prefix: 'sh' }),
      'apps/tienda/src/routes/index.fud': '<fud></fud>',
      'apps/admin/fudic.json': config({ id: 'admin', kind: 'app', prefix: 'ad' }),
      'libs/ui/fudic.json': config({ kind: 'lib', prefix: 'ui' }),
      'libs/ui/package.json': '{"name":"@ws/ui"}',
    },
    ROOT,
  );
}

describe('findProjects', () => {
  it('finds every directory that has a fudic.json, and nothing else', () => {
    const found = findProjects(ROOT, workspace());

    expect(found.map((project) => project.name)).toEqual(['admin', 'tienda', 'ui']);
  });

  it('reports the directory name, the absolute root and the parsed config', () => {
    const [admin] = findProjects(ROOT, workspace());

    expect(admin?.name).toBe('admin');
    expect(admin?.path.endsWith('/ws/apps/admin')).toBe(true);
    expect(admin?.config.id).toBe('admin');
    expect(admin?.config.prefix).toBe('ad');
  });

  it('does not count the workspace root: it carries no fudic.json (criterion 3)', () => {
    const fs = new MemoryFs(
      {
        'pnpm-workspace.yaml': "packages:\n  - 'apps/*'\n",
        'apps/tienda/fudic.json': config({ id: 'tienda', kind: 'app' }),
      },
      ROOT,
    );

    expect(findProjects(ROOT, fs).map((project) => project.name)).toEqual(['tienda']);
  });

  it('counts the root itself when it is the project: a standalone app is one too', () => {
    const fs = new MemoryFs({ 'fudic.json': config({ id: 'solo', kind: 'app' }) }, ROOT);

    expect(findProjects(ROOT, fs).map((project) => project.name)).toEqual(['ws']);
  });

  it('excludes a project whose fudic.json does not read, and sweeps on', () => {
    const fs = workspace();
    fs.write(`${ROOT}/apps/admin/fudic.json`, '{ not json');

    expect(findProjects(ROOT, fs).map((project) => project.name)).toEqual(['tienda', 'ui']);
  });

  it('never descends into node_modules or dist', () => {
    const fs = workspace();
    fs.write(`${ROOT}/node_modules/@ws/ui/fudic.json`, config({ kind: 'lib' }));
    fs.write(`${ROOT}/apps/tienda/dist/fudic.json`, config({ id: 'ghost', kind: 'app' }));

    expect(findProjects(ROOT, fs).map((project) => project.name)).toEqual(['admin', 'tienda', 'ui']);
  });

  it('is empty where there is no fudic project at all', () => {
    expect(findProjects(ROOT, new MemoryFs({ 'README.md': '#' }, ROOT))).toEqual([]);
  });
});

/** A repo like this one: the website and an example both have a `ui`, and fixtures are not packages. */
function repo(yaml = "packages:\n  # the website\n  - 'web/apps/*'\n  - \"web/libs/*\"\n\n  - examples/*  # runnable\nallowBuilds:\n  x: false\n"): MemoryFs {
  return new MemoryFs(
    {
      'pnpm-workspace.yaml': yaml,
      'web/apps/site/fudic.json': config({ id: 'site', kind: 'app' }),
      'web/libs/ui/fudic.json': config({ kind: 'lib', prefix: 'ui' }),
      'examples/ui/fudic.json': config({ kind: 'lib', prefix: 'ex' }),
      'examples/shop/fudic.json': config({ id: 'shop', kind: 'app' }),
      'packages/diagnostics/fixtures/FUD0744/fudic.json': config({ id: 'fixes', kind: 'app' }),
    },
    ROOT,
  );
}

describe('the packages of pnpm-workspace.yaml (CLI-5)', () => {
  it('reads them from a block, quoted or not, past comments and blank lines', () => {
    expect(workspacePackages(ROOT, repo())).toEqual(['web/apps/*', 'web/libs/*', 'examples/*']);
  });

  it('reads them from a flow list, and none from an empty one', () => {
    expect(workspacePackages(ROOT, repo("packages: ['apps/*', libs/*]\n"))).toEqual(['apps/*', 'libs/*']);
    expect(workspacePackages(ROOT, repo('packages: []\n'))).toEqual([]);
  });

  it('is null with no file, or a file of settings only', () => {
    expect(workspacePackages(ROOT, new MemoryFs({}, ROOT))).toBeNull();
    expect(workspacePackages(ROOT, repo('overrides:\n  vitest: 4.1.9\n'))).toBeNull();
  });

  it('counts only the folders it lists: a fixture with a fudic.json is not a project', () => {
    expect(findProjects(ROOT, repo()).map((project) => project.name)).toEqual(['shop', 'ui', 'site', 'ui']);
  });

  it('takes ** as any depth, ./ and a trailing / as nothing, and leaves out the ! ones', () => {
    const fs = repo("packages:\n  - '**'\n  - './web/'\n  - '!examples/*'\n  - '!**/fixtures/**'\n");
    expect(findProjects(ROOT, fs).map((project) => project.name)).toEqual(['site', 'ui']);
  });

  it('with no packages listed, counts every folder with a fudic.json', () => {
    expect(findProjects(ROOT, repo('overrides: {}\n'))).toHaveLength(5);
  });
});

describe('--project when two projects share the name (CLI-5)', () => {
  it('takes the nearer one: from the website, its own ui', () => {
    const fs = repo();
    // Compared as real paths: the drive letter keeps the case the tests were started from.
    expect(fs.realPath(targetProject(`${ROOT}/web/apps/site`, 'ui', fs)!.path)).toBe(`${fs.realPath(ROOT)}/web/libs/ui`);
    expect(resolveTarget({ cwd: `${ROOT}/examples/shop`, force: false, project: 'ui' }, fs).target?.dir).toBe('../ui');
  });

  it('names them all and picks none when neither is nearer: FUD0786', () => {
    const fs = repo();
    expect(targetProject(ROOT, 'ui', fs)).toBeNull();
    const { target, errors } = resolveTarget({ cwd: ROOT, force: false, project: 'ui' }, fs);
    expect(target).toBeUndefined();
    expect(errors.map((error) => [error.code, error.message])).toEqual([
      ['FUD0786', '--project ui: more than one project has that name (examples/ui, web/libs/ui); run the command inside the one you mean'],
    ]);
  });

  it('lists each name once when it names none: FUD0782', () => {
    const { errors } = resolveTarget({ cwd: ROOT, force: false, project: 'nope' }, repo());
    expect(errors[0]?.message).toBe('--project nope: no such project; there is: shop, ui, site');
  });
});

describe('targetProject', () => {
  it('resolves --project against the directory name', () => {
    const target = targetProject(ROOT, 'ui', workspace());

    expect(target?.name).toBe('ui');
    expect(target?.config.kind).toBe('lib');
  });

  it('resolves --project from inside another project: the sweep starts at the workspace root', () => {
    const target = targetProject(`${ROOT}/apps/tienda`, 'ui', workspace());

    expect(target?.name).toBe('ui');
  });

  it('is null when --project names nothing — the caller turns that into FUD0782', () => {
    expect(targetProject(ROOT, 'noexiste', workspace())).toBeNull();
  });

  it('resolves --project outside a workspace by sweeping from cwd', () => {
    const fs = new MemoryFs({ 'libs/ui/fudic.json': config({ kind: 'lib' }) }, ROOT);

    expect(targetProject(ROOT, 'ui', fs)?.name).toBe('ui');
  });

  it('without --project, takes the nearest fudic.json going up from cwd', () => {
    const target = targetProject(`${ROOT}/apps/tienda/src/routes`, undefined, workspace());

    expect(target?.name).toBe('tienda');
    expect(target?.config.prefix).toBe('sh');
  });

  it('takes the project at cwd when cwd is the project', () => {
    expect(targetProject(`${ROOT}/libs/ui`, undefined, workspace())?.name).toBe('ui');
  });

  it('is null from the workspace root: there is no default project (§4.3)', () => {
    expect(targetProject(ROOT, undefined, workspace())).toBeNull();
  });

  it('is null when the nearest fudic.json does not read', () => {
    const fs = workspace();
    fs.write(`${ROOT}/apps/admin/fudic.json`, '{ not json');

    expect(targetProject(`${ROOT}/apps/admin`, undefined, fs)).toBeNull();
  });
});

describe('workspaceRoot', () => {
  it('is the nearest directory at or above cwd with a pnpm-workspace.yaml', () => {
    const root = workspaceRoot(`${ROOT}/apps/tienda/src`, workspace());

    expect(root?.endsWith('/ws')).toBe(true);
  });

  it('is cwd itself when cwd is the workspace root', () => {
    expect(workspaceRoot(ROOT, workspace())?.endsWith('/ws')).toBe(true);
  });

  it('is null where there is no workspace — that is what FUD0780 reports', () => {
    const fs = new MemoryFs({ 'fudic.json': config({ id: 'solo', kind: 'app' }) }, ROOT);

    expect(workspaceRoot(ROOT, fs)).toBeNull();
  });
});
