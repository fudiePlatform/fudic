/**
 * The binary as a shell over the plan API — acceptance criteria §6.9 (`--dry-run` exact),
 * §6.12 (`--json` clean) and §6.13 (no interactivity), plus argv parsing.
 */

import { describe, expect, it } from 'vitest';
import { run, type RunDeps } from '../src/run.js';
import { parseArgs } from '../src/args.js';
import { commandHelp } from '../src/help/commands.js';
import { captureStreams, MemoryFs, projectFs, RecordingRunner } from './helpers.js';

const CWD = '/project';

const LAYOUT = `<!DOCTYPE html>
<html lang="en">
  <head>
    @RenderHead()
  </head>
  <body>
    @RenderSection(nav)
    <main>@RenderBody()</main>
  </body>
</html>
`;

function deps(
  fs: MemoryFs,
  statuses: Readonly<Record<string, number | null>> = {},
): RunDeps & { capture: ReturnType<typeof captureStreams>; runner: RecordingRunner } {
  const capture = captureStreams();
  const runner = new RecordingRunner(statuses);
  return { readIo: fs, writeIo: fs, runner, streams: capture.streams, capture };
}

describe('run()', () => {
  it('exits 1 when a command of the plan fails, after listing what was written', async () => {
    const fs = new MemoryFs({}, CWD);
    const d = deps(fs, { pnpm: 1 });

    expect(await run(['new', 'demo', '--cwd', CWD], d)).toBe(1);

    // The files are reported as created, because they were: a failing install does not
    // unwrite them. The failure comes after, so both facts reach the user.
    expect(d.capture.stdout()).toContain('create  demo/package.json');
    expect(d.capture.stdout()).toContain('error FUD0451');
    expect(d.capture.stdout()).toContain('`pnpm install` exited with code 1');
  });

  it('--dry-run lists exactly what the real run writes, and writes nothing (§6.9)', async () => {
    const argv = ['g', 'component', 'app-card', '--cwd', CWD];

    const dry = projectFs({}, CWD);
    const dryDeps = deps(dry);
    expect(await run([...argv, '--dry-run'], dryDeps)).toBe(0);
    expect(dry.paths()).toEqual(['fudic.json']); // nothing beyond what was already there
    expect(dryDeps.capture.stdout()).toContain('src/components/app-card/app-card.fud');

    const real = projectFs({}, CWD);
    const realDeps = deps(real);
    expect(await run(argv, realDeps)).toBe(0);
    expect(real.paths()).toEqual([
      'fudic.json',
      'src/components/app-card/app-card.fixture.ts',
      'src/components/app-card/app-card.fud',
      'src/components/app-card/app-card.fudspec',
      'src/components/app-card/app-card.test.ts',
    ]);

    const listed = dryDeps.capture
      .stdout()
      .split('\n')
      .filter((line) => line.startsWith('  create') || line.startsWith('  modify'))
      .map((line) => line.trim())
      .sort();
    const written = real
      .paths()
      .filter((path) => path !== 'fudic.json')
      .map((path) => `create  ${path}`);
    expect(listed).toEqual(written);
  });

  it('--dry-run shows a modification as a diff (§6.9)', async () => {
    const fs = projectFs(
      { 'src/components/app-card.fud': '<app-card>\n  <template shadowrootmode="open"></template>\n</app-card>\n' },
      CWD,
    );
    const d = deps(fs);
    const code = await run(
      ['g', 'component', 'app-icon', '--cwd', CWD, '--in', 'src/components/app-card.fud', '--dry-run'],
      d,
    );
    expect(code).toBe(0);
    expect(d.capture.stdout()).toContain('+<link rel="component" href="./app-icon/app-icon.fud">');
    expect(fs.at('src/components/app-card.fud')).not.toContain('app-icon');
  });

  it('--force --dry-run over files that would stay the same lists no change (CLI-17)', async () => {
    const fs = projectFs({ 'src/layouts/_layout.fud': LAYOUT }, CWD);
    expect(await run(['g', 'page', 'about', '--cwd', CWD], deps(fs))).toBe(0);
    const d = deps(fs);
    expect(await run(['g', 'page', 'about', '--cwd', CWD, '--force', '--dry-run'], d)).toBe(0);
    expect(d.capture.stdout()).not.toContain('modify');
    expect(d.capture.stdout()).not.toContain('@@');
  });

  it('--json puts JSON and only JSON on stdout (§6.12)', async () => {
    const fs = projectFs({}, CWD);
    const d = deps(fs);
    expect(await run(['g', 'component', 'app-card', '--cwd', CWD, '--json', '--dry-run'], d)).toBe(0);

    const parsed = JSON.parse(d.capture.stdout()) as { changes: { path: string }[] };
    expect(parsed.changes.map((change) => change.path)).toEqual([
      'src/components/app-card/app-card.fud',
      'src/components/app-card/app-card.test.ts',
      'src/components/app-card/app-card.fudspec',
      'src/components/app-card/app-card.fixture.ts',
    ]);
    expect(d.capture.stderr()).toContain('dry run');
  });

  it('a usage error exits 1 with its line and the way on, writing nothing (§6.13, BUG-50 §4.1)', async () => {
    const fs = new MemoryFs({}, CWD);
    const d = deps(fs);
    expect(await run(['g'], d)).toBe(1);
    expect(d.capture.stderr()).toContain('fudic generate needs to know what to generate');
    expect(d.capture.stderr()).toContain('"fudic generate --help" for more.');
    // Never the whole help after an error: it buries the one line that says what went wrong.
    expect(d.capture.stderr()).not.toContain('Usage: fudic');
    expect(d.capture.stdout()).toBe('');
    expect(fs.paths()).toEqual([]);

    expect(await run(['frobnicate'], deps(fs))).toBe(1);
    expect(await run([], deps(fs))).toBe(0); // no args: usage on stdout, success
  });

  it('an unknown flag is an error, never a silent no-op', async () => {
    const fs = new MemoryFs({}, CWD);
    const d = deps(fs);
    expect(await run(['g', 'component', 'app-card', '--level', '3'], d)).toBe(1);
    expect(d.capture.stderr()).toContain('unknown flag --level');
  });

  it('generates a page against the project layout end to end', async () => {
    const fs = projectFs({ 'src/layouts/_layout.fud': LAYOUT }, CWD);
    const d = deps(fs);
    expect(await run(['g', 'p', 'blog', '--cwd', CWD], d)).toBe(0);
    expect(fs.at('src/routes/blog.fud')).toContain('@section nav {');
    expect(d.runner.commands).toEqual([]); // g never spawns anything
  });
});

describe('parseArgs', () => {
  it('accepts --flag=value, repeated --in, and comma lists', () => {
    const parsed = parseArgs(['g', 'c', 'app-card', '--dir=components', '--in', 'a.fud', '--in', 'b.fud']);
    expect(parsed.kind).toBe('component');
    if (parsed.kind !== 'component') return;
    expect(parsed.opts.dir).toBe('components');
    expect(parsed.opts.wireInto).toEqual(['a.fud', 'b.fud']);
  });

  it('defaults --dir to src/, and the usage text says the same thing (§6.5)', () => {
    const dirOf = (argv: readonly string[]): string => {
      const parsed = parseArgs([...argv]);
      return 'opts' in parsed && 'dir' in parsed.opts ? parsed.opts.dir : '';
    };
    expect(dirOf(['g', 'c', 'app-card'])).toBe('src/components');
    expect(dirOf(['g', 'p', 'blog'])).toBe('src/routes');
    expect(dirOf(['g', 'l', 'admin'])).toBe('src/layouts');

    // Help output is interface: a default that is right in the code and stale in the text is
    // still a wrong default for whoever reads it before running anything.
    expect(commandHelp('generate component')).toContain('src/components');
    expect(commandHelp('generate page')).toContain('(default: src/routes)');
    expect(commandHelp('generate layout')).toContain('(default: src/layouts)');
  });

  it('maps the --no-* flags onto their positive options', () => {
    const parsed = parseArgs(['new', 'demo', '--no-install', '--no-git', '--pm', 'npm']);
    expect(parsed.kind).toBe('new');
    if (parsed.kind !== 'new') return;
    expect(parsed.opts).toMatchObject({ install: false, git: false, sw: false, pm: 'npm' });
  });

  // CLI-38: no Service Worker unless asked for; --no-sw is gone.
  it('asks for the Service Worker with --sw, and refuses --no-sw', () => {
    const sw = parseArgs(['new', 'demo', '--sw']);
    expect(sw.kind === 'new' && sw.opts.sw).toBe(true);
    expect(parseArgs(['new', 'demo', '--no-sw']).kind).toBe('error');
    expect(parseArgs(['new', 'shop', '--workspace', '--app', 'web', '--sw'])).toMatchObject({ kind: 'workspace', opts: { sw: true } });
    expect(parseArgs(['new', 'shop', '--workspace', '--sw']).kind).toBe('error');
  });

  it('g sw takes --project and no name', () => {
    expect(parseArgs(['g', 'sw', '--project', 'admin'])).toMatchObject({ kind: 'sw', opts: { project: 'admin' } });
    expect(parseArgs(['g', 'sw', 'foo']).kind).toBe('error');
    expect(parseArgs(['g', 'sw', '--layout', 'x']).kind).toBe('error');
  });

  // CLI-33: --bare is about the welcome page, which only the first app has.
  it('takes --bare for an app, and for a workspace only with its first app', () => {
    const bare = parseArgs(['new', 'demo', '--bare']);
    const welcome = parseArgs(['new', 'demo']);
    expect(bare.kind === 'new' && bare.opts.bare).toBe(true);
    expect(welcome.kind === 'new' && 'bare' in welcome.opts).toBe(false);
    const withApp = parseArgs(['new', 'shop', '--workspace', '--app', 'web', '--bare']);
    expect(withApp.kind === 'workspace' && withApp.opts.bare).toBe(true);
    expect(parseArgs(['new', 'shop', '--workspace', '--bare']).kind).toBe('error');
  });

  it('--layout is distinguishable from "not given"', () => {
    const forced = parseArgs(['g', 'p', 'solo', '--layout', 'layouts/_admin.fud']);
    const absent = parseArgs(['g', 'p', 'solo']);
    expect(forced.kind === 'page' && forced.opts.layout).toBe('layouts/_admin.fud');
    expect(absent.kind === 'page' && 'layout' in absent.opts).toBe(false);
  });

  // SDD-88 criterion 15: there is no page without a layout to ask for.
  it.each([
    [['g', 'page', '/x', '--no-layout']],
    [['new', 'app', '--no-layout']],
    [['new', 'shop', '--workspace', '--app', 'web', '--no-layout']],
    [['g', 'app', 'x', '--no-layout']],
  ])('%j is an unknown flag', (argv) => {
    const parsed = parseArgs(argv);
    expect(parsed.kind).toBe('error');
    expect(parsed.kind === 'error' ? parsed.error.message : '').toContain('unknown flag --no-layout');
  });

  it('rejects a valued flag with no value', () => {
    expect(parseArgs(['g', 'c', 'app-card', '--dir']).kind).toBe('error');
  });
});
