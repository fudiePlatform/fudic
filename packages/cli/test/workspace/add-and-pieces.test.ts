/**
 * BUG-50 §4.6, §4.7, §6.10–§6.13 — adding to a project that exists: a module of fudic, a library
 * of the workspace, a service, a form, a stylesheet, a style library. Through the binary, over
 * the workspace of §6.2–§6.5; the texts of §6 exactly.
 */

import { describe, expect, it } from 'vitest';
import { parseArgs } from '../../src/args.js';
import { commandHelp } from '../../src/help/commands.js';
import { FUDIC_VERSION } from '../../src/project.js';
import { run } from '../../src/run.js';
import { captureStreams, MemoryFs, RecordingRunner } from '../helpers.js';

const ROOT = '/w';
const SHOP = `${ROOT}/shop`;

/** The `i18nMeta` `add i18n` writes, as it writes it (findings 163 and 164). */
const SHARED_LINK_META = {
  text: ['og:title', 'og:description', 'og:image:alt', 'twitter:title', 'twitter:description', 'twitter:image:alt'],
  url: ['og:url'],
};
const META_JSON = `  "i18nMeta": ${JSON.stringify(SHARED_LINK_META, null, 2).replace(/\n/gu, '\n  ')}`;

interface Ran {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  readonly commands: readonly string[];
}

async function cli(fs: MemoryFs, ...argv: string[]): Promise<Ran> {
  const capture = captureStreams();
  const runner = new RecordingRunner();
  const code = await run(argv, { readIo: fs, writeIo: fs, runner, streams: capture.streams });
  // The drive letter of Windows, out: the same line on every platform.
  return { code, out: capture.stdout(), err: capture.stderr(), commands: runner.commands.map((line) => line.replace(/ @ [A-Za-z]:/u, ' @ ')) };
}

async function ok(fs: MemoryFs, ...argv: string[]): Promise<Ran> {
  const ran = await cli(fs, ...argv);
  if (ran.code !== 0) throw new Error(`fudic ${argv.join(' ')} exited ${ran.code}:\n${ran.out}${ran.err}`);
  return ran;
}

/** §6.2–§6.5: shop, its app web, the library ui with ui-button, and admin using ui. */
async function shop(): Promise<MemoryFs> {
  const fs = new MemoryFs({}, ROOT);
  await ok(fs, 'new', 'shop', '--workspace', '--app', 'web', '--cwd', ROOT);
  await ok(fs, 'g', 'lib', 'ui', '--cwd', SHOP);
  await ok(fs, 'g', 'component', 'button', '--project', 'ui', '--cwd', SHOP);
  await ok(fs, 'g', 'app', 'admin', '--uses', 'ui', '--cwd', SHOP);
  return fs;
}

const json = (fs: MemoryFs, path: string): Record<string, unknown> => JSON.parse(fs.at(path)) as Record<string, unknown>;
const deps = (fs: MemoryFs, path: string): Record<string, string> => (json(fs, path)['dependencies'] ?? {}) as Record<string, string>;

describe('fudic add <module> (§6.10)', () => {
  it('fudic add forms --project admin — exactly, the dependency, @fudic/http with it, and the install', async () => {
    const fs = await shop();
    const { out, commands } = await ok(fs, 'add', 'forms', '--project', 'admin', '--cwd', SHOP);
    expect(out).toBe(`
Added @fudic/forms 0.1.0 to admin
Added @fudic/http 0.1.0 to admin
  Installed dependencies (pnpm)
`);
    expect(deps(fs, 'shop/apps/admin/package.json')['@fudic/forms']).toBe(FUDIC_VERSION);
    // What fudic generates of a form imports @fudic/http/contract (CLI-26).
    expect(deps(fs, 'shop/apps/admin/package.json')['@fudic/http']).toBe(FUDIC_VERSION);
    expect(commands).toEqual(['pnpm install @ /w/shop']);
  });

  it('says a module already there, and changes and installs nothing', async () => {
    const fs = await shop();
    await ok(fs, 'add', 'di', '--project', 'web', '--cwd', SHOP);
    const before = fs.at('shop/apps/web/package.json');
    const { out, commands } = await ok(fs, 'add', 'di', '--project', 'web', '--cwd', SHOP);
    expect(out).toBe('\nweb already has @fudic/di\n');
    expect(commands).toEqual([]);
    expect(fs.at('shop/apps/web/package.json')).toBe(before);
  });

  it('add http writes src/http.fudapi, the chain every server function goes through', async () => {
    const fs = await shop();
    const { out } = await ok(fs, 'add', 'http', '--project', 'web', '--cwd', SHOP);
    expect(out).toBe(`
Added @fudic/http 0.1.0 to web
  Installed dependencies (pnpm)
  src/http.fudapi: the chain every server function goes through
`);
    expect(fs.at('shop/apps/web/src/http.fudapi')).toBe(`# The global chain: csrf refuses a call another site's page makes with the user's cookies.
chain
  use csrf
`);
  });

  it('add http keeps an http.fudapi of the user: adds the module, says nothing of the file', async () => {
    const fs = await shop();
    fs.write(`${SHOP}/apps/web/src/http.fudapi`, 'mine');
    const { out, commands } = await ok(fs, 'add', 'http', '--project', 'web', '--cwd', SHOP);
    expect(out).toBe('\nAdded @fudic/http 0.1.0 to web\n  Installed dependencies (pnpm)\n');
    expect(commands).toEqual(['pnpm install @ /w/shop']);
    expect(fs.at('shop/apps/web/src/http.fudapi')).toBe('mine');
  });

  it('add http a second time has it already; --force writes the chain again, and installs nothing', async () => {
    const fs = await shop();
    await ok(fs, 'add', 'http', '--project', 'web', '--cwd', SHOP);
    fs.write(`${SHOP}/apps/web/src/http.fudapi`, 'edited');

    const again = await ok(fs, 'add', 'http', '--project', 'web', '--cwd', SHOP);
    expect(again.out).toBe('\nweb already has @fudic/http\n');
    expect(again.commands).toEqual([]);
    expect(fs.at('shop/apps/web/src/http.fudapi')).toBe('edited');

    const forced = await ok(fs, 'add', 'http', '--project', 'web', '--force', '--cwd', SHOP);
    expect(forced.out).toBe('\nUpdated web\n  src/http.fudapi: the chain every server function goes through\n');
    expect(forced.commands).toEqual([]);
    expect(fs.at('shop/apps/web/src/http.fudapi')).toContain('chain\n  use csrf\n');
  });

  it('add i18n --locales writes the app\'s languages to fudic.json; again, only updates them', async () => {
    const fs = await shop();
    const test = fs.at('shop/apps/web/src/routes/index.test.ts');
    const first = await ok(fs, 'add', 'i18n', '--locales', 'es,en', '--project', 'web', '--cwd', SHOP);
    expect(first.out).toBe(`
Added @fudic/i18n 0.1.0 to web
  Installed dependencies (pnpm)
  locales es, en in fudic.json: fudic translate writes their catalogs
  site https://example.com in fudic.json: change it to your domain before you deploy
  i18nMeta in fudic.json: the Open Graph and Twitter <meta> translated, og:url with the language
  src/layouts/_layout.fud: no lang on <html>, fudic writes the locale of each page
`);
    // The first language stays at the root: the page the test visits is where it was (finding 170).
    expect(fs.at('shop/apps/web/src/routes/index.test.ts')).toBe(test);
    expect(json(fs, 'shop/apps/web/fudic.json')).toEqual({ id: 'web', kind: 'app', prefix: 'web', server: 'src/server', browser: 'src/browser', baseline: 'widely', locales: ['es', 'en'], site: 'https://example.com', i18nMeta: SHARED_LINK_META });
    // The page's locale is the `lang` of its <html>: the layout no longer says "en" (CLI-29).
    expect(fs.at('shop/apps/web/src/layouts/_layout.fud')).toContain('<html>\n');
    // On one line, as fudic new writes a list (CLI-30).
    expect(fs.at('shop/apps/web/fudic.json')).toContain('"locales": ["es", "en"],');

    const second = await ok(fs, 'add', 'i18n', '--locales', 'fr', '--project', 'web', '--cwd', SHOP);
    expect(second.out).toBe('\nUpdated web\n  locales fr in fudic.json: fudic translate writes their catalogs\n');
    expect(second.commands).toEqual([]);
    expect(json(fs, 'shop/apps/web/fudic.json')['locales']).toEqual(['fr']);
  });

  it('add i18n with prefixFirstLocale moves the visits of the tests to the first locale (finding 88)', async () => {
    const fs = await shop();
    const config = `${SHOP}/apps/web/fudic.json`;
    fs.write(config, '{\n  "id": "web",\n  "kind": "app",\n  "prefixFirstLocale": true\n}\n');
    // A test of a page already in a locale, and one whose URL is no literal: neither is touched.
    const other = "import { visit } from '@fudic/testing';\nawait visit('/es/about?tab=1');\nawait visit(`/${'x'}`);\n";
    fs.write(`${SHOP}/apps/web/src/routes/other.test.ts`, other);
    const out = await ok(fs, 'add', 'i18n', '--locales', 'es,en', '--project', 'web', '--cwd', SHOP);
    expect(out.out).toContain('  src/routes/index.test.ts: its visits go to /es, the first locale\n');
    // The home of the first locale without a trailing slash (finding 171).
    expect(fs.at('shop/apps/web/src/routes/index.test.ts')).toContain("visit('/es')");
    // And its name says the URL it visits (CLI-48).
    expect(fs.at('shop/apps/web/src/routes/index.test.ts')).toContain("test('answers /es'");
    expect(fs.at('shop/apps/web/src/routes/other.test.ts')).toBe(other);
  });

  it('add i18n keeps a site it has, takes --site, and leaves on one line what was on one line (CLI-30)', async () => {
    const fs = await shop();
    const config = `${SHOP}/apps/web/fudic.json`;
    fs.write(config, '{\n  "id": "web",\n  "kind": "app",\n  "globalStyles": { "base": "src/base.css" },\n  "site": "https://shop.test"\n}\n');
    const kept = await ok(fs, 'add', 'i18n', '--locales', 'es,en', '--project', 'web', '--cwd', SHOP);
    expect(kept.out).not.toContain('site ');
    expect(fs.at('shop/apps/web/fudic.json')).toBe(
      `{\n  "id": "web",\n  "kind": "app",\n  "globalStyles": { "base": "src/base.css" },\n  "site": "https://shop.test",\n  "locales": ["es", "en"],\n${META_JSON}\n}\n`,
    );

    // The layout has no lang any more: a second time leaves it alone.
    expect(kept.out).toContain('src/layouts/_layout.fud: no lang');
    fs.write(config, '{\n  "id": "web",\n  "kind": "app",\n  "styles": {}\n}\n');
    const given = await ok(fs, 'add', 'i18n', '--locales', 'es', '--site', 'https://tienda.test', '--project', 'web', '--cwd', SHOP);
    expect(given.out).toContain('  site https://tienda.test in fudic.json\n');
    expect(given.out).not.toContain('_layout.fud');
    expect(fs.at('shop/apps/web/fudic.json')).toBe(
      `{\n  "id": "web",\n  "kind": "app",\n  "styles": {},\n  "locales": ["es"],\n  "site": "https://tienda.test",\n${META_JSON}\n}\n`,
    );
    // One the project already wrote is its own: kept, and not announced again.
    fs.write(config, '{\n  "id": "web",\n  "i18nMeta": { "text": ["og:title"] }\n}\n');
    const own = await ok(fs, 'add', 'i18n', '--locales', 'es', '--project', 'web', '--cwd', SHOP);
    expect(own.out).not.toContain('i18nMeta');
    expect(fs.at('shop/apps/web/fudic.json')).toContain('"i18nMeta": { "text": ["og:title"] }');
    expect(parseArgs(['add', 'forms', '--site', 'https://x.test'])).toMatchObject({ kind: 'error' });
  });

  it('a module of fudic takes the version the project gives fudic, in order by name (CLI-19)', async () => {
    const fs = await shop();
    const manifest = `${SHOP}/apps/web/package.json`;
    fs.write(manifest, '{\n  "name": "web",\n  "dependencies": {\n    "@fudic/core": "workspace:*",\n    "@fudic/ssr": "workspace:*",\n    "zod": "1.0.0"\n  }\n}\n');
    await ok(fs, 'add', 'http', '--project', 'web', '--cwd', SHOP);
    expect(fs.at('shop/apps/web/package.json')).toBe('{\n  "name": "web",\n  "dependencies": {\n    "@fudic/core": "workspace:*",\n    "@fudic/http": "workspace:*",\n    "@fudic/ssr": "workspace:*",\n    "zod": "1.0.0"\n  }\n}\n');
    // After the last one, and in a block that has none yet.
    fs.write(manifest, '{\n  "name": "web",\n  "dependencies": {\n    "@fudic/core": "0.1.0"\n  }\n}\n');
    await ok(fs, 'add', 'i18n', '--project', 'web', '--cwd', SHOP);
    expect(fs.at('shop/apps/web/package.json')).toContain('"@fudic/core": "0.1.0",\n    "@fudic/i18n": "0.1.0"\n  }');
    fs.write(manifest, '{\n  "name": "web",\n  "dependencies": {}\n}\n');
    await ok(fs, 'add', 'di', '--project', 'web', '--cwd', SHOP);
    expect(fs.at('shop/apps/web/package.json')).toContain(`"dependencies": {\n    "@fudic/di": "${FUDIC_VERSION}"\n  }`);
    // A package.json that does not read takes the version this CLI pins.
    fs.write(manifest, '{ "name": ');
    const broken = await cli(fs, 'add', 'di', '--project', 'web', '--cwd', SHOP);
    expect(broken.out + broken.err).not.toContain('workspace:*');
  });

  it('installs in the app itself outside a workspace', async () => {
    const fs = new MemoryFs({}, ROOT);
    await ok(fs, 'new', 'solo', '--cwd', ROOT);
    const { commands } = await ok(fs, 'add', 'forms', '--cwd', `${ROOT}/solo/src`);
    expect(commands).toEqual(['pnpm install @ /w/solo']);
  });
});

describe('fudic add <library> (§6.10)', () => {
  it('fudic add ui --project web — exactly, workspace:* and the link of its first component', async () => {
    const fs = await shop();
    const { out, commands } = await ok(fs, 'add', 'ui', '--project', 'web', '--cwd', SHOP);
    expect(out).toBe(`
web now uses ui
  Installed dependencies (pnpm)
  <link rel="component" href="@shop/ui/ui-button.fud">
`);
    expect(deps(fs, 'shop/apps/web/package.json')['@shop/ui']).toBe('workspace:*');
    expect(commands).toEqual(['pnpm install @ /w/shop']);
  });

  it('says a library already used, and touches nothing', async () => {
    const fs = await shop();
    const { out, commands } = await ok(fs, 'add', 'ui', '--project', 'admin', '--cwd', SHOP);
    expect(out).toBe('\nadmin already uses ui\n');
    expect(commands).toEqual([]);
  });

  it('has no link to show for a library with no components yet', async () => {
    const fs = await shop();
    await ok(fs, 'g', 'lib', 'kit', '--cwd', SHOP);
    const { out } = await ok(fs, 'add', 'kit', '--project', 'web', '--cwd', SHOP);
    expect(out).toBe('\nweb now uses kit\n  Installed dependencies (pnpm)\n');
  });

  it('names a library by its folder when its package.json has no name', async () => {
    const fs = await shop();
    fs.write(`${SHOP}/libs/raw/fudic.json`, '{"kind":"lib","prefix":"raw"}');
    await ok(fs, 'add', 'raw', '--project', 'web', '--cwd', SHOP);
    expect(deps(fs, 'shop/apps/web/package.json')['raw']).toBe('workspace:*');

    fs.write(`${SHOP}/libs/blank/fudic.json`, '{"kind":"lib","prefix":"blank"}');
    fs.write(`${SHOP}/libs/blank/package.json`, '{"name":""}');
    await ok(fs, 'add', 'blank', '--project', 'web', '--cwd', SHOP);
    expect(deps(fs, 'shop/apps/web/package.json')['blank']).toBe('workspace:*');
  });

  it('FUD0455 for what is neither a module nor a library, listing the libraries it could be', async () => {
    const fs = await shop();
    const unknown = await cli(fs, 'add', 'uii', '--project', 'web', '--cwd', SHOP);
    expect(unknown.code).toBe(1);
    expect(unknown.out).toContain('FUD0455');
    expect(unknown.out).toContain('ui');
    // A library is not something it can add to itself.
    const itself = await cli(fs, 'add', 'ui', '--project', 'ui', '--cwd', SHOP);
    expect(itself.code).toBe(1);
    expect(itself.out).toContain('FUD0455');

    const solo = new MemoryFs({}, ROOT);
    await ok(solo, 'new', 'solo', '--cwd', ROOT);
    expect((await cli(solo, 'add', 'ui', '--cwd', `${ROOT}/solo`)).out).toContain('FUD0455');
  });

  it('the project errors, outside every project', async () => {
    const { code, out } = await cli(new MemoryFs({}, ROOT), 'add', 'forms', '--cwd', '/elsewhere');
    expect(code).toBe(1);
    expect(out).toContain('FUD0781');
  });
});

describe('parsing fudic add', () => {
  it('needs a module, and takes --locales only with i18n', () => {
    expect(parseArgs(['add'])).toMatchObject({
      kind: 'error',
      hints: ['it adds di, forms, http, i18n, a library of the workspace, a deploy target or the MCP file of an agent: fudic add forms'],
      topic: 'add',
    });
    expect(parseArgs(['add', 'forms', '--locales', 'es'])).toMatchObject({
      kind: 'error',
      error: { message: 'unknown flag --locales' },
      hints: ['the locales are those of fudic add i18n --locales es,en'],
    });
    expect(parseArgs(['add', 'i18n', '--locales', 'es,en'])).toMatchObject({ kind: 'add', module: 'i18n', opts: { locales: ['es', 'en'] } });
    expect(parseArgs(['add', 'ui', '--zz'])).toMatchObject({ kind: 'error', hints: ['it takes: --project, --locales, --site, --only, --group, --dry-run, --force'] });
  });
});

describe('fudic g service (§6.11)', () => {
  it('fudic g service cart --project web — exactly, and the module it needs', async () => {
    const fs = await shop();
    const { out, commands } = await ok(fs, 'g', 'service', 'cart', '--project', 'web', '--cwd', SHOP);
    expect(out).toBe(`
Created service Cart in apps/web/src/services/
  cart.service.ts         class Cart, registered in the root: inject(Cart) anywhere
  cart.service.test.ts    unit test

  Added @fudic/di 0.1.0 to web (it was not there)
`);
    expect(commands).toEqual(['pnpm install @ /w/shop']);
    expect(deps(fs, 'shop/apps/web/package.json')['@fudic/di']).toBe(FUDIC_VERSION);
    expect(fs.at('shop/apps/web/src/services/cart.service.ts')).toBe(`import { Service } from '@fudic/di';

// One for the whole app: inject(Cart) gives every component the same instance.
export class Cart {}
Service(Cart);
`);
    expect(fs.at('shop/apps/web/src/services/cart.service.test.ts')).toBe(`import { expect, test } from 'vitest';
import { createRoot, injectFrom } from '@fudic/di';
import { Cart } from './cart.service';

// Built by a container, as inject(Cart) builds it: an inject() in one of its fields finds one.
test('creates a Cart', () => {
  expect(injectFrom(createRoot(), Cart)).toBeInstanceOf(Cart);
});
`);
  });

  it('--provided: its test provides it in a container, as a component does (finding 86)', async () => {
    const fs = await shop();
    await ok(fs, 'g', 'service', 'session', '--provided', '--project', 'web', '--cwd', SHOP);
    expect(fs.at('shop/apps/web/src/services/session.service.test.ts')).toBe(`import { expect, test } from 'vitest';
import { createRoot, injectFrom, provideIn } from '@fudic/di';
import { Session } from './session.service';

// Provided as a component provides it: an inject() in one of its fields finds the container.
test('creates a Session', () => {
  const root = createRoot();
  provideIn(root, Session, () => new Session());
  expect(injectFrom(root, Session)).toBeInstanceOf(Session);
});
`);
  });

  it('--provided: a class a component provides, no Service(); the second one adds no module', async () => {
    const fs = await shop();
    await ok(fs, 'g', 'service', 'cart', '--project', 'web', '--cwd', SHOP);
    const { out, commands } = await ok(fs, 'g', 'service', 'shopping-cart', '--provided', '--skip-test', '--project', 'web', '--cwd', SHOP);
    expect(out).toBe(`
Created service ShoppingCart in apps/web/src/services/
  shopping-cart.service.ts    class ShoppingCart, provided by a component: provide(ShoppingCart) for its subtree
`);
    expect(commands).toEqual([]);
    expect(fs.at('shop/apps/web/src/services/shopping-cart.service.ts')).toBe(
      '// A component provides it with provide(): that component and the ones under it share one.\nexport class ShoppingCart {}\n',
    );
    expect(fs.paths()).not.toContain('shop/apps/web/src/services/shopping-cart.service.test.ts');
  });

  it('FUD0457 for a name that is not kebab-case, writing nothing', async () => {
    const fs = await shop();
    const before = fs.paths();
    for (const name of ['Cart', 'shopping_cart', '2cart', 'cart-']) {
      const { code, out } = await cli(fs, 'g', 'service', name, '--project', 'web', '--cwd', SHOP);
      expect(code, name).toBe(1);
      expect(out).toContain('FUD0457');
    }
    expect(fs.paths()).toEqual(before);
  });

  it('refuses a service that is already there, and the project errors', async () => {
    const fs = await shop();
    await ok(fs, 'g', 'service', 'cart', '--project', 'web', '--cwd', SHOP);
    expect((await cli(fs, 'g', 'service', 'cart', '--project', 'web', '--cwd', SHOP)).out).toContain('FUD0443');
    expect((await cli(fs, 'g', 'service', 'cart', '--project', 'nope', '--cwd', SHOP)).out).toContain('FUD0782');
  });
});

describe('fudic g form (§6.12)', () => {
  it('fudic g form person --project web — exactly, and its file', async () => {
    const fs = await shop();
    const { out } = await ok(fs, 'g', 'form', 'person', '--project', 'web', '--cwd', SHOP);
    expect(out).toBe(`
Created form personForm in apps/web/src/forms/
  person.fudapi     its fields, their rules and their texts: import it from fudic:forms/person
  person.test.ts    unit test

  Added @fudic/forms 0.1.0 to web (it was not there)
  Added @fudic/http 0.1.0 to web (it was not there)
`);
    expect(fs.at('shop/apps/web/src/forms/person.fudapi')).toBe(`# Every field says its type, its rules and their texts; both ends take it from here.
form personForm
  name  str = ""
    required  "Name is required."
`);
    expect(fs.at('shop/apps/web/src/forms/person.test.ts')).toBe(`import { expect, test } from 'vitest';
import { personForm } from 'fudic:forms/person';

test('asks for the name', async () => {
  expect(await personForm.$validate()).toBe(false);
  personForm.name.set('Ada');
  expect(await personForm.$validate()).toBe(true);
});
`);
  });

  it('a hyphenated name, a camel-case form; admin already has forms', async () => {
    const fs = await shop();
    await ok(fs, 'add', 'forms', '--project', 'admin', '--cwd', SHOP);
    const { out, commands } = await ok(fs, 'g', 'form', 'contact-us', '--project', 'admin', '--cwd', SHOP);
    expect(out).toBe(`
Created form contactUsForm in apps/admin/src/forms/
  contact-us.fudapi     its fields, their rules and their texts: import it from fudic:forms/contact-us
  contact-us.test.ts    unit test
`);
    expect(commands).toEqual([]);
    expect(fs.at('shop/apps/admin/src/forms/contact-us.fudapi')).toContain('form contactUsForm\n  name  str = ""\n');
  });

  it('FUD0457 for a name that is not kebab-case', async () => {
    const fs = await shop();
    expect((await cli(fs, 'g', 'form', 'Person', '--project', 'web', '--cwd', SHOP)).out).toContain('FUD0457');
  });
});

describe('fudic g style (§6.13; the style library of §4.7 is `g guide` since SDD-79)', () => {
  it('fudic g style ui --project ui — exactly; the library publishes the sheet', async () => {
    const fs = await shop();
    const { out, commands } = await ok(fs, 'g', 'style', 'ui', '--project', 'ui', '--cwd', SHOP);
    expect(out).toBe(`
Created src/styles/ui.css in ui
  adopted by every component of ui, after the sheets of the libraries it uses
`);
    expect(commands).toEqual([]);
    expect(fs.at('shop/libs/ui/src/styles/ui.css')).toBe('/* Adopted inside every component of ui: write :host, not body. */\n:host {\n}\n');
    expect(json(fs, 'shop/libs/ui/fudic.json')['globalStyles']).toEqual({ ui: 'src/styles/ui.css' });
    const pkg = json(fs, 'shop/libs/ui/package.json');
    // A library publishes its `src`, and the sheet goes with it.
    expect(pkg['files']).toEqual(['src', 'fudic.json']);
    expect(pkg['exports']).toMatchObject({ './src/styles/ui.css': './src/styles/ui.css' });

    // A second sheet keeps the first, and lists itself once.
    await ok(fs, 'g', 'style', 'print', '--project', 'ui', '--cwd', SHOP);
    expect(json(fs, 'shop/libs/ui/fudic.json')['globalStyles']).toEqual({ ui: 'src/styles/ui.css', print: 'src/styles/print.css' });
  });

  it('in an app: the sheet and fudic.json, its package.json untouched', async () => {
    const fs = await shop();
    const before = fs.at('shop/apps/web/package.json');
    await ok(fs, 'g', 'style', 'theme', '--project', 'web', '--cwd', SHOP);
    expect(json(fs, 'shop/apps/web/fudic.json')['globalStyles']).toEqual({ theme: 'src/styles/theme.css' });
    expect(fs.at('shop/apps/web/package.json')).toBe(before);
  });

  it('lists the sheet in a library whose package.json has no files nor exports yet', async () => {
    const fs = await shop();
    fs.write(`${SHOP}/libs/bare/fudic.json`, '{"kind":"lib"}');
    fs.write(`${SHOP}/libs/bare/package.json`, '{"name":"@shop/bare"}');
    await ok(fs, 'g', 'style', 'bare', '--project', 'bare', '--cwd', SHOP);
    expect(json(fs, 'shop/libs/bare/package.json')).toEqual({ name: '@shop/bare', files: ['src/styles/bare.css'], exports: { './src/styles/bare.css': './src/styles/bare.css' } });
  });

  // CLI-10: a sheet a component chooses goes in `styles`, and adopts nothing by itself.
  it('--chosen: the sheet in styles, for the components that name it', async () => {
    const fs = await shop();
    const { out } = await ok(fs, 'g', 'style', 'panel', '--chosen', '--project', 'web', '--cwd', SHOP);
    expect(out).toBe(`
Created src/styles/panel.css in web
  adopted by the components that name it: <template shadowrootmode="open" shadowrootadoptedstylesheets="panel">
`);
    expect(fs.at('shop/apps/web/src/styles/panel.css')).toContain('shadowrootadoptedstylesheets="panel"');
    const config = json(fs, 'shop/apps/web/fudic.json');
    expect(config['styles']).toEqual({ panel: 'src/styles/panel.css' });
    expect(config['globalStyles']).toBeUndefined();
    // One name is one sheet, whichever map has it.
    const twice = await cli(fs, 'g', 'style', 'panel', '--project', 'web', '--cwd', SHOP);
    expect(twice.code).toBe(1);
    expect(twice.out).toContain('the project already has a stylesheet "panel" (src/styles/panel.css)');
  });

  it('FUD0456 for a name a style cannot have, and for one the project already has', async () => {
    const fs = await shop();
    const bad = await cli(fs, 'g', 'style', 'Bad Name', '--project', 'web', '--cwd', SHOP);
    expect(bad.code).toBe(1);
    expect(bad.out).toContain('FUD0456');
    await ok(fs, 'g', 'style', 'theme', '--project', 'web', '--cwd', SHOP);
    const taken = await cli(fs, 'g', 'style', 'theme', '--project', 'web', '--cwd', SHOP);
    expect(taken.code).toBe(1);
    expect(taken.out).toContain('FUD0456');
    expect(taken.out).toContain('theme.css');
  });

  it('refuses a sheet that is there without being declared, and the project errors', async () => {
    const fs = await shop();
    fs.write(`${SHOP}/apps/web/src/styles/theme.css`, 'mine');
    expect((await cli(fs, 'g', 'style', 'theme', '--project', 'web', '--cwd', SHOP)).out).toContain('FUD0443');
    expect((await cli(fs, 'g', 'style', 'theme', '--project', 'nope', '--cwd', SHOP)).out).toContain('FUD0782');
  });
});

describe('parsing service, form and style', () => {
  it('reads their flags, says what each takes, and has a help for each', () => {
    expect(parseArgs(['g', 'service', 'cart', '--provided'])).toMatchObject({ kind: 'service', opts: { provided: true, test: true } });
    expect(parseArgs(['g', 'form', 'person', '--skip-test'])).toMatchObject({ kind: 'form', opts: { test: false } });
    expect(parseArgs(['g', 'style', 'theme', '--project', 'web'])).toMatchObject({ kind: 'style', name: 'theme', opts: { project: 'web' } });
    const hint = (argv: readonly string[]): unknown => {
      const parsed = parseArgs(argv);
      return parsed.kind === 'error' ? parsed.hints[0] : parsed.kind;
    };
    expect(hint(['g', 'service', 'x', '--zz'])).toBe('it takes: --project, --provided, --skip-test, --dry-run, --force');
    expect(hint(['g', 'form', 'x', '--zz'])).toBe('it takes: --project, --skip-test, --dry-run, --force');
    expect(hint(['g', 'style', 'x', '--zz'])).toBe('it takes: --project, --chosen, --dry-run, --force');
    expect(hint(['g', 'service'])).toBe('e.g. fudic g service cart');
    expect(hint(['g', 'form'])).toBe('e.g. fudic g form person');
    expect(hint(['g', 'style'])).toBe('e.g. fudic g style theme');
    for (const topic of ['add', 'generate service', 'generate form', 'generate style'] as const) {
      expect(commandHelp(topic).startsWith(`fudic ${topic}`), topic).toBe(true);
    }
    expect(parseArgs(['add', '--help'])).toEqual({ kind: 'help', topic: 'add' });
  });
});

describe('the corners of what they say and write', () => {
  it('g form --skip-test writes the form alone', async () => {
    const fs = await shop();
    const { out } = await ok(fs, 'g', 'form', 'person', '--skip-test', '--project', 'web', '--cwd', SHOP);
    expect(out).not.toContain('unit test');
    expect(fs.paths()).not.toContain('shop/apps/web/src/forms/person.form.test.ts');
  });

  it('g style in a library that already publishes the sheet, or its folder, lists it once', async () => {
    const fs = await shop();
    fs.write(`${SHOP}/libs/ui/package.json`, JSON.stringify({ name: '@shop/ui', files: ['src/'], exports: {} }));
    await ok(fs, 'g', 'style', 'ui', '--project', 'ui', '--cwd', SHOP);
    expect(json(fs, 'shop/libs/ui/package.json')['files']).toEqual(['src/']);
    fs.write(`${SHOP}/libs/ui/package.json`, JSON.stringify({ name: '@shop/ui', files: ['dist', 'src/styles/print.css'], exports: {} }));
    await ok(fs, 'g', 'style', 'print', '--project', 'ui', '--cwd', SHOP);
    expect(json(fs, 'shop/libs/ui/package.json')['files']).toEqual(['dist', 'src/styles/print.css']);
  });
});
