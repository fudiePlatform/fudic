/**
 * `fudic new` — acceptance criteria §6.11 (`--target` deferred), §6.14 (commands live in
 * the plan) and the shape of the generated tree that §6.1 then builds for real.
 */

import { describe, expect, it } from 'vitest';
import { planNew } from '../src/plans/new.js';
import { apply } from '../src/apply.js';
import { parseFud } from '../src/parse.js';
import { commandFailed } from '../src/diagnostics.js';
import { TYPESCRIPT_VERSION } from '../src/project.js';
import { GLOBALS_DTS } from '@fudic/language-core';
import { ASSETS_HEADERS_WITH_SW, HEADERS_FILES, HEADERS_TEMPLATES, PAGE_HEADERS_WITHOUT_SW } from '@fudic/config';
import { MemoryFs, RecordingRunner, contentsOf } from './helpers.js';
import type { NewOptions } from '../src/types.js';

const CWD = '/workspace';

/** One file of the welcome page's list: the path, and what it is on a line of its own. */
const item = (file: string, what: string): string => `<li><code>${file}</code>\n          ${what}</li>`;

function options(overrides: Partial<NewOptions> = {}): NewOptions {
  return {
    cwd: CWD,
    force: false,
    id: 'demo',
    prefix: '',
    pm: 'pnpm',
    install: true,
    git: true,
    sw: true,
    layout: { own: '_layout' },
    target: 'static',
    ...overrides
  };
}

describe('fudic new', () => {
  it('generates a layout, a root route wired to it, the config and, with --sw, sw.json', async () => {
    const fs = new MemoryFs({}, CWD);
    const plan = await planNew('demo', options(), fs);
    expect(plan.errors).toEqual([]);

    // The guide (SDD-79 §4.1) is checked file by file in its own test; here, what surrounds it.
    expect(plan.changes.map((change) => change.path).filter((path) => !path.startsWith('demo/src/guide/'))).toEqual([
      'demo/package.json',
      'demo/vite.config.ts',
      'demo/vitest.config.ts',
      'demo/src/fudic-env.d.ts',
      'demo/README.md',
      'demo/.gitignore',
      'demo/fudic.json',
      'demo/tsconfig.json',
      'demo/fudic-globals.d.ts',
      'demo/.gitattributes',
      'demo/.mcp.json',
      'demo/AGENTS.md',
      'demo/CLAUDE.md',
      'demo/sw.json',
      'demo/sw.headers',
      'demo/page.headers',
      'demo/assets.headers',
      'demo/src/layouts/_layout.fud',
      'demo/src/layouts/_layout.test.ts',
      // The welcome page (CLI-33), and the one component it shows working.
      'demo/src/routes/index.fud',
      'demo/src/components/demo-counter/demo-counter.fud',
      'demo/src/components/demo-counter/demo-counter.test.ts',
      'demo/src/routes/index.test.ts',
      'demo/src/server/.gitkeep',
      'demo/src/browser/.gitkeep',
      // The brand (SDD-89 §3.2): the project's favicon, font and tokens.
      'demo/src/brand/favicon.svg',
      'demo/src/brand/fonts.css',
      'demo/src/brand/fonts/OFL-InterTight.txt',
      'demo/src/brand/fonts/inter-tight-wght-400-600.woff2',
      'demo/src/brand/tokens.css',
    ]);
    expect(plan.changes.every((change) => change.kind === 'create')).toBe(true);

    // §6.1: the source lives under `src/` and the root belongs to the tooling. The list of
    // what may sit outside is written out, not derived — a file that lands in the root from
    // now on has to be added here on purpose, which is the only way this stays a rule.
    const ROOT_FILES = [
      'package.json',
      'vite.config.ts',
      'vitest.config.ts',
      'README.md',
      '.gitignore',
      'fudic.json',
      'tsconfig.json',
      'fudic-globals.d.ts',
      '.gitattributes',
      '.mcp.json',
      'AGENTS.md',
      'CLAUDE.md',
      'sw.json',
      'page.headers',
      'sw.headers',
      'assets.headers',
    ];
    for (const change of plan.changes) {
      const relative = change.path.slice('demo/'.length);
      if (ROOT_FILES.includes(relative)) continue;
      expect(relative, change.path).toMatch(/^src\//u);
    }

    // `.fudic/` is where the build writes the edge wrappers: server code, outside `outDir`
    // so no static host publishes it (BUG-09). Ignoring it is the other half of that —
    // without this line the first build commits `@server` code, and whatever it imports,
    // into the user's repository.
    const gitignore = contentsOf(plan.changes.find((change) => change.path === 'demo/.gitignore'));
    expect(gitignore).toContain('.fudic/');

    const layout = contentsOf(plan.changes.find((change) => change.path === 'demo/src/layouts/_layout.fud'));
    const index = contentsOf(plan.changes.find((change) => change.path === 'demo/src/routes/index.fud'));
    expect(parseFud(layout).doc.type).toBe('layout-document');
    expect(parseFud(index).doc.type).toBe('route-document');
    // §6.2: byte for byte the href it was before the move. The four directories went down
    // together, so no relative depth changed (BUG-20 §4.4).
    expect(index).toContain('<link rel="layout" href="../layouts/_layout.fud">');

    const pkg = JSON.parse(contentsOf(plan.changes[0])) as { name: string; scripts: Record<string, string> };
    expect(pkg.name).toBe('demo');
    expect(pkg.scripts['build']).toBe('vite build');
  });

  it('writes the ambient globals and a tsconfig that includes the .fud files', async () => {
    const plan = await planNew('demo', options(), new MemoryFs({}, CWD));
    const file = (path: string): string =>
      contentsOf(plan.changes.find((change) => change.path === path));

    // The very text the language server mounts in memory: one source, two consumers.
    expect(file('demo/fudic-globals.d.ts')).toBe(GLOBALS_DTS);
    expect(file('demo/fudic-globals.d.ts')).toContain('declare function props<T>(): T;');

    const tsconfig = JSON.parse(file('demo/tsconfig.json')) as {
      include: string[];
      compilerOptions: Record<string, unknown>;
    };
    expect(tsconfig.include).toContain('**/*.fud');
    expect(tsconfig.compilerOptions['exactOptionalPropertyTypes']).toBe(true);

    // The project pins its own TypeScript: the server typechecks with THAT one (SDD-24 §2).
    const pkg = JSON.parse(file('demo/package.json')) as { devDependencies: Record<string, string> };
    expect(pkg.devDependencies['typescript']).toBe(TYPESCRIPT_VERSION);
  });

  it('writes the two SDD-60 folders empty, names them in fudic.json and types fudic:<id> (§3.15)', async () => {
    const plan = await planNew('demo', options(), new MemoryFs({}, CWD));
    const file = (path: string): string =>
      contentsOf(plan.changes.find((change) => change.path === path));

    expect(file('demo/src/server/.gitkeep')).toBe('');
    expect(file('demo/src/browser/.gitkeep')).toBe('');
    expect(JSON.parse(file('demo/fudic.json'))).toMatchObject({ server: 'src/server', browser: 'src/browser' });
    // `**` never walks into `.fudic`: the generated `.d.ts` are named, or a handler cannot
    // import `fudic:<id>`.
    expect((JSON.parse(file('demo/tsconfig.json')) as { include: string[] }).include).toContain('.fudic/api/**/*.d.ts');
  });

  it('leaves the generated config empty and shows src/ in the README (§6.3, §6.4)', async () => {
    const plan = await planNew('demo', options({ prefix: 'demo' }), new MemoryFs({}, CWD));
    const file = (path: string): string => contentsOf(plan.changes.find((change) => change.path === path));

    // The scaffold configures nothing because it does not have to: the plugin's default and
    // the directory the CLI just wrote come from the same constant. A generated config that
    // had to declare `routesDir` would be the proof that the two disagree (§4.3).
    expect(file('demo/vite.config.ts')).toContain('plugins: [fudic()]');
    expect(file('demo/vite.config.ts')).not.toContain('routesDir');

    const readme = file('demo/README.md');
    expect(readme).toContain('src/layouts/_layout.fud');
    expect(readme).toContain('src/routes/index.fud');
    expect(readme).toContain('src/components/');
    expect(readme).toContain('fudic g component card --in src/routes/index.fud   # <demo-card>');
  });

  it('without --sw there is no sw.json: the SW itself is never a user file (SDD-20, CLI-38)', async () => {
    const fs = new MemoryFs({}, CWD);
    const plan = await planNew('demo', options({ sw: false }), fs);
    expect(plan.changes.some((change) => change.path.endsWith('sw.json'))).toBe(false);
    // And its headers with it (SDD-84 criterion 2).
    expect(plan.changes.some((change) => change.path.endsWith('sw.headers'))).toBe(false);
    expect(plan.changes.some((change) => change.path.endsWith('page.headers'))).toBe(true);
  });

  it('the README says how to add the Service Worker, or which files are its own (CLI-38)', async () => {
    const readmeOf = async (sw: boolean): Promise<string> => {
      const change = (await planNew('demo', options({ sw }), new MemoryFs({}, CWD))).changes.find((c) => c.path === 'demo/README.md');
      return change !== undefined && 'contents' in change ? change.contents : '';
    };
    const without = await readmeOf(false);
    expect(without).toContain('- No Service Worker: `fudic g sw` adds one, with its `sw.json` and `sw.headers`.');
    expect(without).toContain('- `page.headers` and `assets.headers`: the headers of its pages');
    const withSw = await readmeOf(true);
    expect(withSw).toContain('- `sw.json`: what the Service Worker caches; delete it and `sw.headers` for no Service Worker.');
    expect(withSw).toContain('- `page.headers`, `sw.headers` and `assets.headers`:');
  });

  it('writes the three headers files with the text of their templates (SDD-84 criterion 2)', async () => {
    const fs = new MemoryFs({}, CWD);
    const plan = await planNew('demo', options(), fs);
    for (const kind of ['page', 'sw'] as const) {
      expect(contentsOf(plan.changes.find((change) => change.path === `demo/${HEADERS_FILES[kind]}`))).toBe(HEADERS_TEMPLATES[kind]);
    }
    // With a worker, assets.headers leaves what it keeps no-cache; without one, the long cache.
    expect(contentsOf(plan.changes.find((change) => change.path === `demo/${HEADERS_FILES.assets}`))).toBe(ASSETS_HEADERS_WITH_SW);
    const bare = await planNew('demo', options({ sw: false }), new MemoryFs({}, CWD));
    expect(contentsOf(bare.changes.find((change) => change.path === `demo/${HEADERS_FILES.assets}`))).toBe(HEADERS_TEMPLATES.assets);
  });

  it('without a Service Worker, page.headers does not name one (CLI-3)', async () => {
    const fs = new MemoryFs({}, CWD);
    const plan = await planNew('demo', options({ sw: false }), fs);
    const page = contentsOf(plan.changes.find((change) => change.path === `demo/${HEADERS_FILES.page}`));
    expect(page).toBe(PAGE_HEADERS_WITHOUT_SW);
    expect(page).not.toContain('Service Worker');
    expect(page.split('\n').slice(1)).toEqual(HEADERS_TEMPLATES.page.split('\n').slice(1));
  });

  it('puts install and git in the plan, and --dry-run runs neither (§6.14)', async () => {
    const fs = new MemoryFs({}, CWD);
    const runner = new RecordingRunner();

    const plan = await planNew('demo', options(), fs);
    expect(plan.commands.map((command) => [command.command, ...command.args].join(' '))).toEqual([
      'pnpm install',
      'git init -b main',
      'git add -A',
      'git commit -m chore: create app demo',
    ]);

    // A dry run is the plan WITHOUT apply: nothing to undo, nothing spawned.
    expect(fs.paths()).toEqual([]);
    expect(runner.commands).toEqual([]);

    await apply(plan, options(), fs, runner);
    expect(runner.commands).toHaveLength(4);

    const quiet = await planNew('other', options({ install: false, git: false }), fs);
    expect(quiet.commands).toEqual([]);
  });

  it('stops at the first command that fails, and keeps the files it already wrote', async () => {
    const fs = new MemoryFs({}, CWD);
    const runner = new RecordingRunner({ pnpm: 1 });

    const plan = await planNew('demo', options(), fs);
    const applied = await apply(plan, options(), fs, runner);

    // The install failed, so the three `git` commands never ran: they would be noise on top
    // of a tree that does not build.
    expect(runner.commands).toHaveLength(1);
    expect(applied.failed?.status).toBe(1);
    expect(applied.failed?.command.command).toBe('pnpm');

    // The files stay. They are written before any command runs, and taking them away would
    // remove the very tree the user is about to look at.
    expect(applied.changes).toHaveLength(plan.changes.length);
    expect(fs.paths()).toContain('demo/package.json');
  });

  it('reports a command that could never start apart from one that exited non-zero', async () => {
    const fs = new MemoryFs({}, CWD);
    const plan = await planNew('demo', options(), fs);

    const missing = await apply(plan, options(), fs, new RecordingRunner({ pnpm: null }));
    expect(commandFailed(missing.failed!).message).toContain('could not run `pnpm install`');

    const broken = await apply(plan, options(), fs, new RecordingRunner({ pnpm: 1 }));
    expect(commandFailed(broken.failed!).message).toContain('exited with code 1');
    expect(commandFailed(broken.failed!).code).toBe('FUD0451');
  });

  it('rejects an unknown connector and writes nothing (§6.11)', async () => {
    const fs = new MemoryFs({}, CWD);
    // cloudflare has one since SDD-92: a target nobody publishes.
    const plan = await planNew('demo', options({ target: 'netlifyy' }), fs);
    expect(plan.changes).toEqual([]);
    expect(plan.commands).toEqual([]);
    expect(plan.errors.map((e) => e.code)).toEqual(['FUD0447']);
    expect(plan.errors[0]!.message).toContain("connector 'netlifyy' is not available; fudic's: static, cloudflare");

    const runner = new RecordingRunner();
    await apply(plan, options(), fs, runner);
    expect(fs.paths()).toEqual([]);
    expect(runner.commands).toEqual([]);
  });

  it('--target static behaves exactly like no flag (§6.11)', async () => {
    const fs = new MemoryFs({}, CWD);
    const explicit = await planNew('demo', options({ target: 'static' }), fs);
    const implicit = await planNew('demo', options(), fs);
    expect(explicit.changes).toEqual(implicit.changes);
  });

  it('refuses a non-empty destination without --force', async () => {
    const fs = new MemoryFs({ 'demo/package.json': '{}' }, CWD);
    const plan = await planNew('demo', options(), fs);
    expect(plan.changes).toEqual([]);
    expect(plan.errors.map((e) => e.code)).toEqual(['FUD0443']);
  });
});

/** SDD-41 criterion 9: the project declares itself, and the prefix is optional. */
describe('fudic new writes fudic.json', () => {
  function written(overrides: Partial<NewOptions> = {}): Promise<string> {
    return planNew('tienda', options({ id: 'tienda', ...overrides }), new MemoryFs({}, CWD)).then(
      (plan) => contentsOf(plan.changes.find((change) => change.path === 'tienda/fudic.json')),
    );
  }

  it('carries the id and the prefix when both were given', async () => {
    expect(JSON.parse(await written({ prefix: 'app' }))).toEqual({
      id: 'tienda',
      kind: 'app',
      prefix: 'app',
      server: 'src/server',
      browser: 'src/browser',
      baseline: 'widely',
    });
  });

  it('omits the prefix entirely when none was given — the field is optional', async () => {
    const contents = await written();

    expect(JSON.parse(contents)).toEqual({
      id: 'tienda',
      kind: 'app',
      server: 'src/server',
      browser: 'src/browser',
      baseline: 'widely',
    });
    // The style guide is a dependency, @fudic/guide: nothing names it here.
    expect(contents).not.toContain('guide');
    expect(contents).not.toContain('prefix');
  });

  it('writes the Baseline it checks against, the default included, so it shows where to change it (SDD-83 criterion 35)', async () => {
    expect(await written()).toContain('"baseline": "widely"');
  });

  it('refuses to write an id its own reader would reject', async () => {
    const plan = await planNew('Tienda', options({ id: 'Tienda' }), new MemoryFs({}, CWD));

    expect(plan.changes).toEqual([]);
    expect(plan.errors.map((error) => error.code)).toEqual(['FUD0725']);
  });

  it('refuses a prefix carrying the hyphen — tagOf is what adds it', async () => {
    const plan = await planNew('tienda', options({ id: 'tienda', prefix: 'app-' }), new MemoryFs({}, CWD));

    expect(plan.changes).toEqual([]);
    expect(plan.errors.map((error) => error.code)).toEqual(['FUD0725']);
  });
});

// CLI-33: the first page anyone sees of fudic is not a bare <h1>.
describe('the welcome page', () => {
  const fileOf = (plan: Awaited<ReturnType<typeof planNew>>, path: string): string =>
    contentsOf(plan.changes.find((change) => change.path === path));

  it('is the home of a new app, with the counter it shows working', async () => {
    const plan = await planNew('demo', options(), new MemoryFs({}, CWD));
    const index = fileOf(plan, 'demo/src/routes/index.fud');
    const counter = fileOf(plan, 'demo/src/components/demo-counter/demo-counter.fud');

    expect(parseFud(index).doc.type).toBe('route-document');
    expect(parseFud(counter).doc.type).toBe('component-document');
    // A project with no prefix names the counter after itself.
    expect(index).toContain('<link rel="component" href="../components/demo-counter/demo-counter.fud">');
    expect(index).toContain('<demo-counter></demo-counter>');
    expect(index).toContain('<title>demo: made with Fudic</title>');
    // What it lists is what the app has, and how it runs its tests.
    expect(index).toContain(item('src/brand/', 'The favicon and the font'));
    expect(index).toContain(item('fudic.json', "The app's id"));
    expect(index).toContain(item('sw.json, sw.headers', 'What the Service Worker caches, and its headers'));
    expect(index).toContain(item('AGENTS.md, .mcp.json', 'For your coding agent'));
    expect(index).toContain('<pre><code><span>fudic</span> <span>test</span></code></pre>');
    expect(fileOf(plan, 'demo/src/components/demo-counter/demo-counter.test.ts')).toContain("from './demo-counter.fud'");
  });

  it("names the counter with the app's prefix, and leaves out what the app does not have", async () => {
    const plan = await planNew('demo', options({ prefix: 'shop', sw: false, layout: { href: '@@shop/ui/layouts/main.fud' } }), new MemoryFs({}, CWD));
    const index = fileOf(plan, 'demo/src/routes/index.fud');

    expect(plan.changes.map((change) => change.path)).toContain('demo/src/components/shop-counter/shop-counter.fud');
    expect(index).toContain("The app's id, and the prefix of its tags: shop-");
    expect(index).toContain(item('@@shop/ui/layouts/main.fud', "The layout every page is written into; it is not this app's"));
    expect(index).not.toContain('sw.json');
  });

  it('is not there with --bare: the home is its title', async () => {
    const plan = await planNew('demo', options({ bare: true }), new MemoryFs({}, CWD));

    expect(fileOf(plan, 'demo/src/routes/index.fud')).toContain('<h1>Home</h1>');
    expect(plan.changes.some((change) => change.path.includes('/components/'))).toBe(false);
  });
});
