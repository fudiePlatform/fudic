import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import type { Plugin, UserConfig } from 'vite';
import type {} from 'vitest/config';
import { CONTRACT, ENVIRONMENT, EXTERNAL, INLINE, SETUP, fudicTest } from '../src/config.js';
import { BASE_URL, FILE_EXPORT, OPTIONS_KEY, RENEW_WINDOW, ROOT_KEY } from '../src/constants.js';
import environment from '../src/environment.js';

function testPlugin(): Plugin {
  return fudicTest()[2]!;
}

function configOf(user: UserConfig): UserConfig {
  return (testPlugin().config as (user: UserConfig) => UserConfig)(user);
}

function transformOf(code: string, id: string): unknown {
  return (testPlugin().transform as (code: string, id: string) => unknown)(code, id);
}

describe('fudicTest', () => {
  test('is the project plugin plus the one that sets the environment', () => {
    expect(fudicTest().map((p) => p.name)).toEqual(['fudic:test-locale', 'fudic', 'fudic:test', 'fudic:test-contract']);
  });

  test('takes the same options as fudic()', () => {
    expect(fudicTest({ routesDir: 'src/pages' }).map((p) => p.name)).toEqual(['fudic:test-locale', 'fudic', 'fudic:test', 'fudic:test-contract']);
  });

  test('puts vitest in the fudic environment at http://localhost/, off the network, with its setup file', () => {
    const config = configOf({});
    expect(config.test?.environment).toBe(ENVIRONMENT);
    expect(config.test?.environmentOptions).toEqual({
      happyDOM: {
        url: BASE_URL,
        settings: {
          disableCSSFileLoading: true,
          disableJavaScriptFileLoading: true,
          handleDisabledFileLoadingAsSuccess: true,
        },
      },
    });
    expect(config.test?.setupFiles).toEqual([SETUP]);
    expect(BASE_URL).toBe('http://localhost/');
  });

  test('runs many files per worker, in processes, unless the project chose otherwise (BUG-51)', () => {
    expect(configOf({}).test).toMatchObject({ pool: 'forks', isolate: false });
    const own = configOf({ test: { pool: 'threads', isolate: true } } as UserConfig);
    expect(own.test).toMatchObject({ pool: 'threads', isolate: true });
  });

  test('gives a test 30 s, for the cold compile of its first mount or visit, unless the project chose otherwise', () => {
    expect(configOf({}).test?.testTimeout).toBe(30_000);
    expect(configOf({ test: { testTimeout: 8000 } } as UserConfig).test?.testTimeout).toBe(8000);
  });

  test('provides the project root, the configured one or the working directory', () => {
    expect(configOf({}).test?.provide).toMatchObject({ [ROOT_KEY]: resolve(process.cwd()) });
    expect(configOf({ root: 'app' }).test?.provide).toMatchObject({ [ROOT_KEY]: resolve('app') });
  });

  test('provides the plugin options and the base, for the in-memory server', () => {
    expect(configOf({}).test?.provide?.[OPTIONS_KEY]).toEqual({ base: '/' });
    const plugin = fudicTest({ routesDir: 'src/pages' })[2]!;
    const config = (plugin.config as (user: UserConfig) => UserConfig)({ base: '/app/' });
    expect(config.test?.provide?.[OPTIONS_KEY]).toEqual({ routesDir: 'src/pages', base: '/app/' });
  });

  test('has vitest transform what the harness writes under node_modules', () => {
    expect(configOf({}).test?.server?.deps?.inline).toEqual([INLINE]);
    expect(INLINE.test('/p/node_modules/.fudic-test/wrapper-1.js')).toBe(true);
    // SDD-66: the registry every server function fills, which loads by import() what it is handed.
    expect(INLINE.test('/p/node_modules/@fudic/http/dist/contract/index.js')).toBe(true);
    expect(INLINE.test('/p/node_modules/@fudic/forms/dist/index.js')).toBe(true);
    // A page with owners: `installPage` imports their IoC modules with an `import()` of its own (hallazgo 146).
    expect(INLINE.test('/p/node_modules/@fudic/di/dist/page.js')).toBe(true);
    expect(INLINE.test('/p/node_modules/vite/index.js')).toBe(false);
    expect(INLINE.test('/p/node_modules/@fudic/vite/dist/index.js')).toBe(false);
  });

  test('transforms @fudic/testing itself when installed from a registry, so its import of a wrapper stays in vitest', () => {
    // Externalized, Node imports the wrapper by a bare Windows path and `visit()` answers 500.
    expect(INLINE.test('/p/node_modules/@fudic/testing/dist/visit.js')).toBe(true);
    expect(INLINE.test('C:\\p\\node_modules\\@fudic\\testing\\dist\\page.js')).toBe(true);
    expect(INLINE.test('C:\\p\\node_modules\\.fudic-test\\wrapper-1.js')).toBe(true);
    expect(INLINE.test('/p/node_modules/@fudic/testing-extra/index.js')).toBe(false);
  });

  test('hands the plugin and the compiler to Node, installed or in a workspace', () => {
    expect(configOf({}).test?.server?.deps?.external).toEqual([EXTERNAL]);
    expect(EXTERNAL.test('/p/node_modules/@fudic/vite/dist/index.js')).toBe(true);
    expect(EXTERNAL.test('C:\\repo\\packages\\compiler\\dist\\index.js')).toBe(true);
    expect(EXTERNAL.test('/p/node_modules/@fudic/core/dist/index.js')).toBe(false);
    expect(EXTERNAL.test('/p/node_modules/vite/dist/node/index.js')).toBe(false);
  });

  test('names its files next to it, with its own extension', () => {
    expect(basename(ENVIRONMENT)).toBe('environment.ts');
    expect(basename(SETUP)).toBe('setup.ts');
    expect(existsSync(ENVIRONMENT) && existsSync(SETUP)).toBe(true);
  });
});

describe('the $file export', () => {
  test('a .fud imported plain tells its own file', () => {
    expect(transformOf('export const tag = "x";', '/p/x.fud')).toEqual({
      code: `export const tag = "x";\nexport const ${FILE_EXPORT} = "/p/x.fud";\n`,
      map: null,
    });
  });

  test('nor does the locale a test imported it in: mount compiles it for its own', () => {
    expect(transformOf('', '/p/x.fud?locale=es')).toEqual({ code: `\nexport const ${FILE_EXPORT} = "/p/x.fud";\n`, map: null });
  });

  test('nothing else does: a query, a virtual id, another file', () => {
    expect(transformOf('', '/p/x.fud?client')).toBeNull();
    expect(transformOf('', '\0virtual.fud')).toBeNull();
    expect(transformOf('', '/p/x.ts')).toBeNull();
  });
});

describe('the fudic environment', () => {
  test('is happy-dom transformed by the SSR path', () => {
    expect(environment.name).toBe('fudic');
    expect(environment.viteEnvironment).toBe('ssr');
    expect(typeof environment.setup).toBe('function');
  });

  test('gives the scope a new window when asked, and leaves the last one to the teardown (BUG-51)', async () => {
    const global: Record<PropertyKey, unknown> = { Request: 'node', Response: 'node', Headers: 'node' };
    const env = await environment.setup(global as Record<string, unknown>, {});
    const first = global['document'] as Document;
    const registry = global['customElements'] as CustomElementRegistry;
    registry.define('x-renewed', class extends (global['HTMLElement'] as typeof HTMLElement) {});

    await (global[RENEW_WINDOW] as () => Promise<void>)();

    // A new document and a registry where the tag of the last file is no longer defined.
    expect(global['document']).not.toBe(first);
    expect((global['customElements'] as CustomElementRegistry).get('x-renewed')).toBeUndefined();
    // Node's fetch primitives, put back over the new window's too.
    expect([global['Request'], global['Response'], global['Headers']]).toEqual(['node', 'node', 'node']);

    await env.teardown(global as Record<string, unknown>);
    expect(RENEW_WINDOW in global).toBe(false);
    expect(global['document']).toBeUndefined();
  });

  test('keeps Node’s Request, Response and Headers over happy-dom’s', async () => {
    const global: Record<string, unknown> = { Request: 'node', Response: 'node', Headers: 'node' };
    const env = await environment.setup(global, {});
    expect([global['Request'], global['Response'], global['Headers']]).toEqual(['node', 'node', 'node']);
    expect(global['document']).toBeDefined();
    await env.teardown(global);
  });
});

describe('the contract of a .fudapi (SDD-60 §4.4)', () => {
  const resolveOf = (id: string, importer?: string): unknown =>
    (fudicTest()[3]!.resolveId as (id: string, importer?: string) => unknown)(id, importer);

  test('a generated module takes the one that is both the call and the contract', () => {
    expect(resolveOf('@fudic/http/contract', 'fudic:components/user-form')).toBe(CONTRACT);
    expect(basename(CONTRACT)).toMatch(/^contract\.[jt]s$/u);
    expect(existsSync(CONTRACT)).toBe(true);
  });

  test('anybody else keeps the real entry, and a generated module keeps its other imports', () => {
    expect(resolveOf('@fudic/http/contract', '/app/fudic-root.server.js')).toBeNull();
    expect(resolveOf('@fudic/http/contract')).toBeNull();
    expect(resolveOf('@fudic/forms/contract', 'fudic:components/user-form')).toBeNull();
  });
});

describe('a test in an app with locales (SDD-58 §4.6)', () => {
  type Resolved = { readonly id: string } | null;
  const posix = (path: string): string => path.replace(/\\/gu, '/');
  /** The plugin, its project read from `root`, and its `resolveId` over a resolver that answers `id`. */
  function resolverIn(root: string): (id: string, importer?: string) => Promise<unknown> {
    const plugin = fudicTest()[0]!;
    (plugin.configResolved as (config: { root: string }) => void)({ root });
    const context = { resolve: async (id: string): Promise<Resolved> => ({ id: posix(resolve(root, id)) }) };
    return async (id, importer) => (plugin.resolveId as (this: typeof context, id: string, importer?: string) => unknown).call(context, id, importer);
  }

  const conformance = fileURLToPath(new URL('./conformance', import.meta.url));
  const app = fileURLToPath(new URL('./app', import.meta.url));

  test('with two locales, imports what the test reads compiled for the first, as the pages it mounts are', async () => {
    const root = mkdtempSync(join(tmpdir(), 'fudic-testing-locales-'));
    writeFileSync(join(root, 'fudic.json'), JSON.stringify({ kind: 'app', locales: ['es', 'en'] }));
    const resolveIn = resolverIn(root);
    const at = posix(root);
    expect(await resolveIn('./c-if.fud', `${at}/conformance.test.ts`)).toBe(`${at}/c-if.fud?locale=es`);
    expect(await resolveIn('./c-blog.fixture.ts', `${at}/x.spec.mts`)).toBe(`${at}/c-blog.fixture.ts?locale=es`);
  });

  test('with one locale tags nothing, as the plugin does not: a mock reaches the server\'s module (SDD-71)', async () => {
    const at = posix(conformance);
    expect(await resolverIn(conformance)('./c-if.fud', `${at}/conformance.test.ts`)).toBeNull();
  });

  test('without fudic.json, or with one that cannot be read, tags nothing either', async () => {
    const bare = mkdtempSync(join(tmpdir(), 'fudic-testing-bare-'));
    expect(await resolverIn(bare)('./x.fud', `${posix(bare)}/a.test.ts`)).toBeNull();
    const broken = mkdtempSync(join(tmpdir(), 'fudic-testing-broken-'));
    writeFileSync(join(broken, 'fudic.json'), '{');
    expect(await resolverIn(broken)('./x.fud', `${posix(broken)}/a.test.ts`)).toBeNull();
  });

  test('and leaves alone what is not a test, and every import of an app without locales', async () => {
    const resolveIn = resolverIn(conformance);
    expect(await resolveIn('./c-if.fud', `${conformance}/parts/c-card.fud`)).toBeNull();
    expect(await resolveIn('./c-if.fud')).toBeNull();
    expect(await resolverIn(app)('./x.fud', `${app}/a.test.ts`)).toBeNull();
  });
});

describe('what INLINE hands to vitest carries its sources (hallazgos 79 and 147)', () => {
  // A package vitest transforms is read through its source maps: without the sources inside them,
  // every test run warns "points to missing source files" once per module.
  const packages = INLINE.source.match(/testing\|[a-z|]+/u)![0].split('|');

  test.each(packages)('@fudic/%s is built with inlineSources', (name) => {
    // Read as text: a tsconfig may carry comments, which JSON.parse refuses.
    const config = readFileSync(fileURLToPath(new URL(`../../${name}/tsconfig.build.json`, import.meta.url)), 'utf8');
    expect(config).toMatch(/"inlineSources":\s*true/u);
  });

  test('the list is the one INLINE names', () => {
    expect(packages).toEqual(['testing', 'http', 'forms', 'di']);
  });
});
