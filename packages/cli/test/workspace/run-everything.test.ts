/**
 * BUG-50 §4.5, §4.6, §6.2–§6.4 — a workspace that runs everything from its root, and commands
 * that say what they made and what to run next. Read from what the binary prints and writes.
 */

import { describe, expect, it } from 'vitest';
import { parseArgs } from '../../src/args.js';
import { commandHelp } from '../../src/help/commands.js';
import { planCheck } from '../../src/plans/check.js';
import { setupReport } from '../../src/plans/new.js';
import { withPackages } from '../../src/plans/workspace.js';
import { FUDIC_VERSION, TYPESCRIPT_VERSION } from '../../src/project.js';
import { run } from '../../src/run.js';
import { viteSettings } from '../../src/templates.js';
import { captureStreams, MemoryFs, RecordingRunner } from '../helpers.js';
import type { NewOptions } from '../../src/types.js';

const ROOT = '/w';
const SHOP = `${ROOT}/shop`;

interface Ran {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  readonly commands: readonly string[];
}

async function cli(fs: MemoryFs, ...argv: string[]): Promise<Ran> {
  const capture = captureStreams();
  const runner = new RecordingRunner();
  // No vitest to share: the lookup of the machine finds the workspace's own through NODE_PATH,
  // and these paths are a memory's. The tests of sharing one give theirs.
  const code = await run(argv, { readIo: fs, writeIo: fs, runner, streams: capture.streams, vitestOf: () => undefined });
  // The drive letter of Windows, out: the same line on every platform.
  return { code, out: capture.stdout(), err: capture.stderr(), commands: runner.commands.map((line) => line.replace(/ @ [A-Za-z]:/u, ' @ ')) };
}

async function shop(): Promise<MemoryFs> {
  const fs = new MemoryFs({}, ROOT);
  expect((await cli(fs, 'new', 'shop', '--workspace', '--app', 'web', '--cwd', ROOT)).code).toBe(0);
  return fs;
}

describe('fudic new shop --workspace --app web (§6.2)', () => {
  it('says what it created, what it ran and what is next — exactly', async () => {
    const fs = new MemoryFs({}, ROOT);
    const { code, out, commands } = await cli(fs, 'new', 'shop', '--workspace', '--app', 'web', '--cwd', ROOT);
    expect(code).toBe(0);
    expect(out).toBe(`
Created workspace shop

  shop/
    README.md          what apps/ and libs/ are, and the commands below
    apps/web/          app web, served at /
    libs/brand/        the brand: favicon, font, and the pieces of the guide you extract

  style guide: @fudic/guide, the one fudic.dev uses — fudic guide list shows its pieces, fudic guide eject <piece> makes one yours

  Installed dependencies (pnpm)
  Committed: "chore: create workspace shop"

Next
  cd shop
  fudic dev          http://localhost:5173/
  fudic test         unit tests of every project
  fudic spec         .fudspec criteria of every project
`);
    expect(commands).toEqual([
      'pnpm install @ /w/shop',
      'git init -b main @ /w/shop',
      'git add -A @ /w/shop',
      'git commit -m chore: create workspace shop @ /w/shop',
    ]);
  });

  it('gives the root the scripts that run every app and every project', async () => {
    const fs = await shop();
    const pkg = JSON.parse(fs.at('shop/package.json')) as Record<string, Record<string, string>>;
    expect(pkg['scripts']).toEqual({
      dev: 'fudic dev',
      preview: 'fudic preview',
      build: 'fudic build',
      test: 'fudic test',
      spec: 'fudic spec',
    });
    expect(pkg['devDependencies']).toEqual({ '@fudic/cli': FUDIC_VERSION, '@fudic/mcp': FUDIC_VERSION, typescript: TYPESCRIPT_VERSION });
  });

  it('writes a README of apps/, libs/ and those commands; libs/ starts with the brand', async () => {
    const fs = await shop();
    const readme = fs.at('shop/README.md');
    expect(readme).toContain('- `apps/`: what you serve.');
    expect(readme).toContain('- `libs/`: components your apps use.');
    for (const script of ['dev', 'preview', 'build', 'test', 'spec']) expect(readme).toContain(`fudic ${script} `);
    expect(readme).toContain('fudic add ui --project <app>');
    expect(readme).toContain('The style guide is `@fudic/guide`');
    // The brand is a library (SDD-89 §3.2): no placeholder is needed to keep libs/ in git.
    expect(fs.paths().filter((path) => path.startsWith('shop/libs/'))).toEqual([
      'shop/libs/brand/README.md',
      'shop/libs/brand/fudic.json',
      'shop/libs/brand/package.json',
      'shop/libs/brand/src/favicon.svg',
      'shop/libs/brand/src/fonts.css',
      'shop/libs/brand/src/fonts/OFL-InterTight.txt',
      'shop/libs/brand/src/fonts/inter-tight-wght-400-600.woff2',
      'shop/libs/brand/src/guide/.gitkeep',
      'shop/libs/brand/src/tokens.css',
    ]);
  });

  it('serves its first app at / on Vite\'s port: its vite.config.ts says nothing of either', async () => {
    const fs = await shop();
    const config = fs.at('shop/apps/web/vite.config.ts');
    expect(config).not.toContain('base:');
    expect(config).not.toContain('server:');
  });

  it('says only what ran: --no-install and --no-git leave their lines out', async () => {
    const fs = new MemoryFs({}, ROOT);
    const { out, commands } = await cli(fs, 'new', 'shop', '--workspace', '--no-install', '--no-git', '--cwd', ROOT);
    expect(out).not.toContain('Installed');
    expect(out).not.toContain('Committed');
    expect(out).toContain('    apps/              empty — fudic g app <name>\n');
    expect(commands).toEqual([]);
  });
});

describe('fudic new <app>: the standalone report', () => {
  it('says what it created and what is next, with its package manager — exactly', async () => {
    const fs = new MemoryFs({}, ROOT);
    const { out, commands } = await cli(fs, 'new', 'solo', '--cwd', ROOT);
    expect(out).toBe(`
Created app solo

  Installed dependencies (pnpm)
  Committed: "chore: create app solo"

Next
  cd solo
  fudic dev          http://localhost:5173/
  fudic test         unit tests
  fudic spec         .fudspec criteria, in a browser
`);
    expect(commands.at(-1)).toBe('git commit -m chore: create app solo @ /w/solo');
  });

  it("says the CLI's commands with any package manager, and leaves out what did not run (CLI-4)", async () => {
    const fs = new MemoryFs({}, ROOT);
    const { out } = await cli(fs, 'new', 'solo', '--pm', 'yarn', '--no-git', '--cwd', ROOT);
    expect(out).toContain('  Installed dependencies (yarn)\n');
    expect(out).not.toContain('Committed');
    expect(out).toContain('  fudic dev          http://localhost:5173/\n');
    expect(out).not.toContain('yarn dev');
  });

  it('has nothing to say of the setup when nothing ran', () => {
    const opts = { install: false, git: false, pm: 'pnpm', target: 'static' } as NewOptions;
    expect(setupReport(opts, 'x', { repo: null, workspace: null })).toEqual([]);
  });

  it('runs the install and the commit quietly', async () => {
    const fs = new MemoryFs({}, ROOT);
    const parsed = parseArgs(['new', 'solo', '--cwd', ROOT]);
    if (parsed.kind !== 'new') throw new Error(parsed.kind);
    const { planNew } = await import('../../src/plans/new.js');
    const plan = await planNew('solo', parsed.opts, fs);
    expect(plan.commands.every((command) => command.quiet === true)).toBe(true);
  });
});

describe('fudic new inside a repository and inside a workspace (CLI-1, CLI-2)', () => {
  const OUTER = {
    '.git/HEAD': 'ref: refs/heads/main\n',
    'package.json': '{"name":"outer","private":true}',
    'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n\n# kept\nallowBuilds:\n  esbuild: true\n",
  };

  it('inside a git repository: no git init and no commit, and it says so', async () => {
    const fs = new MemoryFs({ '.git/HEAD': 'ref: refs/heads/main\n' }, ROOT);
    const { out, commands } = await cli(fs, 'new', 'solo', '--cwd', `${ROOT}/sub`);
    expect(commands).toEqual(['pnpm install @ /w/sub/solo']);
    expect(out).toContain('  Inside the git repository at ..: no git init, nothing committed\n');
    expect(out).not.toContain('Committed');
  });

  it('--workspace inside a pnpm workspace joins it: its folders in that list, no list of its own', async () => {
    const fs = new MemoryFs(OUTER, ROOT);
    const { code, out, commands } = await cli(fs, 'new', 'shop', '--workspace', '--app', 'web', '--cwd', `${ROOT}/sub`);
    expect(code).toBe(0);
    expect(fs.paths()).not.toContain('sub/shop/pnpm-workspace.yaml');
    expect(fs.at('pnpm-workspace.yaml')).toBe(
      "packages:\n  - 'packages/*'\n  - 'sub/shop'\n  - 'sub/shop/apps/*'\n  - 'sub/shop/libs/*'\n\n# kept\nallowBuilds:\n  esbuild: true\n",
    );
    // One install, the outer workspace's; no repository of its own.
    expect(commands).toEqual(['pnpm install @ /w']);
    expect(out).toContain('  Joined the workspace at ..: sub/shop, sub/shop/apps/* and sub/shop/libs/* are in its pnpm-workspace.yaml\n');
  });

  it('from the root of the joined workspace, fudic test runs its own projects only', async () => {
    const fs = new MemoryFs(OUTER, ROOT);
    await cli(fs, 'new', 'shop', '--workspace', '--app', 'web', '--cwd', ROOT);
    fs.write(`${ROOT}/packages/other/fudic.json`, '{"id":"other"}');
    fs.write(`${ROOT}/packages/other/package.json`, '{"name":"other","scripts":{"test":"vitest run"}}');
    const plan = await planCheck('test', { cwd: SHOP, force: false }, fs);
    expect(plan.commands.map((command) => command.label)).toEqual(['web']);
  });

  it('adds to a list in any of its forms, and leaves the rest as it was', () => {
    expect(withPackages("packages: ['a/*']\n", ['b'])).toBe("packages: ['a/*', 'b']\n");
    expect(withPackages('packages: []\n', ['b'])).toBe("packages: ['b']\n");
    expect(withPackages('allowBuilds:\n  x: true\n', ['b'])).toBe("packages:\n  - 'b'\n\nallowBuilds:\n  x: true\n");
    expect(withPackages("packages:\r\n    - 'a/*'\r\n", ['b'])).toBe("packages:\r\n    - 'a/*'\r\n    - 'b'\r\n");
    expect(withPackages("packages:\n", ['b'])).toBe("packages:\n  - 'b'\n");
    expect(withPackages('x', [])).toBe('x');
  });

  it('from inside a node_modules it joins nothing: pnpm takes no package from there', async () => {
    const fs = new MemoryFs(OUTER, ROOT);
    await cli(fs, 'new', 'shop', '--workspace', '--no-install', '--cwd', `${ROOT}/node_modules/.tmp`);
    expect(fs.at('pnpm-workspace.yaml')).toBe(OUTER['pnpm-workspace.yaml']);
    expect(fs.paths()).toContain('node_modules/.tmp/shop/pnpm-workspace.yaml');
  });

  it('does not list a folder twice', async () => {
    const fs = new MemoryFs({ ...OUTER, 'pnpm-workspace.yaml': "packages:\n  - 'shop'\n" }, ROOT);
    await cli(fs, 'new', 'shop', '--workspace', '--no-install', '--cwd', ROOT);
    expect(fs.at('pnpm-workspace.yaml')).toBe("packages:\n  - 'shop'\n  - 'shop/apps/*'\n  - 'shop/libs/*'\n");
  });
});

describe('fudic g lib ui (§6.3)', () => {
  it('says its prefix, its commands, that it installed, and how an app uses it — exactly', async () => {
    const fs = await shop();
    const { code, out, commands } = await cli(fs, 'g', 'lib', 'ui', '--cwd', SHOP);
    expect(code).toBe(0);
    expect(out).toBe(`
Created library ui in libs/ui

  tag prefix   ui-      fudic g component button --project ui  →  <ui-button>
  test         fudic test --project ui
  spec         fudic spec --project ui

  Installed dependencies (pnpm)

Use it from an app
  fudic add ui --project web          an app you already have
  fudic g app admin --uses ui         a new app
`);
    // The install is the workspace's: from its root, whichever folder the command runs in.
    expect(commands).toEqual(['pnpm install @ /w/shop']);
  });

  it('installs from the root when run inside a project, and names "web" when there is no app', async () => {
    const fs = new MemoryFs(
      { 'shop/pnpm-workspace.yaml': "packages:\n  - 'apps/*'\n  - 'libs/*'\n", 'shop/package.json': '{"name":"shop","private":true}' },
      ROOT,
    );
    const { out, commands } = await cli(fs, 'g', 'lib', 'kit', '--cwd', SHOP);
    expect(out).toContain('  fudic add kit --project web          an app you already have\n');
    expect(commands).toEqual(['pnpm install @ /w/shop']);
  });
});

describe('fudic g app admin --uses ui (§6.4)', () => {
  async function withLib(): Promise<MemoryFs> {
    const fs = await shop();
    expect((await cli(fs, 'g', 'lib', 'ui', '--cwd', SHOP)).code).toBe(0);
    return fs;
  }

  it('says its base, what it uses, that it installed, and how to run it — exactly', async () => {
    const fs = await withLib();
    const { code, out, commands } = await cli(fs, 'g', 'app', 'admin', '--uses', 'ui', '--cwd', SHOP);
    expect(code).toBe(0);
    expect(out).toBe(`
Created app admin in apps/admin

  base URL   /admin/     web is at /. Change it with --base
  uses       ui, brand

  Installed dependencies (pnpm)

Next
  fudic dev                   every app:  http://localhost:5173/  ·  /admin/
  fudic dev --project admin   only admin: http://localhost:5174/admin/
`);
    expect(commands).toEqual(['pnpm install @ /w/shop']);
  });

  it('writes its base and its own port into its vite.config.ts', async () => {
    const fs = await withLib();
    await cli(fs, 'g', 'app', 'admin', '--uses', 'ui', '--cwd', SHOP);
    expect(fs.at('shop/apps/admin/vite.config.ts')).toContain(`export default defineConfig({
  base: '/admin/',
  server: { port: 5174 },
  plugins: [fudic()],
});`);
  });

  it('takes the next port after every app, and --base as the user writes it', async () => {
    const fs = await withLib();
    await cli(fs, 'g', 'app', 'admin', '--cwd', SHOP);
    const { out } = await cli(fs, 'g', 'app', 'shopfront', '--base', 'store', '--cwd', SHOP);
    expect(out).toContain('  base URL   /store/     web is at /, admin is at /admin/. Change it with --base\n');
    expect(out).toContain('every app:  http://localhost:5173/  ·  /admin/  ·  /store/\n');
    expect(out).toContain('only shopfront: http://localhost:5175/store/\n');
    // Nothing named with --uses: the brand alone, which every app of the workspace uses.
    expect(out).toContain('  uses       brand\n');
  });

  it('puts the first app of a workspace that has none at /', async () => {
    const fs = new MemoryFs(
      { 'shop/pnpm-workspace.yaml': "packages:\n  - 'apps/*'\n  - 'libs/*'\n", 'shop/package.json': '{"name":"shop","private":true}' },
      ROOT,
    );
    const { out } = await cli(fs, 'g', 'app', 'web', '--cwd', SHOP);
    expect(out).toContain('  base URL   /           Change it with --base\n');
    expect(out).toContain('every app:  http://localhost:5173/\n');
    expect(out).toContain('only web: http://localhost:5173/\n');
    expect(fs.at('shop/apps/web/vite.config.ts')).toContain('  server: { port: 5173 },\n');
    expect(fs.at('shop/apps/web/vite.config.ts')).not.toContain('base:');
  });

  it('refuses a base another app has: FUD0452, writing nothing and installing nothing', async () => {
    const fs = await withLib();
    const before = fs.paths();
    const { code, out, commands } = await cli(fs, 'g', 'app', 'admin', '--base', '/', '--cwd', SHOP);
    expect(code).toBe(1);
    expect(out).toContain('FUD0452');
    expect(fs.paths()).toEqual(before);
    expect(commands).toEqual([]);
  });

  it('writes the settings Vite needs, base only when it is not /', () => {
    expect(viteSettings('/', 5173)).toBe('  server: { port: 5173 },\n');
    expect(viteSettings('/admin/', 5174)).toBe("  base: '/admin/',\n  server: { port: 5174 },\n");
  });
});

describe('fudic test · fudic spec', () => {
  /** A shop with a second app and a library that has unit tests and no specs. */
  async function bigShop(): Promise<MemoryFs> {
    const fs = await shop();
    expect((await cli(fs, 'g', 'app', 'admin', '--cwd', SHOP)).code).toBe(0);
    fs.write(`${SHOP}/libs/ui/fudic.json`, '{"kind":"lib","prefix":"ui"}');
    fs.write(`${SHOP}/libs/ui/package.json`, '{"name":"@shop/ui","scripts":{"test":"vitest run"}}');
    return fs;
  }

  /** A clock that moves `steps` ms at every reading. */
  const ticking = (...steps: number[]): (() => number) => {
    let now = 0;
    let at = 0;
    return () => {
      now += steps[at++ % steps.length]!;
      return now;
    };
  };

  /** A runner whose run in a dir ending with one of `failing` exits with that project's status. */
  class FailingIn extends RecordingRunner {
    constructor(private readonly failing: Readonly<Record<string, number | null>>) {
      super();
    }
    override run(command: string, args: readonly string[], dir: string): number | null {
      super.run(command, args, dir);
      const name = Object.keys(this.failing).find((one) => dir.replace(/\\/gu, '/').endsWith(`/${one}`));
      return name === undefined ? 0 : this.failing[name]!;
    }
  }

  async function checks(fs: MemoryFs, runner: RecordingRunner, ...argv: string[]): Promise<Ran> {
    const capture = captureStreams();
    const code = await run(argv, {
      readIo: fs,
      writeIo: fs,
      runner,
      streams: capture.streams,
      clock: ticking(0, 850, 1200),
      vitestOf: () => undefined,
    });
    return { code, out: capture.stdout(), err: capture.stderr(), commands: runner.commands.map((line) => line.replace(/ @ [A-Za-z]:/u, ' @ ')) };
  }

  it('at the workspace root, runs each project that has the script, one after another, under a heading of its own', async () => {
    const fs = await bigShop();
    const { code, out, commands } = await checks(fs, new RecordingRunner(), 'test', '--cwd', SHOP);
    expect(code).toBe(0);
    // `--silent`: pnpm's own lines say nothing the heading does not say better.
    // And no install before the script, which `--silent` would hide (CLI-47).
    expect(commands).toEqual([
      'pnpm --silent --config.verify-deps-before-run=false run test @ /w/shop/apps/admin',
      'pnpm --silent --config.verify-deps-before-run=false run test @ /w/shop/apps/web',
      'pnpm --silent --config.verify-deps-before-run=false run test @ /w/shop/libs/ui',
    ].sort());
    expect(out).toContain('\n▸ web  unit tests · apps/web\n');
    expect(out).toContain('  web  passed in ');
    expect(out).toMatch(/\nfudic test · 3 projects · 3 passed · \d+(\.\d)? (ms|s)\n$/u);
  });

  it('a project without the script is left out: the library has no specs', async () => {
    const fs = await bigShop();
    const { commands, out } = await checks(fs, new RecordingRunner(), 'spec', '--cwd', SHOP);
    expect(commands.some((line) => line.includes('libs/ui'))).toBe(false);
    expect(out).toContain('▸ admin  specs · apps/admin\n');
    expect(out).toContain('fudic spec · 2 projects · 2 passed · ');
  });

  it('the root is never one of them, though its own script is this command', async () => {
    const fs = await bigShop();
    const { commands } = await checks(fs, new RecordingRunner(), 'test', '--cwd', SHOP);
    expect(commands.some((line) => line.endsWith('@ /w/shop'))).toBe(false);
  });

  it('not even a root that is a project of its own, with the script', async () => {
    const fs = await bigShop();
    fs.write(`${SHOP}/fudic.json`, '{"kind":"app","prefix":"shop"}');
    fs.write(`${SHOP}/package.json`, '{"name":"shop","private":true,"scripts":{"test":"fudic test"}}');
    const { commands } = await checks(fs, new RecordingRunner(), 'test', '--cwd', SHOP);
    expect(commands).toHaveLength(3);
    expect(commands.some((line) => line.endsWith('@ /w/shop'))).toBe(false);
  });

  it('the one --project names, without the script: nothing to run', async () => {
    const fs = await bigShop();
    const { code, err, commands } = await checks(fs, new RecordingRunner(), 'spec', '--project', 'ui', '--cwd', SHOP);
    expect(code).toBe(1);
    expect(err).toBe('fudic spec: no project here has a "spec" script — nothing to run\n');
    expect(commands).toEqual([]);
  });

  it('a package.json that is not JSON, or none at all, has no script', async () => {
    const fs = await bigShop();
    fs.write(`${SHOP}/libs/ui/package.json`, '{ not json');
    fs.write(`${SHOP}/libs/kit/fudic.json`, '{"kind":"lib","prefix":"kit"}');
    const { commands } = await checks(fs, new RecordingRunner(), 'test', '--cwd', SHOP);
    expect(commands.some((line) => line.includes('libs/'))).toBe(false);
  });

  it('does not stop at the first that fails, says which failed and exits 1', async () => {
    const fs = await bigShop();
    const { code, out, commands } = await checks(fs, new FailingIn({ admin: 1, ui: null }), 'test', '--cwd', SHOP);
    expect(code).toBe(1);
    expect(commands).toHaveLength(3);
    expect(out).toContain('  admin  FAILED in ');
    expect(out).toContain('  web  passed in ');
    // A run that was killed (no status) failed too.
    expect(out).toContain('  ui  FAILED in ');
    expect(out).toContain('fudic test · 3 projects · 1 passed · 2 failed: admin, ui · ');
  });

  it('says the time of each run and of all of them, as the terminal says it', async () => {
    const fs = await shop();
    // Readings: start 0, web begins 850, web ends 2050 → 1.2 s; the end 2100 → total 2.1 s.
    const capture = captureStreams();
    await run(['test', '--cwd', SHOP], {
      readIo: fs,
      writeIo: fs,
      runner: new RecordingRunner(),
      streams: capture.streams,
      clock: ticking(0, 850, 1200, 50),
      vitestOf: () => undefined,
    });
    expect(capture.stdout()).toBe('\n▸ web  unit tests · apps/web\n  web  passed in 1.2 s\n\nfudic test · 1 project · 1 passed · 2.1 s\n');
  });

  it('with no clock given, the one of the system', async () => {
    const fs = await shop();
    const { code, out } = await cli(fs, 'test', '--cwd', SHOP);
    expect(code).toBe(0);
    expect(out).toMatch(/fudic test · 1 project · 1 passed · \d+ ms\n$/u);
  });

  it('when no project has the script: says so on stderr, runs nothing and exits 1', async () => {
    const fs = await shop();
    fs.write(`${SHOP}/apps/web/package.json`, '{"name":"web","scripts":{}}');
    const { code, err, commands } = await checks(fs, new RecordingRunner(), 'spec', '--cwd', SHOP);
    expect(code).toBe(1);
    expect(err).toBe('fudic spec: no project here has a "spec" script — nothing to run\n');
    expect(commands).toEqual([]);
  });

  it('in a project, or for the one --project names, runs that one\'s, named after its folder', async () => {
    const fs = await shop();
    const inside = await checks(fs, new RecordingRunner(), 'test', '--cwd', `${SHOP}/apps/web/src`);
    expect(inside.commands).toEqual(['pnpm --silent --config.verify-deps-before-run=false run test @ /w/shop/apps/web']);
    expect(inside.out).toContain('▸ web  unit tests · ..\n');
    expect((await checks(fs, new RecordingRunner(), 'spec', '--project', 'web', '--cwd', SHOP)).commands).toEqual([
      'pnpm --silent --config.verify-deps-before-run=false run spec @ /w/shop/apps/web',
    ]);
  });

  describe('one vitest for every project still on the scaffold’s script (BUG-51)', () => {
    const VITEST = '/v/vitest/dist/node.js';

    async function shared(fs: MemoryFs, runner: RecordingRunner, vitestOf: (dir: string) => string | undefined, ...argv: string[]): Promise<Ran> {
      const capture = captureStreams();
      const code = await run(argv, { readIo: fs, writeIo: fs, runner, streams: capture.streams, clock: ticking(0, 2100), vitestOf });
      return { code, out: capture.stdout(), err: capture.stderr(), commands: runner.commands };
    }

    it('runs them all in one process, with the vitest of the first project, and says so', async () => {
      const fs = await bigShop();
      fs.write(`${SHOP}/libs/ui/package.json`, '{"name":"@shop/ui","scripts":{"test":"vitest run"}}');
      const asked: string[] = [];
      const { code, out, commands } = await shared(fs, new RecordingRunner(), (dir) => (asked.push(dir.replace(/\\/gu, '/')), VITEST), 'test', '--cwd', SHOP);
      expect(code).toBe(0);
      expect(asked.map((dir) => dir.replace(/^[A-Za-z]:/u, ''))).toEqual(['/w/shop/apps/admin']);
      expect(commands).toHaveLength(1);
      const [line] = commands.map((one) => one.replace(/\\/gu, '/').replace(/ [A-Za-z]:\//gu, ' /'));
      // Before vitest, the file where the runner writes how each test file did, for the history (30).
      expect(line).toMatch(/\/runner\/vitest-projects\.mjs --outcomes \S+\.json \/v\/vitest\/dist\/node\.js \/w\/shop \/w\/shop\/apps\/admin \/w\/shop\/apps\/web \/w\/shop\/libs\/ui @ /u);
      expect(line!.startsWith(process.execPath.replace(/\\/gu, '/'))).toBe(true);
      expect(out).toBe('\n▸ admin, web, ui  unit tests · one vitest\n\nfudic test · 3 projects · passed · 2.1 s\n');
    });

    it('a run that fails is FAILED, exit 1', async () => {
      const fs = await shop();
      const { code, out } = await shared(fs, new FailingIn({ shop: 1 }), () => VITEST, 'test', '--cwd', SHOP);
      expect(code).toBe(1);
      expect(out).toContain('fudic test · 1 project · FAILED · ');
    });

    it('a project with a script of its own makes each go on its own', async () => {
      const fs = await bigShop();
      // The library's `vitest run --coverage`, written by its author: not the scaffold's.
      fs.write(`${SHOP}/libs/ui/package.json`, '{"name":"@shop/ui","scripts":{"test":"vitest run --coverage"}}');
      const { commands } = await shared(fs, new RecordingRunner(), () => VITEST, 'test', '--cwd', SHOP);
      expect(commands).toHaveLength(3);
      expect(commands.every((line) => line.startsWith('pnpm --silent --config.verify-deps-before-run=false run test'))).toBe(true);
    });

    it('with no vitest installed where the first project is, each on its own', async () => {
      const fs = await shop();
      const { commands } = await shared(fs, new RecordingRunner(), () => undefined, 'test', '--cwd', SHOP);
      expect(commands.map((line) => line.replace(/ @ [A-Za-z]:/u, ' @ '))).toEqual(['pnpm --silent --config.verify-deps-before-run=false run test @ /w/shop/apps/web']);
    });

    it('specs are never shared: each opens its own browser', async () => {
      const fs = await shop();
      const { commands } = await shared(fs, new RecordingRunner(), () => VITEST, 'spec', '--cwd', SHOP);
      expect(commands.map((line) => line.replace(/ @ [A-Za-z]:/u, ' @ '))).toEqual(['pnpm --silent --config.verify-deps-before-run=false run spec @ /w/shop/apps/web']);
    });
  });

  it('--dry-run runs nothing, as every command that takes it', async () => {
    const fs = await bigShop();
    const { commands } = await checks(fs, new RecordingRunner(), 'test', '--dry-run', '--cwd', SHOP);
    expect(commands).toEqual([]);
  });

  it('--json says why it cannot run, as JSON', async () => {
    const fs = new MemoryFs({ 'x/readme.md': '#' }, ROOT);
    const { code, out } = await cli(fs, 'test', '--json', '--cwd', `${ROOT}/x`);
    expect(code).toBe(1);
    expect(out).toContain('"FUD0781"');
  });

  it('in a standalone app, runs its own from where it is', async () => {
    const fs = new MemoryFs({}, ROOT);
    await cli(fs, 'new', 'solo', '--cwd', ROOT);
    const plan = await planCheck('test', { cwd: `${ROOT}/solo`, force: false }, fs);
    expect(plan.commands).toEqual([{ command: 'pnpm', args: ['--silent', '--config.verify-deps-before-run=false', 'run', 'test'], dir: '.', label: 'solo', script: 'vitest run' }]);
    expect(plan.shared).toBe(true);
  });

  // CLI-34: pnpm 11 keeps its settings in pnpm-workspace.yaml, so an app on its own can have one.
  it('in a standalone app with a pnpm-workspace.yaml of settings only, still runs its own', async () => {
    const fs = new MemoryFs({}, ROOT);
    await cli(fs, 'new', 'solo', '--cwd', ROOT);
    fs.write(`${ROOT}/solo/pnpm-workspace.yaml`, "overrides:\n  vitest: '4.1.9'\n");
    for (const kind of ['test', 'spec'] as const) {
      const plan = await planCheck(kind, { cwd: `${ROOT}/solo`, force: false }, fs);
      expect(plan.commands.map((c) => [c.dir, c.label])).toEqual([['.', 'solo']]);
    }
  });

  it('says there is no project outside every project, and runs nothing', async () => {
    const fs = new MemoryFs({ 'x/readme.md': '#' }, ROOT);
    const { code, out, commands } = await cli(fs, 'test', '--cwd', `${ROOT}/x`);
    expect(code).toBe(1);
    expect(out).toContain('FUD0781');
    expect(commands).toEqual([]);
  });
});

describe('parsing dev, preview, test and spec', () => {
  it('reads dev and preview with their default port, --port and --project', () => {
    expect(parseArgs(['dev'])).toMatchObject({ kind: 'serve', serve: 'dev', opts: { port: 5173 } });
    expect(parseArgs(['preview'])).toMatchObject({ kind: 'serve', serve: 'preview', opts: { port: 4173 } });
    expect(parseArgs(['dev', '--port', '3000', '--project', 'web'])).toMatchObject({ opts: { port: 3000, project: 'web' } });
    expect(parseArgs(['test', '--project', 'ui'])).toMatchObject({ kind: 'check', check: 'test', opts: { project: 'ui' } });
  });

  it('says how to go on for a bad --port, an argument or a flag they do not take', () => {
    const usage = (argv: readonly string[]): unknown => {
      const parsed = parseArgs(argv);
      return parsed.kind === 'error' ? { message: parsed.error.message, hints: parsed.hints, topic: parsed.topic } : parsed.kind;
    };
    expect(usage(['dev', '--port', 'x'])).toEqual({ message: expect.stringContaining('--port needs a number'), hints: ['e.g. --port 5173'], topic: 'dev' });
    expect(usage(['preview', '--port', 'x'])).toMatchObject({ hints: ['e.g. --port 4173'], topic: 'preview' });
    expect(usage(['dev', 'web'])).toEqual({
      message: expect.stringContaining('"web"'),
      hints: ['it serves the apps of the workspace, or the one --project names'],
      topic: 'dev',
    });
    expect(usage(['spec', 'ui'])).toEqual({
      message: expect.stringContaining('"ui"'),
      hints: ['it runs the project you are in, every project from the workspace root, or the one --project names'],
      topic: 'spec',
    });
    expect(usage(['dev', '--zz'])).toMatchObject({ hints: ['it takes: --project, --port, --https, --dry-run, --force'], topic: 'dev' });
    expect(usage(['test', '--zz'])).toMatchObject({ hints: ['it takes: --project, --dry-run, --force'], topic: 'test' });
  });

  it('has a help for each of them', () => {
    for (const topic of ['dev', 'preview', 'test', 'spec'] as const) {
      expect(parseArgs([topic, '--help'])).toEqual({ kind: 'help', topic });
      expect(commandHelp(topic).startsWith(`fudic ${topic}`)).toBe(true);
    }
  });

  it('shows --port in the examples of dev and preview (BUG-51)', () => {
    expect(commandHelp('dev')).toContain('fudic dev --port 3000');
    expect(commandHelp('preview')).toContain('fudic preview --port 8080');
  });
});

describe('fudic new shop --workspace --uses ui', () => {
  it('creates the library too, used by the first app, and says so in place of the empty libs/', async () => {
    const fs = new MemoryFs({}, ROOT);
    const { code, out } = await cli(fs, 'new', 'shop', '--workspace', '--app', 'web', '--uses', 'ui', '--uses', 'kit', '--cwd', ROOT);
    expect(code).toBe(0);
    expect(out).toContain(`  shop/
    README.md          what apps/ and libs/ are, and the commands below
    apps/web/          app web, served at /
    libs/brand/        the brand: favicon, font, and the pieces of the guide you extract
    libs/ui/           library ui, used by web
    libs/kit/          library kit, used by web
`);
    expect(out).not.toContain('empty — fudic g lib');
    expect(fs.paths()).not.toContain('shop/libs/.gitkeep');
    const web = JSON.parse(fs.at('shop/apps/web/package.json')) as Record<string, Record<string, string>>;
    expect(web['dependencies']).toMatchObject({ '@shop/ui': 'workspace:*', '@shop/kit': 'workspace:*' });
  });

  it('writes the same library g lib writes', async () => {
    const together = new MemoryFs({}, ROOT);
    await cli(together, 'new', 'shop', '--workspace', '--app', 'web', '--uses', 'ui', '--cwd', ROOT);
    const apart = await shop();
    await cli(apart, 'g', 'lib', 'ui', '--cwd', SHOP);
    const lib = (fs: MemoryFs): Record<string, string> =>
      Object.fromEntries(fs.paths().filter((path) => path.startsWith('shop/libs/ui/')).map((path) => [path, fs.at(path)]));
    expect(lib(together)).toEqual(lib(apart));
  });

  it('is a usage error without --workspace: a library lives in a workspace', () => {
    const parsed = parseArgs(['new', 'solo', '--uses', 'ui']);
    expect(parsed).toMatchObject({
      kind: 'error',
      error: { message: 'unknown flag --uses' },
      hints: ['a library lives in a workspace: fudic new <name> --workspace --uses <lib>'],
      topic: 'new',
    });
  });

  it('says it in the help of new', () => {
    expect(commandHelp('new')).toContain('--uses <lib>');
  });
});

describe('g app, among apps whose bases are as long', () => {
  it('lists them by name', async () => {
    const fs = await shop();
    await cli(fs, 'g', 'app', 'admin', '--cwd', SHOP);
    await cli(fs, 'g', 'app', 'store', '--cwd', SHOP);
    const { out } = await cli(fs, 'g', 'app', 'blog', '--cwd', SHOP);
    expect(out).toContain('web is at /, admin is at /admin/, store is at /store/. Change it with --base');
  });
});

describe('the first library takes the place of libs/.gitkeep', () => {
  // A workspace made before SDD-89, whose `new --workspace` wrote it when it created no library.
  const older = async (): Promise<MemoryFs> => {
    const fs = await shop();
    fs.write(`${SHOP}/libs/.gitkeep`, '');
    return fs;
  };
  for (const command of ['lib'] as const) {
    const kind = `g ${command}`;

    it(`${kind} removes it when it is there, and only then`, async () => {
      const fs = await older();
      expect(fs.paths()).toContain('shop/libs/.gitkeep');
      expect((await cli(fs, 'g', command, 'ui', '--cwd', SHOP)).code).toBe(0);
      expect(fs.paths()).not.toContain('shop/libs/.gitkeep');

      // The second one finds nothing to remove, and says nothing of it.
      const parsed = parseArgs(['g', 'lib', 'kit', '--cwd', SHOP]);
      if (parsed.kind !== 'lib') throw new Error(parsed.kind);
      const { planLib } = await import('../../src/plans/lib.js');
      const plan = await planLib('kit', parsed.opts, fs);
      expect(plan.errors).toEqual([]);
      expect('deletions' in plan).toBe(false);
    });

    it(`${kind} --dry-run lists it, and removes nothing`, async () => {
      const fs = await older();
      const { code, out } = await cli(fs, 'g', command, 'ui', '--dry-run', '--cwd', SHOP);
      expect(code).toBe(0);
      expect(out).toMatch(/delete\s+libs\/\.gitkeep/u);
      expect(fs.paths()).toContain('shop/libs/.gitkeep');
    });
  }
});

describe('fudic build (CLI-11)', () => {
  const VITE = '/v/vite/dist/node/index.js';

  /** A shop with a second app, and a library with no build script, as `g lib` writes it. */
  async function bigShop(): Promise<MemoryFs> {
    const fs = await shop();
    expect((await cli(fs, 'g', 'app', 'admin', '--cwd', SHOP)).code).toBe(0);
    expect((await cli(fs, 'g', 'lib', 'ui', '--cwd', SHOP)).code).toBe(0);
    return fs;
  }

  /** The command lines, with the drive of Windows and its separators out. */
  const lines = (runner: RecordingRunner): string[] =>
    runner.commands.map((one) => one.replace(/\\/gu, '/').replace(/(^| )[A-Za-z]:\//gu, '$1/'));

  async function build(fs: MemoryFs, runner: RecordingRunner, viteOf: (dir: string) => string | undefined, ...argv: string[]): Promise<Ran & { lines: string[] }> {
    const capture = captureStreams();
    const code = await run(['build', ...argv], { readIo: fs, writeIo: fs, runner, streams: capture.streams, clock: () => 0, viteOf });
    return { code, out: capture.stdout(), err: capture.stderr(), commands: runner.commands, lines: lines(runner) };
  }

  it('at the root, builds every app through Vite, one after another; the library is left out', async () => {
    const fs = await bigShop();
    const { code, out, lines: ran } = await build(fs, new RecordingRunner(), () => VITE, '--cwd', SHOP);
    expect(code).toBe(0);
    expect(ran).toHaveLength(2);
    for (const app of ['admin', 'web']) {
      expect(ran.some((line) => line.includes(`/runner/vite-build.mjs ${VITE} /w/shop/apps/${app} @ /w/shop/apps/${app}`))).toBe(true);
    }
    expect(out).toContain('\n▸ web  build · apps/web\n');
    expect(out).toContain('fudic build · 2 projects · 2 passed · ');
  });

  it('a build script of its own, or no vite installed, runs as it is written', async () => {
    const fs = await shop();
    const manifest = `${SHOP}/apps/web/package.json`;
    const own = await build(fs, new RecordingRunner(), () => undefined, '--project', 'web', '--cwd', SHOP);
    expect(own.lines).toEqual(['pnpm --silent --config.verify-deps-before-run=false run build @ /w/shop/apps/web']);
    fs.write(manifest, fs.read(manifest).replace('"build": "vite build"', '"build": "vite build && node prerender.js"'));
    const custom = await build(fs, new RecordingRunner(), () => VITE, '--project', 'web', '--cwd', SHOP);
    expect(custom.lines).toEqual(['pnpm --silent --config.verify-deps-before-run=false run build @ /w/shop/apps/web']);
  });

  it('a build that fails is FAILED, and the end says which, exit 1', async () => {
    const fs = await shop();
    const failing = new (class extends RecordingRunner {
      override run(command: string, args: readonly string[], dir: string): number | null {
        super.run(command, args, dir);
        return 1;
      }
    })();
    const { code, out } = await build(fs, failing, () => VITE, '--cwd', `${SHOP}/apps/web`);
    expect(code).toBe(1);
    expect(out).toContain('  web  FAILED in ');
    expect(out).toContain('fudic build · 1 project · 0 passed · 1 failed: web · ');
  });

  it('--project on a library: nothing to build, and it says why', async () => {
    const fs = await bigShop();
    const { code, out, commands } = await build(fs, new RecordingRunner(), () => VITE, '--project', 'ui', '--cwd', SHOP);
    expect(code).toBe(0);
    expect(out).toBe('fudic build: ui is a library — the apps that use it compile its .fud; nothing to build\n');
    expect(commands).toEqual([]);
  });

  it('takes --project, and no argument', () => {
    expect(parseArgs(['build', '--project', 'web'])).toMatchObject({ kind: 'check', check: 'build', opts: { project: 'web' } });
    expect(parseArgs(['build', 'web'])).toMatchObject({ kind: 'error', topic: 'build' });
    expect(commandHelp('build')).toContain('fudic build --project admin');
  });
});
