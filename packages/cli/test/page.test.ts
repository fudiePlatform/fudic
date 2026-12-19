/**
 * `fudic g page` — acceptance criteria §6.8 (sections collected from the layout chain)
 * and §6.15 (route → file mapping), plus the layout choice of §4.5.
 */

import { describe, expect, it } from 'vitest';
import { planPage } from '../src/plans/page.js';
import { planLayout } from '../src/plans/layout.js';
import { parseFud } from '../src/parse.js';
import { routeToFile } from '../src/route.js';
import { contentsOf, projectFs } from './helpers.js';
import type { PageOptions } from '../src/types.js';

const CWD = '/project';

// The default `--dir`, spelled out rather than imported from `@fudic/conventions`: a test
// that reads the constant agrees with whatever the constant says, including a wrong value.
function options(overrides: Partial<PageOptions> = {}): PageOptions {
  return { cwd: CWD, force: false, dir: 'src/routes', server: false, sections: null, test: true, ...overrides };
}

const LAYOUT = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    @RenderHead()
  </head>
  <body>
    @RenderSection(aside)
    @RenderSection(scripts)
    <main>@RenderBody()</main>
  </body>
</html>
`;

describe('route → file (§6.15)', () => {
  it.each([
    ['/', 'index.fud'],
    ['', 'index.fud'],
    ['blog', 'blog.fud'],
    ['blog/', 'blog/index.fud'],
    ['blog/:slug', 'blog/[slug].fud'],
    ['blog/[slug]', 'blog/[slug].fud'],
    ['/customer/:id/edit', 'customer/[id]/edit.fud'],
  ])('%s → %s', (route, file) => {
    expect(routeToFile(route).file).toBe(file);
  });

  it('rejects a segment that is not a legal path piece', () => {
    expect(routeToFile('blog/../etc').error).toBeDefined();
  });
});

describe('g page', () => {
  it('declares every section the layout chain renders (§6.8)', async () => {
    const fs = projectFs({ 'src/layouts/_layout.fud': LAYOUT });
    const plan = await planPage('perfil', options(), fs);
    expect(plan.errors).toEqual([]);

    const change = plan.changes[0]!;
    expect(change.path).toBe('src/routes/perfil.fud');
    // Byte for byte what it was before the tree moved: `src/routes` and `src/layouts` went
    // down together, so the relative depth between them never changed (BUG-20 §4.4).
    expect(contentsOf(change)).toContain('<link rel="layout" href="../layouts/_layout.fud">');
    expect(contentsOf(change)).toContain('@section aside {');
    expect(contentsOf(change)).toContain('@section scripts {');

    const parsed = parseFud(contentsOf(change));
    expect(parsed.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(parsed.doc.type).toBe('route-document');
    if (parsed.doc.type !== 'route-document') return;
    expect(parsed.doc.sections.map((section) => section.name)).toEqual(['aside', 'scripts']);
  });

  it('--sections restricts the set, and an unknown one is an error (§6.8)', async () => {
    const fs = projectFs({ 'src/layouts/_layout.fud': LAYOUT });

    const restricted = await planPage('perfil', options({ sections: ['scripts'] }), fs);
    expect(restricted.errors).toEqual([]);
    expect(contentsOf(restricted.changes[0])).toContain('@section scripts {');
    expect(contentsOf(restricted.changes[0])).not.toContain('@section aside {');

    const unknown = await planPage('perfil', options({ sections: ['nope'] }), fs);
    expect(unknown.changes).toEqual([]);
    expect(unknown.errors.map((e) => e.code)).toEqual(['FUD0446']);
  });

  it('collects the sections of the chosen layout, and only that one (FUD0439)', async () => {
    // It used to walk the `rel="layout"` chain and declare `aside` too, inherited from the
    // layout this one pointed at. A layout may no longer point at one, so the generated page
    // gets the holes of the file it links to — `admin` — and nothing from anywhere else.
    const admin = `<!DOCTYPE html>
<html lang="en">
  <head>
    @RenderHead()
  </head>
  <body>
    @RenderSection(admin)
    <main>@RenderBody()</main>
  </body>
</html>
`;
    const fs = projectFs({ 'src/layouts/_layout.fud': LAYOUT, 'src/layouts/_layout-admin.fud': admin });
    const plan = await planPage('admin', options({ layout: 'src/layouts/_layout-admin.fud' }), fs);
    expect(plan.errors).toEqual([]);
    expect(contentsOf(plan.changes[0])).toContain('@section admin {');
    expect(contentsOf(plan.changes[0])).not.toContain('@section aside {');
  });

  it('surfaces FUD0439 as a plan diagnostic when the chosen layout names a layout', async () => {
    const offender = `<!DOCTYPE html>
<html lang="en">
  <head>
    <link rel="layout" href="./_layout.fud">
    @RenderHead()
  </head>
  <body>
    @RenderSection(admin)
    <main>@RenderBody()</main>
  </body>
</html>
`;
    const fs = projectFs({
      'src/layouts/_layout.fud': LAYOUT,
      'src/layouts/_layout-admin.fud': offender,
    });
    const plan = await planPage('admin', options({ layout: 'src/layouts/_layout-admin.fud' }), fs);
    expect(plan.diagnostics.map((d) => d.diagnostic.code)).toContain('FUD0439');
  });

  it('picks the nearest _layout.fud walking up from the page (§6.7)', async () => {
    const fs = projectFs({ 'src/layouts/_layout.fud': LAYOUT, 'src/routes/admin/_layout.fud': LAYOUT });
    const near = await planPage('admin/users', options(), fs);
    expect(contentsOf(near.changes[0])).toContain('href="./_layout.fud"');

    const far = await planPage('about', options(), fs);
    expect(contentsOf(far.changes[0])).toContain('href="../layouts/_layout.fud"');
  });

  // SDD-88 criterion 14: every page links a layout, so with none to link it writes nothing.
  it('refuses with FUD1582 when the project has no layout, saying where it looked and what to run', async () => {
    const fs = projectFs();
    const plan = await planPage('/', options(), fs);
    expect(plan.changes).toEqual([]);
    expect(plan.errors.map((e) => e.code)).toEqual(['FUD1582']);
    const message = plan.errors[0]!.message;
    for (const looked of ['src/routes/_layout.fud', 'src/layouts/_layout.fud', 'the layout of src/routes/index.fud']) {
      expect(message).toContain(looked);
    }
    expect(message).toContain('`fudic g layout _layout`');
    expect(message).toContain('--layout <href>');
  });

  it('a whole document is the layout of no page: FUD1582, not a route linking it', async () => {
    const fs = projectFs({ 'src/layouts/_layout.fud': '<!DOCTYPE html>\n<html><head></head><body><p>x</p></body></html>\n' });
    const plan = await planPage('about', options(), fs);
    expect(plan.changes).toEqual([]);
    expect(plan.errors.map((e) => e.code)).toEqual(['FUD1582']);
  });

  it('the layout the home page links, when there is no _layout.fud, is the one it writes into', async () => {
    const fs = projectFs({
      'src/frame/main.fud': LAYOUT,
      'src/routes/index.fud': '<link rel="layout" href="../frame/main.fud">\n<h1>x</h1>\n',
    });
    const plan = await planPage('about', options(), fs);
    expect(plan.errors).toEqual([]);
    expect(contentsOf(plan.changes[0])).toContain('<link rel="layout" href="../frame/main.fud">');
  });

  it('its test visits the page at its URL: the first language is at the root (finding 170)', async () => {
    const test = async (name: string, config: Record<string, unknown>): Promise<string> => {
      const fs = projectFs({ 'src/layouts/_layout.fud': LAYOUT }, CWD, { id: 'demo', kind: 'app', ...config });
      const plan = await planPage(name, options(), fs);
      return contentsOf(plan.changes.find((c) => c.path.endsWith('.test.ts')));
    };
    expect(await test('about', { locales: ['es', 'en'] })).toContain("visit('/about')");
    expect(await test('about', { locales: ['es'] })).toContain("visit('/about')");
    // With prefixFirstLocale, in the first language (finding 88); its home without a trailing slash (finding 171).
    expect(await test('about', { locales: ['es', 'en'], prefixFirstLocale: true })).toContain("visit('/es/about')");
    expect(await test('index', { locales: ['es', 'en'], prefixFirstLocale: true })).toContain("visit('/es')");
    expect(await test('index', { locales: ['es', 'en'] })).toContain("visit('/')");
  });

  it('--dir outside src/ writes where it is told (§6.6)', async () => {
    // The escape hatch of §3.3: `src/` is the convention, not a cage. A project that keeps
    // the old layout says so once per command and nothing else changes.
    const fs = projectFs({ 'routes/_layout.fud': LAYOUT });
    const plan = await planPage('perfil', options({ dir: 'routes' }), fs);
    expect(plan.errors).toEqual([]);
    expect(plan.changes[0]!.path).toBe('routes/perfil.fud');
    // The walk-up cuts at `--dir`, so the layout next to the page is found there too.
    expect(contentsOf(plan.changes[0])).toContain('<link rel="layout" href="./_layout.fud">');
  });

  it('rejects a --layout that is not a layout (FUD0449)', async () => {
    const fs = projectFs({ 'src/components/app-card.fud': '<app-card><template shadowrootmode="open"></template></app-card>' });
    const plan = await planPage('perfil', options({ layout: 'src/components/app-card.fud' }), fs);
    expect(plan.changes).toEqual([]);
    expect(plan.errors.map((e) => e.code)).toEqual(['FUD0449']);
  });

  it('--server links the .fudapi beside the route, declares its load there and implements it in src/server', async () => {
    const MANIFEST = { 'package.json': '{ "name": "demo", "dependencies": {} }' };
    const withLayout = projectFs({ 'src/layouts/_layout.fud': LAYOUT, ...MANIFEST });
    const route = await planPage('blog/:slug', options({ server: true }), withLayout);
    expect(route.errors).toEqual([]);
    expect(route.changes.map((c) => c.path)).toEqual([
      'src/routes/blog/[slug].fud',
      'src/routes/blog/[slug].fudapi',
      'src/server/routes/blog/[slug].ts',
      'src/routes/blog/[slug].test.ts',
      // A `load` is called through @fudic/http (SDD-66): the project depends on it, then installs.
      'package.json',
    ]);
    expect(contentsOf(route.changes[4])).toContain('"@fudic/http"');
    expect(route.commands.map((c) => `${c.command} ${c.args.join(' ')}`)).toEqual(['pnpm install']);
    const routeDoc = parseFud(contentsOf(route.changes[0]));
    expect(routeDoc.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(routeDoc.doc.type).toBe('route-document');
    expect(contentsOf(route.changes[0])).toContain('<link rel="server" href="./[slug].fudapi">');
    expect(contentsOf(route.changes[0])).not.toContain('@code');
    expect(contentsOf(route.changes[1])).toBe(
      '# The data of the page, read on the server: its handler is in src/server/routes/blog/[slug].ts.\nload\n  title  str\n',
    );
    expect(contentsOf(route.changes[2])).toBe(
      "import { load } from 'fudic:routes/blog/[slug]';\n\nload.handle(() => ({ title: 'Untitled' }));\n",
    );

    // Without a layout it writes nothing, not even the `.fudapi` (SDD-88).
    const bare = projectFs(MANIFEST);
    const page = await planPage('blog', options({ server: true }), bare);
    expect(page.changes).toEqual([]);
    expect(page.errors.map((e) => e.code)).toEqual(['FUD1582']);
  });
});

describe('g layout', () => {
  it('emits one @RenderSection per name, a single @RenderBody and a @RenderHead', async () => {
    const fs = projectFs();
    const plan = await planLayout('_layout', { cwd: CWD, force: false, dir: 'layouts', sections: ['nav', 'aside'], head: true, test: true, style: false }, fs);
    const change = plan.changes[0]!;
    expect(change.path).toBe('layouts/_layout.fud');

    const parsed = parseFud(contentsOf(change));
    expect(parsed.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(parsed.doc.type).toBe('layout-document');
    if (parsed.doc.type !== 'layout-document') return;
    expect(parsed.doc.renderSections.map((section) => section.name)).toEqual(['nav', 'aside']);
    expect(parsed.doc.renderBody).toBeDefined();
    expect(parsed.doc.renderHead).toBeDefined();
  });

  it('--no-head omits @RenderHead()', async () => {
    const fs = projectFs();
    const plan = await planLayout('_layout', { cwd: CWD, force: false, dir: 'layouts', sections: [], head: false, test: true, style: false }, fs);
    const parsed = parseFud(contentsOf(plan.changes[0]));
    expect(parsed.doc.type).toBe('layout-document');
    if (parsed.doc.type !== 'layout-document') return;
    expect(parsed.doc.renderHead).toBeUndefined();
  });

  // CLI-7: the light DOM of its pages is styled by a sheet the layout links.
  it.each([
    ['docs', 'src/layouts', 'src/styles/docs.css', '../styles/docs.css', '  ../styles/docs.css      '],
    ['_layout', 'src/frames', 'src/styles/layout.css', '../styles/layout.css', '  ../styles/layout.css    '],
  ])('%s in %s writes %s and links it before the marker', async (name, dir, sheet, href, row) => {
    const fs = projectFs();
    const plan = await planLayout(name, { cwd: CWD, force: false, dir, sections: [], head: true, test: false, style: true }, fs);
    expect(plan.errors).toEqual([]);
    expect(plan.changes.map((change) => change.path)).toEqual([`${dir}/${name}.fud`, sheet]);
    const layout = contentsOf(plan.changes[0]);
    expect(layout.indexOf(`<link rel="stylesheet" href="${href}">`)).toBeLessThan(layout.indexOf('fudic:css'));
    expect(parseFud(layout).diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(contentsOf(plan.changes[1])).toBe(`/* The pages of ${name}.fud: header, columns, footer. Components do not see it: they have their own sheets. */\nbody {\n}\n`);
    expect(plan.report).toContain(`${row}its stylesheet: the pages' header, columns, footer`);
  });

  it('a sheet already there: FUD0443, as any file it would overwrite', async () => {
    const fs = projectFs({ 'src/styles/docs.css': 'body {}\n' });
    const plan = await planLayout('docs', { cwd: CWD, force: false, dir: 'src/layouts', sections: [], head: true, test: false, style: true }, fs);
    expect(plan.errors.map((e) => e.code)).toEqual(['FUD0443']);
  });
});
