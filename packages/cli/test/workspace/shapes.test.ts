/**
 * What a workspace starts with, and where an app's pages take their frame from (decision of
 * Pedro, 2026-10-18): a workspace empty, with an app, with libraries or with both; an app with
 * its own layout, a library's or none; a page in the layout it names, the nearest one, or the
 * one its home page renders inside.
 */

import { describe, expect, it } from 'vitest';
import { parseArgs } from '../../src/args.js';
import { run } from '../../src/run.js';
import { captureStreams, MemoryFs, RecordingRunner } from '../helpers.js';

const ROOT = '/w';
const SHOP = `${ROOT}/shop`;
const MAIN = '@shop/ui/layouts/main.fud';

interface Ran {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

async function cli(fs: MemoryFs, ...argv: string[]): Promise<Ran> {
  const capture = captureStreams();
  const code = await run(argv, { readIo: fs, writeIo: fs, runner: new RecordingRunner(), streams: capture.streams });
  return { code, out: capture.stdout(), err: capture.stderr() };
}

/** An empty workspace, a library `ui` and its layout `main`. */
async function withLibraryLayout(): Promise<MemoryFs> {
  const fs = new MemoryFs({}, ROOT);
  expect((await cli(fs, 'new', 'shop', '--workspace', '--cwd', ROOT)).code).toBe(0);
  expect((await cli(fs, 'g', 'lib', 'ui', '--cwd', SHOP)).code).toBe(0);
  expect((await cli(fs, 'g', 'layout', 'main', '--project', 'ui', '--cwd', SHOP)).code).toBe(0);
  return fs;
}

const files = (fs: MemoryFs, under: string): readonly string[] => fs.paths().filter((path) => path.startsWith(under));

describe('fudic new --workspace: what it starts with', () => {
  it('without --app or --lib, two empty folders — and it says what comes next, exactly', async () => {
    const fs = new MemoryFs({}, ROOT);
    const { code, out } = await cli(fs, 'new', 'shop', '--workspace', '--cwd', ROOT);
    expect(code).toBe(0);
    expect(out).toBe(`
Created workspace shop

  shop/
    README.md          what apps/ and libs/ are, and the commands below
    apps/              empty — fudic g app <name>
    libs/brand/        the brand: favicon, font, and the pieces of the guide you extract

  style guide: @fudic/guide, the one fudic.dev uses — fudic guide list shows its pieces, fudic guide eject <piece> makes one yours

  Installed dependencies (pnpm)
  Committed: "chore: create workspace shop"

Next
  cd shop
  fudic g lib ui                         a component library
  fudic g app web                        the first app, served at /
  fudic test         unit tests of every project
  fudic spec         .fudspec criteria of every project
`);
    expect(files(fs, 'shop/apps/')).toEqual(['shop/apps/.gitkeep']);
    // libs/ starts with the brand (SDD-89 §3.2), so it needs no placeholder.
    expect(files(fs, 'shop/libs/')).toEqual([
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

  it('with --lib, that library and no app', async () => {
    const fs = new MemoryFs({}, ROOT);
    const { out } = await cli(fs, 'new', 'shop', '--workspace', '--lib', 'ui', '--cwd', ROOT);
    expect(out).toContain('    libs/ui/           library ui\n');
    expect(out).toContain('  fudic g app web --uses ui              the first app, served at /\n');
    expect(fs.paths()).toContain('shop/libs/ui/fudic.json');
    expect(fs.paths()).not.toContain('shop/libs/.gitkeep');
  });

  it('with --app, --uses and --lib, the app and every library, saying which it uses', async () => {
    const fs = new MemoryFs({}, ROOT);
    const { out } = await cli(fs, 'new', 'shop', '--workspace', '--app', 'web', '--uses', 'ui', '--lib', 'guia', '--cwd', ROOT);
    expect(out).toContain('    libs/ui/           library ui, used by web\n');
    expect(out).toContain('    libs/guia/         library guia\n');
    expect(out).toContain('  fudic dev          http://localhost:5173/\n');
    expect(fs.paths()).not.toContain('shop/apps/.gitkeep');
  });

  it.each(['--uses ui', '--layout shell', '--no-layout'])('refuses %s without --app', (flags) => {
    const parsed = parseArgs(['new', 'shop', '--workspace', ...flags.split(' ')]);
    expect(parsed.kind).toBe('error');
  });

  it('refuses --lib without --workspace', () => {
    expect(parseArgs(['new', 'solo', '--lib', 'ui']).kind).toBe('error');
  });
});

describe('fudic g app: its frame', () => {
  it('--layout <href> renders its home inside the library layout, uses the library and owns no layout', async () => {
    const fs = await withLibraryLayout();
    const { code, out } = await cli(fs, 'g', 'app', 'web', '--layout', MAIN, '--cwd', SHOP);
    expect(code).toBe(0);
    expect(out).toContain('  uses       ui, brand\n  layout     @shop/ui/layouts/main.fud\n');
    expect(fs.at('shop/apps/web/src/routes/index.fud').split('\n')[0]).toBe(`<link rel="layout" href="${MAIN}">`);
    expect(fs.at('shop/apps/web/package.json')).toContain('"@shop/ui": "workspace:*"');
    expect(files(fs, 'shop/apps/web/src/layouts/')).toEqual([]);
    expect(fs.at('shop/apps/web/README.md')).toContain(`- \`${MAIN}\`: the layout every page is written into; it is not this app's.`);
  });

  it('takes away the placeholder of the empty apps/ with the first app, and only then', async () => {
    const fs = await withLibraryLayout();
    expect(fs.paths()).toContain('shop/apps/.gitkeep');
    const first = await cli(fs, 'g', 'app', 'web', '--cwd', SHOP);
    expect(first.code).toBe(0);
    expect(fs.paths()).not.toContain('shop/apps/.gitkeep');
    expect((await cli(fs, 'g', 'app', 'admin', '--cwd', SHOP)).code).toBe(0);
  });

  it('does not name the library twice when --uses already does', async () => {
    const fs = await withLibraryLayout();
    const { out } = await cli(fs, 'g', 'app', 'web', '--uses', 'ui', '--layout', MAIN, '--cwd', SHOP);
    // ui once, and the brand every app of the workspace uses.
    expect(out).toContain('  uses       ui, brand\n');
  });

  it('refuses an href that names no layout of the workspace (FUD0449)', async () => {
    const fs = await withLibraryLayout();
    const { code, out: err } = await cli(fs, 'g', 'app', 'web', '--layout', '@shop/ui/layouts/nope.fud', '--cwd', SHOP);
    expect(code).toBe(1);
    expect(err).toContain('FUD0449');
    expect(err).toContain('no such file');
    expect(fs.paths()).not.toContain('shop/apps/web/fudic.json');
  });

  it('refuses an href to a file of the library that is no layout (FUD0449)', async () => {
    const fs = await withLibraryLayout();
    fs.write(`${SHOP}/libs/ui/src/layouts/plain.fud`, '<p>plain</p>\n');
    const { code, out: err } = await cli(fs, 'g', 'app', 'web', '--layout', '@shop/ui/layouts/plain.fud', '--cwd', SHOP);
    expect(code).toBe(1);
    expect(err).toContain('is not a layout');
    expect(fs.paths()).not.toContain('shop/apps/web/fudic.json');
  });

  // SDD-88 criterion 15: there is no app without a layout to ask for.
  it('--no-layout is an unknown flag, and nothing is written', async () => {
    const fs = await withLibraryLayout();
    const before = fs.paths();
    const { code, out, err } = await cli(fs, 'g', 'app', 'web', '--no-layout', '--cwd', SHOP);
    expect(code).not.toBe(0);
    expect(out + err).toContain('unknown flag --no-layout');
    expect(fs.paths()).toEqual(before);
  });

  it('its README and its report say nothing of a page without a layout', async () => {
    const fs = await withLibraryLayout();
    const { out } = await cli(fs, 'g', 'app', 'web', '--cwd', SHOP);
    expect(out).not.toContain('layout     none');
    expect(fs.at('shop/apps/web/README.md')).not.toContain('No layout');
    expect(fs.at('shop/apps/web/src/routes/index.fud').startsWith('<link rel="layout"')).toBe(true);
  });

  it('--layout <name> gives it a layout of its own under that name', async () => {
    const fs = await withLibraryLayout();
    const { out } = await cli(fs, 'g', 'app', 'web', '--layout', 'shell', '--cwd', SHOP);
    expect(out).not.toContain('  layout ');
    expect(files(fs, 'shop/apps/web/src/layouts/')).toEqual(['shop/apps/web/src/layouts/shell.fud', 'shop/apps/web/src/layouts/shell.test.ts']);
    expect(fs.at('shop/apps/web/src/routes/index.fud').split('\n')[0]).toBe('<link rel="layout" href="../layouts/shell.fud">');
  });
});

describe('fudic g page: the layout it renders inside', () => {
  const firstLine = (fs: MemoryFs, page: string): string => fs.at(`shop/apps/web/src/routes/${page}`).split('\n')[0]!;

  it('with no layout of the app, the one its home page renders inside', async () => {
    const fs = await withLibraryLayout();
    await cli(fs, 'g', 'app', 'web', '--layout', MAIN, '--cwd', SHOP);
    await cli(fs, 'g', 'page', 'about', '--project', 'web', '--cwd', SHOP);
    expect(firstLine(fs, 'about.fud')).toBe(`<link rel="layout" href="${MAIN}">`);
  });

  it('a library layout by its href, given with --layout', async () => {
    const fs = await withLibraryLayout();
    await cli(fs, 'g', 'app', 'web', '--cwd', SHOP);
    await cli(fs, 'g', 'page', 'blog/:slug', '--project', 'web', '--layout', MAIN, '--cwd', SHOP);
    expect(firstLine(fs, 'blog/[slug].fud')).toBe(`<link rel="layout" href="${MAIN}">`);
  });

  it('the home page’s own layout when it is not called _layout', async () => {
    const fs = await withLibraryLayout();
    await cli(fs, 'g', 'app', 'web', '--layout', 'shell', '--cwd', SHOP);
    await cli(fs, 'g', 'page', 'blog/:slug', '--project', 'web', '--cwd', SHOP);
    expect(firstLine(fs, 'blog/[slug].fud')).toBe('<link rel="layout" href="../../layouts/shell.fud">');
  });

  /** `web` with no layout of its own and a home page that is `home`. */
  async function bareWeb(home: string): Promise<MemoryFs> {
    const fs = await withLibraryLayout();
    await cli(fs, 'g', 'app', 'web', '--cwd', SHOP);
    for (const file of files(fs, 'shop/apps/web/src/layouts/')) fs.remove(`${ROOT}/${file}`);
    fs.write(`${SHOP}/apps/web/src/routes/index.fud`, home);
    return fs;
  }

  // SDD-88 criterion 14: in a workspace the command it names carries `--project`.
  it.each([
    ['links no layout either', '<h1>Home</h1>\n'],
    ['links an empty href', '<link rel="layout" href="">\n<h1>Home</h1>\n'],
    ['links an href to nothing', '<link rel="layout" href="../layouts/ghost.fud">\n<h1>Home</h1>\n'],
  ])('FUD1582, and no page, when the home page %s', async (_what, home) => {
    const fs = await bareWeb(home);
    const { code, out } = await cli(fs, 'g', 'page', 'about', '--project', 'web', '--cwd', SHOP);
    expect(code).not.toBe(0);
    expect(out).toContain('FUD1582');
    expect(out).toContain('the layout of apps/web/src/routes/index.fud');
    expect(out).toContain('`fudic g layout _layout --project web`');
    expect(fs.paths()).not.toContain('shop/apps/web/src/routes/about.fud');
  });

  it('refuses an href no project of the workspace maps (FUD0449)', async () => {
    const fs = await withLibraryLayout();
    await cli(fs, 'g', 'app', 'web', '--cwd', SHOP);
    for (const href of ['@nobody/ui/layouts/main.fud', '@shop/ui/nowhere.txt']) {
      const { code, out: err } = await cli(fs, 'g', 'page', 'about', '--project', 'web', '--layout', href, '--cwd', SHOP);
      expect(code, href).toBe(1);
      expect(err, href).toContain('FUD0449');
    }
  });

  // CLI-6: a path climbing out of the app is a link the editor and the build cannot follow.
  it('a library layout given by path is linked by its href, and the title reads as words', async () => {
    const fs = await withLibraryLayout();
    await cli(fs, 'g', 'app', 'web', '--cwd', SHOP);
    const ran = await cli(fs, 'g', 'page', 'getting-started', '--project', 'web', '--layout', 'libs/ui/src/layouts/main.fud', '--cwd', SHOP);
    expect(ran.code).toBe(0);
    expect(firstLine(fs, 'getting-started.fud')).toBe(`<link rel="layout" href="${MAIN}">`);
    expect(fs.at('shop/apps/web/src/routes/getting-started.fud')).toContain('<title>Getting started</title>');
  });

  it('a layout of the app itself given by path stays a path', async () => {
    const fs = await withLibraryLayout();
    await cli(fs, 'g', 'app', 'web', '--cwd', SHOP);
    await cli(fs, 'g', 'page', 'about', '--project', 'web', '--layout', 'apps/web/src/layouts/_layout.fud', '--cwd', SHOP);
    expect(firstLine(fs, 'about.fud')).toBe('<link rel="layout" href="../layouts/_layout.fud">');
  });

  it('a folder of the workspace with no package.json does not stop it (CLI-6)', async () => {
    const fs = await withLibraryLayout();
    await cli(fs, 'g', 'app', 'web', '--cwd', SHOP);
    fs.write(`${SHOP}/apps/loose/fudic.json`, fs.at('shop/apps/web/fudic.json'));
    const ran = await cli(fs, 'g', 'page', 'about', '--project', 'web', '--layout', MAIN, '--cwd', SHOP);
    expect(ran.code).toBe(0);
    expect(firstLine(fs, 'about.fud')).toBe(`<link rel="layout" href="${MAIN}">`);
  });

  // CLI-22: a path is read from where the command runs, and a file that is not there says so.
  it.each(['layouts/main.fud', './src/layouts/main.fud', '@shop/ui/layouts/nope.fud'])(
    '--layout %s, from the workspace root, names no file: FUD0449 says so',
    async (layout) => {
      const fs = await withLibraryLayout();
      await cli(fs, 'g', 'app', 'web', '--cwd', SHOP);
      const { code, out } = await cli(fs, 'g', 'page', 'about', '--project', 'web', '--layout', layout, '--cwd', SHOP);
      expect(code).toBe(1);
      expect(out).toContain(`FUD0449: --layout ${layout}: no such file`);
      expect(fs.paths()).not.toContain('shop/apps/web/src/routes/about.fud');
    },
  );

  it('refuses a library href outside a workspace (FUD0449)', async () => {
    const fs = new MemoryFs({}, ROOT);
    await cli(fs, 'new', 'solo', '--no-install', '--no-git', '--cwd', ROOT);
    const { code, out: err } = await cli(fs, 'g', 'page', 'about', '--layout', MAIN, '--cwd', `${ROOT}/solo`);
    expect(code).toBe(1);
    expect(err).toContain('FUD0449');
  });
});

describe('a library href read off its exports', () => {
  /** The library's `exports` replaced, then a page of `web` asked to render inside `href`. */
  async function pageWith(exports: unknown, href: string): Promise<{ readonly code: number; readonly fs: MemoryFs }> {
    const fs = await withLibraryLayout();
    await cli(fs, 'g', 'app', 'web', '--cwd', SHOP);
    const path = `${SHOP}/libs/ui/package.json`;
    const manifest = JSON.parse(fs.read(path)) as Record<string, unknown>;
    if (exports === undefined) delete manifest['exports'];
    else manifest['exports'] = exports;
    fs.write(path, JSON.stringify(manifest));
    const { code } = await cli(fs, 'g', 'page', 'about', '--project', 'web', '--layout', href, '--cwd', SHOP);
    return { code, fs };
  }

  it('maps every file when there is no exports', async () => {
    expect((await pageWith(undefined, '@shop/ui/src/layouts/main.fud')).code).toBe(0);
  });

  it('maps an exact key, and skips a conditional entry', async () => {
    const exports = { '.': { import: './index.js' }, './main.fud': './src/layouts/main.fud' };
    expect((await pageWith(exports, '@shop/ui/main.fud')).code).toBe(0);
  });

  it('picks the pattern with the longest prefix, in whatever order they are written', async () => {
    const exports = { './layouts/*.fud': './src/layouts/*.fud', './*.fud': './src/components/*/*.fud' };
    expect((await pageWith(exports, MAIN)).code).toBe(0);
  });

  it('maps nothing when exports is not an object', async () => {
    expect((await pageWith('./index.js', MAIN)).code).toBe(1);
  });
});
