/**
 * SDD-89 §3.2, §3.7 and §4.5 — the brand and the open guide from the CLI, through the binary,
 * over a memory disk: what `fudic new` and `new --workspace` write (criteria 2 and 6), `fudic
 * guide list` (criterion 8), `fudic guide eject` with names, with `--all`, by `g guide` and from a
 * list (criteria 9, 10, 12, 14–17), and `fudic add <guide>` (§8.1.5).
 *
 * The projects live in a folder of this package, so that the `@fudic/guide` the CLI installs
 * here is the one their chain reaches: its files are mirrored into the memory disk under the
 * path the package really has, and `eject` reads their bytes from there. The builds of what they
 * write are `new-build.test.ts` and `workspace/e2e.test.ts`.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseArgs } from '../../src/args.js';
import { FUDIC_VERSION } from '../../src/project.js';
import { run, type RunDeps } from '../../src/run.js';
import { dropDependency, withoutDependency } from '../../src/workspace/modules.js';
import { captureStreams, MemoryFs, RecordingRunner } from '../helpers.js';

const posix = (path: string): string => resolve(path).replace(/\\/gu, '/').replace(/^[a-z]:/u, (d) => d.toUpperCase());

/** This package's folder: its `node_modules/@fudic/guide` is what every chain here reaches. */
const CLI = posix(fileURLToPath(new URL('../..', import.meta.url)));
const ROOT = `${CLI}/.sandbox`;
const SHOP = `${ROOT}/shop`;
const SHOP_LINKED = `${SHOP}/node_modules/@shop/brand`;
const INSTALLED = `${CLI}/node_modules/@fudic/guide`;
/** Where the package really is, to read what the copy must be. */
const PACKAGE = posix(dirname(createRequire(import.meta.url).resolve('@fudic/guide/fudic.json')));

/** The files of `@fudic/guide`, relative to it. */
function packageFiles(): readonly string[] {
  return (readdirSync(PACKAGE, { recursive: true, withFileTypes: true }) as { name: string; parentPath: string; isFile(): boolean }[])
    .filter((e) => e.isFile() && !e.parentPath.includes('node_modules'))
    .map((e) => posix(resolve(e.parentPath, e.name)).slice(PACKAGE.length + 1))
    .sort();
}

/**
 * A memory disk with `@fudic/guide` installed beside the CLI, and the workspace's brand library
 * linked under `node_modules/@shop/brand` as pnpm links it: one folder, two spellings.
 */
class Disk extends MemoryFs {
  constructor() {
    super({}, ROOT);
    for (const file of packageFiles()) this.write(`${INSTALLED}/${file}`, readFileSync(`${PACKAGE}/${file}`, 'latin1'));
  }

  #real(path: string): string {
    const p = posix(path);
    return p === SHOP_LINKED || p.startsWith(`${SHOP_LINKED}/`) ? `${SHOP}/libs/brand${p.slice(SHOP_LINKED.length)}` : p;
  }

  override exists(path: string): boolean {
    return super.exists(this.#real(path));
  }

  override read(path: string): string {
    return super.read(this.#real(path));
  }

  override list(dir: string): readonly string[] {
    return super.list(this.#real(dir));
  }

  override isDirectory(path: string): boolean {
    return super.isDirectory(this.#real(path));
  }

  override realPath(path: string): string {
    return this.#real(path);
  }
}

interface Ran {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

async function cli(fs: MemoryFs, argv: readonly string[], extra: Partial<RunDeps> = {}): Promise<Ran> {
  const capture = captureStreams();
  const code = await run([...argv], { readIo: fs, writeIo: fs, runner: new RecordingRunner(), streams: capture.streams, ...extra });
  return { code, out: capture.stdout(), err: capture.stderr() };
}

async function ok(fs: MemoryFs, ...argv: string[]): Promise<Ran> {
  const ran = await cli(fs, argv);
  if (ran.code !== 0) throw new Error(`fudic ${argv.join(' ')} exited ${ran.code}:\n${ran.out}${ran.err}`);
  return ran;
}

const json = (fs: MemoryFs, path: string): Record<string, unknown> => JSON.parse(fs.at(path)) as Record<string, unknown>;
const deps = (fs: MemoryFs, path: string): Record<string, string> => (json(fs, path)['dependencies'] ?? {}) as Record<string, string>;
const under = (fs: MemoryFs, dir: string): string[] => fs.paths().filter((p) => p.startsWith(dir)).map((p) => p.slice(dir.length));
/** What the memory disk holds at `path` (relative to the sandbox), as bytes. */
const bytesAt = (fs: MemoryFs, path: string): Uint8Array =>
  fs.bytes.get(posix(`${ROOT}/${path}`)) ?? new Uint8Array(Buffer.from(fs.at(path), 'utf8'));

/** A standalone app made by `fudic new`. */
async function app(): Promise<MemoryFs> {
  const fs = new Disk();
  await ok(fs, 'new', 'tienda', '--no-install', '--no-git', '--cwd', ROOT);
  return fs;
}

const TIENDA = `${ROOT}/tienda`;

/** A workspace with an app `web`, its brand library linked where pnpm links it. */
async function workspace(...more: string[]): Promise<MemoryFs> {
  const fs = new Disk();
  await ok(fs, 'new', 'shop', '--workspace', '--app', 'web', ...more, '--no-install', '--no-git', '--cwd', ROOT);
  return fs;
}

describe('fudic new <app> writes the brand (criterion 2)', () => {
  it('src/brand/ with the favicon, fonts.css, the font and its licence, and tokens.css, as the template has them', async () => {
    const fs = await app();
    expect(under(fs, 'tienda/src/brand/')).toEqual(['favicon.svg', 'fonts.css', 'fonts/OFL-InterTight.txt', 'fonts/inter-tight-wght-400-600.woff2', 'tokens.css']);
    const template = `${CLI}/templates/brand`;
    expect(bytesAt(fs, 'tienda/src/brand/fonts/inter-tight-wght-400-600.woff2')).toEqual(
      new Uint8Array(readFileSync(`${template}/fonts/inter-tight-wght-400-600.woff2`)),
    );
    expect(fs.at('tienda/src/brand/fonts.css')).toBe(readFileSync(`${template}/fonts.css`, 'utf8'));
    expect(fs.at('tienda/src/brand/fonts.css')).toContain('url(./fonts/inter-tight-wght-400-600.woff2)');
    expect(fs.at('tienda/src/brand/tokens.css')).toBe(readFileSync(`${template}/tokens.css`, 'utf8'));
  });

  it("tokens.css names only tokens of the guide, each with the guide's value: a new app looks as the guide does (CLI-41)", () => {
    const declarations = (css: string): Map<string, string> =>
      new Map([...css.replace(/\/\*[\s\S]*?\*\//gu, '').matchAll(/(--guide-[a-z0-9-]+):\s*([^;]+);/gu)].map((m) => [m[1]!, m[2]!.trim()]));
    const brand = declarations(readFileSync(`${CLI}/templates/brand/tokens.css`, 'utf8'));
    const guide = declarations(readFileSync(`${CLI}/../guide/tokens.css`, 'utf8'));
    expect(brand.size).toBeGreaterThan(0);
    for (const [name, value] of brand) expect(guide.get(name), name).toBe(value);
    for (const name of ['--guide-accent', '--guide-font-sans', '--guide-radius-md']) expect(brand.has(name), name).toBe(true);
  });

  it('the layout links them by relative paths and carries fudic:css?inline', async () => {
    const fs = await app();
    const layout = fs.at('tienda/src/layouts/_layout.fud');
    expect(layout).toContain('<link rel="icon" href="../brand/favicon.svg">');
    expect(layout).toContain(
      '<link\n      rel="preload"\n      href="../brand/fonts/inter-tight-wght-400-600.woff2"\n      as="font"\n      type="font/woff2"\n      crossorigin>',
    );
    expect(layout).toContain('<link rel="stylesheet" href="../brand/fonts.css">');
    expect(layout).toContain('<link rel="stylesheet" href="fudic:css?inline">');
    expect(layout).toContain('<link rel="stylesheet" href="../brand/tokens.css">');
    expect(layout.indexOf('fonts.css')).toBeLessThan(layout.indexOf('tokens.css'));
    expect(layout.indexOf('tokens.css')).toBeLessThan(layout.indexOf('fudic:css?inline'));
    expect(layout.indexOf('fudic:css?inline')).toBeLessThan(layout.indexOf('@RenderHead()'));
  });

  it('depends on @fudic/guide and names no guide of its own', async () => {
    const fs = await app();
    expect(deps(fs, 'tienda/package.json')).toMatchObject({ '@fudic/guide': FUDIC_VERSION });
    expect(json(fs, 'tienda/fudic.json')).not.toHaveProperty('guide');
    expect(under(fs, 'tienda/src/guide/')).toEqual([]);
  });
});

describe('fudic new --workspace writes the brand as a library (criterion 6)', () => {
  it('libs/brand: its exports, @fudic/guide, guide.pieces with an empty folder kept in git', async () => {
    const fs = await workspace();
    expect(under(fs, 'shop/libs/brand/')).toEqual([
      'README.md',
      'fudic.json',
      'package.json',
      'src/favicon.svg',
      'src/fonts.css',
      'src/fonts/OFL-InterTight.txt',
      'src/fonts/inter-tight-wght-400-600.woff2',
      'src/guide/.gitkeep',
      'src/tokens.css',
    ]);
    const manifest = json(fs, 'shop/libs/brand/package.json');
    expect(manifest).toMatchObject({ name: '@shop/brand', dependencies: { '@fudic/guide': FUDIC_VERSION } });
    expect(manifest['exports']).toMatchObject({ './favicon.svg': './src/favicon.svg', './fonts.css': './src/fonts.css', './fonts/*': './src/fonts/*', './tokens.css': './src/tokens.css' });
    expect(json(fs, 'shop/libs/brand/fudic.json')).toEqual({ kind: 'lib', guide: { pieces: 'src/guide' } });
  });

  it('the app depends on @fudic/guide and the brand, and its layout links the brand by package name', async () => {
    const fs = await workspace();
    expect(deps(fs, 'shop/apps/web/package.json')).toMatchObject({ '@fudic/guide': FUDIC_VERSION, '@shop/brand': 'workspace:*' });
    const layout = fs.at('shop/apps/web/src/layouts/_layout.fud');
    expect(layout).toContain('<link rel="icon" href="@@shop/brand/favicon.svg">');
    expect(layout).toContain('href="@@shop/brand/fonts/inter-tight-wght-400-600.woff2"');
    expect(layout).toContain('<link rel="stylesheet" href="@@shop/brand/fonts.css">');
    expect(layout).toContain('<link rel="stylesheet" href="@@shop/brand/tokens.css">');
    expect(layout).toContain('fudic:css?inline');
    expect(under(fs, 'shop/apps/web/src/brand/')).toEqual([]);
  });

  it('a library made with it, and an app and a library made later, depend on the brand too', async () => {
    const fs = await workspace('--lib', 'ui');
    expect(deps(fs, 'shop/libs/ui/package.json')).toMatchObject({ '@fudic/guide': FUDIC_VERSION, '@shop/brand': 'workspace:*' });
    await ok(fs, 'g', 'app', 'admin', '--cwd', SHOP);
    await ok(fs, 'g', 'lib', 'kit', '--cwd', SHOP);
    expect(deps(fs, 'shop/apps/admin/package.json')).toMatchObject({ '@shop/brand': 'workspace:*' });
    expect(deps(fs, 'shop/libs/kit/package.json')).toMatchObject({ '@shop/brand': 'workspace:*' });
    expect(fs.at('shop/apps/admin/src/layouts/_layout.fud')).toContain('@@shop/brand/favicon.svg');
  });
});

describe('fudic guide list (criterion 8)', () => {
  it('every file of @fudic/guide, in the order of guide.css, then guide.css, then the icons; what it paints and where from', async () => {
    const fs = await app();
    const { out } = await ok(fs, 'guide', 'list', '--cwd', TIENDA);
    const lines = out.trimEnd().split('\n');
    expect(lines[0]).toMatch(/^piece\s+paints\s+from$/u);
    const rows = lines.slice(1).map((line) => line.split(/\s{2,}/u));
    expect(rows.slice(0, 3).map((r) => r[0])).toEqual(['tokens', 'document', 'base']);
    const icons = rows.findIndex((r) => r[0]!.startsWith('icons/'));
    expect(rows[icons - 1]![0]).toBe('guide');
    expect(rows.slice(icons).map((r) => r[0])).toEqual(expect.arrayContaining(['icons/arrow', 'icons/close']));
    expect(rows.every((r) => r.at(-1) === '@fudic/guide')).toBe(true);
    expect(rows.find((r) => r[0] === 'input')![1]).toContain('input');
    expect(rows.find((r) => r[0] === 'tokens')![1]).toContain(':root');
    expect(rows.find((r) => r[0] === 'base')![1]).toContain('*');
  });

  it('--json: the same list as { name, paints, from }', async () => {
    const fs = await app();
    const text = (await ok(fs, 'guide', 'list', '--cwd', TIENDA)).out;
    const list = JSON.parse((await ok(fs, 'guide', 'list', '--json', '--cwd', TIENDA)).out) as { name: string; paints: string[]; from: string }[];
    expect(list.map((e) => e.name)).toEqual(text.trimEnd().split('\n').slice(1).map((l) => l.split(/\s+/u)[0]));
    expect(list.find((e) => e.name === 'select')).toEqual({ name: 'select', paints: expect.arrayContaining(['select']), from: '@fudic/guide' });
  });

  it('an extracted file says where it lives; outside a project, an error', async () => {
    const fs = await app();
    await ok(fs, 'guide', 'eject', 'input', '--cwd', TIENDA);
    const list = JSON.parse((await ok(fs, 'guide', 'list', '--json', '--cwd', TIENDA)).out) as { name: string; from: string }[];
    expect(list.find((e) => e.name === 'input')!.from).toBe('src/guide/input.css');
    expect((await cli(new Disk(), ['guide', 'list', '--cwd', '/nowhere'])).code).toBe(1);
  });

  it('a project whose chain holds no guide lists nothing', async () => {
    const fs = new Disk();
    fs.write(`${ROOT}/solo/fudic.json`, JSON.stringify({ id: 'solo', kind: 'app' }));
    fs.write(`${ROOT}/solo/package.json`, JSON.stringify({ name: 'solo' }));
    expect((await ok(fs, 'guide', 'list', '--json', '--cwd', `${ROOT}/solo`)).out.trim()).toBe('[]');
  });
});

describe('fudic guide eject <names> (criteria 9, 10, 12)', () => {
  it('criterion 9: copies input.css and tokens.css into src/guide and names the folder in fudic.json', async () => {
    const fs = await app();
    const before = fs.at('tienda/package.json');
    const { out } = await ok(fs, 'guide', 'eject', 'input', 'tokens', '--cwd', TIENDA);
    expect(under(fs, 'tienda/src/guide/')).toEqual(['input.css', 'tokens.css']);
    expect(fs.at('tienda/src/guide/input.css')).toBe(readFileSync(`${PACKAGE}/input.css`, 'utf8'));
    expect(fs.at('tienda/src/guide/tokens.css')).toBe(readFileSync(`${PACKAGE}/tokens.css`, 'utf8'));
    expect(json(fs, 'tienda/fudic.json')).toMatchObject({ guide: { pieces: 'src/guide' } });
    expect(fs.at('tienda/package.json')).toBe(before);
    expect(out).toContain('Extracted input, tokens into');
  });

  it("an app whose pnpm-workspace.yaml only keeps its settings extracts into itself, and its layouts keep the brand (CLI-44)", async () => {
    const fs = await app();
    fs.write(`${TIENDA}/pnpm-workspace.yaml`, "overrides:\n  '@fudic/guide': 'link:../guide'\n");
    await ok(fs, 'guide', 'eject', 'button', '--cwd', TIENDA);
    expect(under(fs, 'tienda/src/guide/')).toEqual(['button.css']);
    await ok(fs, 'g', 'layout', 'other', '--cwd', TIENDA);
    expect(fs.at('tienda/src/layouts/other.fud')).toContain('<link rel="stylesheet" href="../brand/tokens.css">');
  });

  it('a workspace that declares its packages and no brand library still asks for --project (FUD1594)', async () => {
    const fs = await app();
    fs.write(`${TIENDA}/pnpm-workspace.yaml`, "packages:\n  - 'apps/*'\n");
    const ran = await cli(fs, ['guide', 'eject', 'button', '--cwd', TIENDA]);
    expect(ran.code).toBe(1);
    expect(ran.err + ran.out).toContain('FUD1594');
  });

  it('criterion 10: select travels with the icon its url() names', async () => {
    const fs = await app();
    await ok(fs, 'guide', 'eject', 'select', '--cwd', TIENDA);
    expect(under(fs, 'tienda/src/guide/')).toEqual(['icons/arrow.svg', 'select.css']);
    expect(fs.at('tienda/src/guide/icons/arrow.svg')).toBe(readFileSync(`${PACKAGE}/icons/arrow.svg`, 'utf8'));
  });

  it('an icon by its name: that file and no other, and the list says where it comes from now', async () => {
    const fs = await app();
    const before = (await ok(fs, 'guide', 'list', '--cwd', TIENDA)).out;
    expect(before).toMatch(/^icons\/arrow +an icon +@fudic\/guide$/mu);
    expect(before).toMatch(/^icons\/close +an icon +@fudic\/guide$/mu);
    await ok(fs, 'guide', 'eject', 'icons/close', '--cwd', TIENDA);
    expect(under(fs, 'tienda/src/guide/')).toEqual(['icons/close.svg']);
    expect(fs.at('tienda/src/guide/icons/close.svg')).toBe(readFileSync(`${PACKAGE}/icons/close.svg`, 'utf8'));
    const after = (await ok(fs, 'guide', 'list', '--cwd', TIENDA)).out;
    expect(after).toMatch(/^icons\/close +an icon +src\/guide\/icons\/close\.svg$/mu);
    expect(after).toMatch(/^icons\/arrow +an icon +@fudic\/guide$/mu);
  });

  it('a piece and the icon it brings, asked for together, are copied once each', async () => {
    const fs = await app();
    await ok(fs, 'guide', 'eject', 'select', 'icons/arrow', '--cwd', TIENDA);
    expect(under(fs, 'tienda/src/guide/')).toEqual(['icons/arrow.svg', 'select.css']);
  });

  it('criterion 12: guide is guide.css, the list of pieces; a second eject keeps the folder fudic.json names', async () => {
    const fs = await app();
    await ok(fs, 'guide', 'eject', 'guide', '--cwd', TIENDA);
    expect(fs.at('tienda/src/guide/guide.css')).toBe(readFileSync(`${PACKAGE}/guide.css`, 'utf8'));
    const config = fs.at('tienda/fudic.json');
    await ok(fs, 'guide', 'eject', 'base', '--cwd', TIENDA);
    expect(fs.at('tienda/fudic.json')).toBe(config);
    expect(under(fs, 'tienda/src/guide/')).toEqual(['base.css', 'guide.css']);
  });

  it('into the folder fudic.json already names', async () => {
    const fs = await app();
    fs.write(`${TIENDA}/fudic.json`, JSON.stringify({ ...json(fs, 'tienda/fudic.json'), guide: { pieces: 'styles/mine' } }));
    fs.write(`${TIENDA}/styles/mine/.gitkeep`, '');
    await ok(fs, 'guide', 'eject', 'button', '--cwd', TIENDA);
    expect(fs.paths()).toContain('tienda/styles/mine/button.css');
  });

  it('--dry-run says what it would copy, and copies nothing', async () => {
    const fs = await app();
    const before = fs.paths();
    const { out } = await ok(fs, 'guide', 'eject', 'select', '--dry-run', '--cwd', TIENDA);
    expect(out).toContain('src/guide/select.css');
    expect(out).toContain('src/guide/icons/arrow.svg');
    expect(fs.paths()).toEqual(before);
  });
});

describe('what eject refuses (criterion 15)', () => {
  it('a name the guide does not have: FUD1593 with the names it has, and nothing copied', async () => {
    const fs = await app();
    const before = fs.paths();
    const ran = await cli(fs, ['guide', 'eject', 'input', 'nope', '--cwd', TIENDA]);
    expect(ran.code).toBe(1);
    expect(`${ran.out}${ran.err}`).toContain('FUD1593');
    expect(`${ran.out}${ran.err}`).toContain('the style guide has no "nope"; it has: tokens, document, base');
    expect(fs.paths()).toEqual(before);
  });

  it('a file already extracted: 1 and nothing written; --force overwrites it', async () => {
    const fs = await app();
    await ok(fs, 'guide', 'eject', 'input', '--cwd', TIENDA);
    fs.write(`${TIENDA}/src/guide/input.css`, 'mine');
    const again = await cli(fs, ['guide', 'eject', 'input', '--cwd', TIENDA]);
    expect(again.code).toBe(1);
    expect(fs.at('tienda/src/guide/input.css')).toBe('mine');
    await ok(fs, 'guide', 'eject', 'input', '--force', '--cwd', TIENDA);
    expect(fs.at('tienda/src/guide/input.css')).toBe(readFileSync(`${PACKAGE}/input.css`, 'utf8'));
  });

  it('a project with a whole guide of its own (guide.sheet): FUD1444', async () => {
    const fs = await app();
    fs.write(`${TIENDA}/fudic.json`, JSON.stringify({ ...json(fs, 'tienda/fudic.json'), guide: { sheet: 'g.css' } }));
    fs.write(`${TIENDA}/g.css`, '');
    const ran = await cli(fs, ['guide', 'eject', 'input', '--cwd', TIENDA]);
    expect(ran.code).toBe(1);
    expect(`${ran.out}${ran.err}`).toContain('FUD1444');
  });

  it('outside any project: an error, nothing copied', async () => {
    const ran = await cli(new Disk(), ['guide', 'eject', 'input', '--cwd', '/nowhere']);
    expect(ran.code).toBe(1);
  });
});

describe('fudic guide eject with no names (criterion 16)', () => {
  it('in a terminal: the list, numbered, the extracted ones marked; picking input is eject input', async () => {
    const fs = await app();
    await ok(fs, 'guide', 'eject', 'tokens', '--cwd', TIENDA);
    const asked: string[] = [];
    const ran = await cli(fs, ['guide', 'eject', '--cwd', TIENDA], {
      ask: async (question) => {
        asked.push(question);
        return 'input';
      },
    });
    expect(ran.code).toBe(0);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatch(/ {2}1 {2}tokens .*\(extracted\)/u);
    expect(asked[0]).not.toMatch(/document.*\(extracted\)/u);
    expect(under(fs, 'tienda/src/guide/')).toEqual(['input.css', 'tokens.css']);
  });

  it('by number, several at once', async () => {
    const fs = await app();
    const ran = await cli(fs, ['guide', 'eject', '--cwd', TIENDA], { ask: async () => '2, 3' });
    expect(ran.code).toBe(0);
    expect(under(fs, 'tienda/src/guide/')).toEqual(['base.css', 'document.css']);
  });

  it('picking none leaves with 0 and writes nothing', async () => {
    const fs = await app();
    const before = fs.paths();
    expect((await cli(fs, ['guide', 'eject', '--cwd', TIENDA], { ask: async () => '  ' })).code).toBe(0);
    expect(fs.paths()).toEqual(before);
  });

  it('with no terminal: FUD1595, and nothing written', async () => {
    const fs = await app();
    const before = fs.paths();
    const ran = await cli(fs, ['guide', 'eject', '--cwd', TIENDA], { ask: async () => null });
    expect(ran.code).toBe(1);
    expect(ran.err).toContain('FUD1595');
    expect(fs.paths()).toEqual(before);
  });

  it('with no project to list: the error, and nothing asked', async () => {
    let asked = false;
    const ran = await cli(new Disk(), ['guide', 'eject', '--cwd', '/nowhere'], {
      ask: async () => {
        asked = true;
        return 'input';
      },
    });
    expect(ran.code).toBe(1);
    expect(asked).toBe(false);
  });
});

describe('fudic guide eject --all and fudic g guide (criterion 17)', () => {
  for (const argv of [['guide', 'eject', '--all'], ['g', 'guide']]) {
    it(`${argv.join(' ')}: every file of the guide, its icon, package.json untouched`, async () => {
      const fs = await app();
      const before = fs.at('tienda/package.json');
      await ok(fs, ...argv, '--cwd', TIENDA);
      const css = packageFiles().filter((f) => f.endsWith('.css') && !f.includes('/'));
      expect(under(fs, 'tienda/src/guide/').filter((f) => f.endsWith('.css')).sort()).toEqual(css);
      expect(fs.paths()).toContain('tienda/src/guide/icons/arrow.svg');
      for (const file of css) expect(fs.at(`tienda/src/guide/${file}`), file).toBe(readFileSync(`${PACKAGE}/${file}`, 'utf8'));
      expect(fs.at('tienda/package.json')).toBe(before);
      expect(deps(fs, 'tienda/package.json')).toHaveProperty('@fudic/guide');
    });
  }

  it('g guide takes no name, and --all no names either', () => {
    expect(parseArgs(['g', 'guide'])).toMatchObject({ kind: 'guide-eject', names: [], opts: { all: true } });
    expect(parseArgs(['g', 'guide', 'brand'])).toMatchObject({ kind: 'error', error: { code: 'FUD0448' } });
  });
});

describe('in a workspace (criterion 14)', () => {
  it('eject goes to libs/brand, the library that declares guide.pieces; the app\'s package.json is untouched', async () => {
    const fs = await workspace();
    const web = `${SHOP}/apps/web`;
    await ok(fs, 'guide', 'eject', 'input', '--cwd', web);
    expect(under(fs, 'shop/libs/brand/src/guide/')).toEqual(['.gitkeep', 'input.css']);
    expect(under(fs, 'shop/apps/web/src/guide/')).toEqual([]);
  });

  it('--project web extracts into the app, which names its folder; the app\'s piece wins over the library\'s', async () => {
    const fs = await workspace();
    await ok(fs, 'guide', 'eject', 'input', '--cwd', SHOP);
    await ok(fs, 'guide', 'eject', 'input', '--project', 'web', '--cwd', SHOP);
    expect(under(fs, 'shop/apps/web/src/guide/')).toEqual(['input.css']);
    expect(json(fs, 'shop/apps/web/fudic.json')).toMatchObject({ guide: { pieces: 'src/guide' } });
    const list = JSON.parse((await ok(fs, 'guide', 'list', '--json', '--project', 'web', '--cwd', SHOP)).out) as { name: string; from: string }[];
    expect(list.find((e) => e.name === 'input')!.from).toBe('src/guide/input.css');
  });

  it('what the library extracted is what the app lists, and what eject copies into the app', async () => {
    const fs = await workspace();
    await ok(fs, 'guide', 'eject', 'button', '--cwd', SHOP);
    fs.write(`${SHOP}/libs/brand/src/guide/button.css`, ':where(button) { padding: 9px; }');
    const list = JSON.parse((await ok(fs, 'guide', 'list', '--json', '--project', 'web', '--cwd', SHOP)).out) as { name: string; from: string }[];
    expect(list.find((e) => e.name === 'button')!.from).toBe('@shop/brand');
    await ok(fs, 'guide', 'eject', 'button', '--project', 'web', '--cwd', SHOP);
    expect(fs.at('shop/apps/web/src/guide/button.css')).toBe(':where(button) { padding: 9px; }');
  });

  it('a workspace with no library that declares guide.pieces and no --project: FUD1594', async () => {
    const fs = await workspace();
    fs.write(`${SHOP}/libs/brand/fudic.json`, JSON.stringify({ kind: 'lib' }));
    const ran = await cli(fs, ['guide', 'eject', 'input', '--cwd', SHOP]);
    expect(ran.code).toBe(1);
    expect(`${ran.out}${ran.err}`).toContain('FUD1594');
    expect(`${ran.out}${ran.err}`).toContain('--project');
    // Asked from a list, the same.
    const listed = await cli(fs, ['guide', 'eject', '--cwd', SHOP], { ask: async () => 'input' });
    expect(listed.code).toBe(1);
    expect(listed.err).toContain('FUD1594');
  });
});

describe('the edges of list and eject', () => {
  it('a pieces folder that is not there yet still lists the guide, and eject creates it', async () => {
    const fs = await app();
    fs.write(`${TIENDA}/fudic.json`, JSON.stringify({ ...json(fs, 'tienda/fudic.json'), guide: { pieces: 'src/guide' } }));
    const list = JSON.parse((await ok(fs, 'guide', 'list', '--json', '--cwd', TIENDA)).out) as { name: string }[];
    expect(list.map((e) => e.name)).toContain('input');
    await ok(fs, 'guide', 'eject', 'input', '--cwd', TIENDA);
    expect(fs.paths()).toContain('tienda/src/guide/input.css');
  });

  it('an @import of guide.css that names no file of the guide is no entry', async () => {
    const fs = await app();
    fs.write(`${INSTALLED}/guide.css`, `@import "./missing.css";\n${fs.read(`${INSTALLED}/guide.css`)}`);
    const list = JSON.parse((await ok(fs, 'guide', 'list', '--json', '--cwd', TIENDA)).out) as { name: string }[];
    expect(list.map((e) => e.name)).not.toContain('missing');
  });

  it('a url() to a file that is not there travels with nothing', async () => {
    const fs = await app();
    fs.write(`${INSTALLED}/select.css`, ':where(select) { background: url(./icons/gone.svg?v=1); }');
    await ok(fs, 'guide', 'eject', 'select', '--cwd', TIENDA);
    expect(under(fs, 'tienda/src/guide/')).toEqual(['select.css']);
  });

  it('a library with no name is listed by its folder', async () => {
    const fs = await workspace();
    await ok(fs, 'guide', 'eject', 'button', '--cwd', SHOP);
    fs.write(`${SHOP}/libs/brand/package.json`, JSON.stringify({ version: '0.0.0', dependencies: { '@fudic/guide': FUDIC_VERSION } }));
    const list = JSON.parse((await ok(fs, 'guide', 'list', '--json', '--project', 'web', '--cwd', SHOP)).out) as { name: string; from: string }[];
    expect(list.find((e) => e.name === 'button')!.from).toBe(`${SHOP}/libs/brand`);
  });

  it('eject in a project whose chain holds no guide: FUD1593, the guide has nothing', async () => {
    const fs = new Disk();
    fs.write(`${ROOT}/solo/fudic.json`, JSON.stringify({ id: 'solo', kind: 'app' }));
    fs.write(`${ROOT}/solo/package.json`, JSON.stringify({ name: 'solo' }));
    const ran = await cli(fs, ['guide', 'eject', 'input', '--cwd', `${ROOT}/solo`]);
    expect(ran.code).toBe(1);
    expect(`${ran.out}${ran.err}`).toContain('FUD1593');
  });

  it('a layout made later in an app links its src/brand, and none once the brand is gone', async () => {
    const fs = await app();
    await ok(fs, 'g', 'layout', 'other', '--cwd', TIENDA);
    expect(fs.at('tienda/src/layouts/other.fud')).toContain('<link rel="icon" href="../brand/favicon.svg">');
    fs.remove(`${TIENDA}/src/brand/favicon.svg`);
    await ok(fs, 'g', 'layout', 'bare', '--cwd', TIENDA);
    const bare = fs.at('tienda/src/layouts/bare.fud');
    expect(bare).not.toContain('brand');
    expect(bare).toContain('fudic:css?inline');
  });

  it('a layout made later links no brand when the brand library has no name or no package.json', async () => {
    const fs = await workspace();
    fs.write(`${SHOP}/libs/brand/package.json`, JSON.stringify({ version: '0.0.0' }));
    await ok(fs, 'g', 'layout', 'plain', '--project', 'web', '--cwd', SHOP);
    const plain = fs.at('shop/apps/web/src/layouts/plain.fud');
    expect(plain).not.toContain('@@');
    expect(plain).toContain('fudic:css?inline');
    fs.write(`${SHOP}/libs/brand/package.json`, JSON.stringify({ name: '', version: '0.0.0' }));
    await ok(fs, 'g', 'layout', 'empty', '--project', 'web', '--cwd', SHOP);
    fs.write(`${SHOP}/libs/brand/package.json`, JSON.stringify({ name: 7 }));
    await ok(fs, 'g', 'layout', 'blank', '--project', 'web', '--cwd', SHOP);
    expect(fs.at('shop/apps/web/src/layouts/blank.fud')).not.toContain('@@');
    fs.remove(`${SHOP}/libs/brand/package.json`);
    await ok(fs, 'g', 'layout', 'bare', '--project', 'web', '--cwd', SHOP);
    expect(fs.at('shop/apps/web/src/layouts/bare.fud')).not.toContain('@@');
    // A workspace made before SDD-89: no library declares guide.pieces.
    fs.write(`${SHOP}/libs/brand/fudic.json`, JSON.stringify({ kind: 'lib' }));
    await ok(fs, 'g', 'layout', 'older', '--project', 'web', '--cwd', SHOP);
    expect(fs.at('shop/apps/web/src/layouts/older.fud')).not.toContain('@@');
  });
});

describe('fudic guide: its arguments', () => {
  it('list takes no name and eject takes --project and --all; anything else is FUD0448', () => {
    expect(parseArgs(['guide', 'list'])).toMatchObject({ kind: 'guide-list' });
    expect(parseArgs(['guide', 'list', 'x'])).toMatchObject({ kind: 'error' });
    expect(parseArgs(['guide', 'eject', 'a', 'b', '--project', 'web'])).toMatchObject({
      kind: 'guide-eject',
      names: ['a', 'b'],
      opts: { project: 'web', all: false },
    });
    expect(parseArgs(['guide', 'eject', '--zz'])).toMatchObject({ kind: 'error', error: { code: 'FUD0448' } });
    expect(parseArgs(['guide', 'list', '--zz'])).toMatchObject({ kind: 'error', error: { code: 'FUD0448' } });
    expect(parseArgs(['guide'])).toMatchObject({ kind: 'error' });
    expect(parseArgs(['guide', 'other'])).toMatchObject({ kind: 'error' });
  });

  it('show is fudic dev pointing at /_guide, with --project and --port (CLI-43)', () => {
    expect(parseArgs(['guide', 'show'])).toMatchObject({ kind: 'serve', serve: 'dev', page: '_guide', opts: { port: 5173 } });
    expect(parseArgs(['guide', 'show', '--project', 'web', '--port', '5200'])).toMatchObject({
      kind: 'serve',
      page: '_guide',
      opts: { project: 'web', port: 5200 },
    });
    expect(parseArgs(['guide', 'show', 'x'])).toMatchObject({ kind: 'error' });
    expect(parseArgs(['guide', 'show', '--all'])).toMatchObject({ kind: 'error', error: { code: 'FUD0448' } });
    expect(parseArgs(['guide', 'show', '--port', 'many'])).toMatchObject({ kind: 'error' });
  });

  it('has its own help, and is in the general one', async () => {
    const help = await cli(new Disk(), ['guide', '--help']);
    expect(help.code).toBe(0);
    expect(help.out).toContain('eject');
    expect(help.out).toContain('list');
    expect(help.out).toContain('fudic guide show');
    expect(help.out).toContain('/_guide');
    expect((await cli(new Disk(), ['--help'])).out).toMatch(/\bguide\b/u);
  });
});

describe('g lib --styles-only', () => {
  it('is an unknown flag, and says the guide is its own command', () => {
    expect(parseArgs(['g', 'lib', 'guia', '--styles-only'])).toMatchObject({
      kind: 'error',
      error: { code: 'FUD0448', message: 'unknown flag --styles-only' },
    });
  });
});

describe('fudic add <guide> (§8.1.5)', () => {
  it('a library with a whole guide of its own replaces @fudic/guide; one that is no guide leaves it', async () => {
    const fs = await workspace('--lib', 'ui');
    fs.write(`${SHOP}/libs/look/package.json`, JSON.stringify({ name: '@shop/look', version: '0.0.0' }));
    fs.write(`${SHOP}/libs/look/fudic.json`, JSON.stringify({ kind: 'lib', guide: { sheet: 'guide.css' } }));
    fs.write(`${SHOP}/libs/look/guide.css`, '');
    const { out } = await ok(fs, 'add', 'look', '--project', 'web', '--cwd', SHOP);
    expect(deps(fs, 'shop/apps/web/package.json')).toMatchObject({ '@shop/look': 'workspace:*' });
    expect(deps(fs, 'shop/apps/web/package.json')).not.toHaveProperty('@fudic/guide');
    expect(out).toContain('no longer @fudic/guide');

    const other = await workspace('--lib', 'ui');
    const plain = await ok(other, 'add', 'ui', '--project', 'web', '--cwd', SHOP);
    expect(deps(other, 'shop/apps/web/package.json')).toMatchObject({ '@shop/ui': 'workspace:*', '@fudic/guide': FUDIC_VERSION });
    expect(plain.out).not.toContain('no longer');
  });
});

describe('taking @fudic/guide out of a package.json', () => {
  const pkg = (dependencies: Record<string, string> | undefined): string =>
    `${JSON.stringify({ name: 'x', ...(dependencies === undefined ? {} : { dependencies }), devDependencies: { '@fudic/guide': '1' } }, null, 2)}\n`;
  const without = (dependencies: Record<string, string> | undefined): unknown => {
    const text = withoutDependency(pkg(dependencies), '@fudic/guide');
    return text === undefined ? undefined : JSON.parse(text);
  };

  it('in the middle, last, or alone: the line goes, and the comma that joined it', () => {
    expect(without({ a: '1', '@fudic/guide': '1', b: '1' })).toMatchObject({ dependencies: { a: '1', b: '1' } });
    expect(without({ a: '1', '@fudic/guide': '1' })).toMatchObject({ dependencies: { a: '1' } });
    expect(without({ '@fudic/guide': '1' })).toMatchObject({ dependencies: {} });
    expect(withoutDependency(pkg({ a: '1', '@fudic/guide': '1', b: '1' }), '@fudic/guide')).toBe(pkg({ a: '1', b: '1' }));
  });

  it('nothing to do with no dependencies, or none of it: a devDependency is not one', () => {
    expect(without(undefined)).toBeUndefined();
    expect(without({ a: '1' })).toBeUndefined();
  });

  it('a project with no package.json has nothing to drop', () => {
    const fs = new MemoryFs({}, '/p');
    expect(dropDependency({ path: '/p', dir: '.' } as Parameters<typeof dropDependency>[0], '@fudic/guide', fs)).toBeUndefined();
  });
});
