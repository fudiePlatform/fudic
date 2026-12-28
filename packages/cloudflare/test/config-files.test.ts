/**
 * SDD-92 §3.5, §3.8, §4.4, criteria 14 and 18: what `prepare` writes from the config — the plan's
 * limits, `_headers` in Cloudflare's format, and `wrangler.json` from the developer's file.
 */

import { describe, expect, it } from 'vitest';
import type { HeaderPlan } from '@fudic/deploy';
import { checkOptions } from '@fudic/deploy/host';
import { bytesOf, FREE_LIMITS, limitsOf, MAX_ASSET_SIZE, SCHEMA } from '../src/connector/limits.js';
import { cloudflareOrder, cloudflarePattern, headersFile, MAX_LINE, MAX_RULES } from '../src/connector/headers-file.js';
import { bucketOf, DEFAULT_COMPATIBILITY_DATE, environmentsOf, ownedClashes, UPLOADS_BINDING, workerOf, wranglerConfig } from '../src/connector/wrangler-config.js';

const MB = 1024 * 1024;

describe('the limits of deploy.cloudflare', () => {
  it('the free plans’ by default, and the largest file Cloudflare serves', () => {
    expect(FREE_LIMITS).toEqual({ body: 100 * MB, workerSize: 3 * MB, files: 20_000 });
    expect(limitsOf({})).toEqual(FREE_LIMITS);
    expect(limitsOf({ limits: {} })).toEqual(FREE_LIMITS);
    expect(MAX_ASSET_SIZE).toBe(25 * MB);
  });

  it('sizes as bytes or with a unit, any case, with decimals', () => {
    expect(limitsOf({ limits: { body: '200mb', workerSize: '10MB', files: 100_000 } })).toEqual({ body: 200 * MB, workerSize: 10 * MB, files: 100_000 });
    expect(bytesOf(1234)).toBe(1234);
    expect(bytesOf(' 1.5 gb ')).toBe(1.5 * 1024 * MB);
    expect(bytesOf('512kb')).toBe(512 * 1024);
    expect(bytesOf('1000')).toBe(1000);
  });

  it('the schema: what it takes and what it refuses (FUD0725 with the path)', () => {
    const check = (options: Record<string, unknown>) => checkOptions({ target: 'cloudflare', group: 'g', options }, SCHEMA).map((d) => d.message);
    expect(check({ limits: { body: '200mb', workerSize: 3_000_000, files: 1 } })).toEqual([]);
    expect(check({ limits: { body: '200 tb' } })[0]).toContain('deploy.cloudflare.limits.body');
    expect(check({ limits: { files: 0 } })[0]).toContain('deploy.cloudflare.limits.files');
    expect(check({ limits: { other: 1 } })[0]).toContain('deploy.cloudflare.limits.other');
    expect(check({ limit: {} })[0]).toContain('deploy.cloudflare.limit');
  });
});

describe('_headers (criterion 18)', () => {
  const plan = (rules: HeaderPlan['rules']): HeaderPlan => ({ rules, diagnostics: [] });

  it('** is *; rules in Cloudflare’s order, each clearing first what an earlier one writes, so only the most specific goes out', () => {
    const { text, diagnostics } = headersFile(
      plan([
        { pattern: '/assets/**', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' } },
        { pattern: '/**', headers: { 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' } },
      ]),
      'g',
      ['/', '/assets/a.js'],
    );
    expect(diagnostics).toEqual([]);
    expect(text).toBe(
      '/*\n  Cache-Control: no-cache\n  X-Content-Type-Options: nosniff\n/assets/*\n  ! Cache-Control\n  Cache-Control: public, max-age=31536000, immutable\n',
    );
    expect(cloudflarePattern('/a/**/b/**')).toBe('/a/*/b/*');
  });

  it('Cloudflare’s order: the paths, byte by byte (`*` before any letter, a path before its own `*`)', () => {
    expect(['/docs', '/:fudic*', '/', '/*', '/assets/*'].sort(cloudflareOrder)).toEqual(['/', '/*', '/:fudic*', '/assets/*', '/docs']);
  });

  it('a header turned off is only its `! Name`; with nothing earlier to clear, the rule is left out and not counted', () => {
    const { text, diagnostics } = headersFile(
      plan([
        { pattern: '/bare', headers: { Link: '' } },
        { pattern: '/quiet', headers: { 'X-None': '' } },
        { pattern: '/**', headers: { link: '</a.js>; rel=modulepreload' } },
      ]),
      'g',
      ['/bare', '/quiet', '/x'],
    );
    expect(text).toBe('/*\n  link: </a.js>; rel=modulepreload\n/bare\n  ! Link\n');
    expect(diagnostics).toEqual([]);
    expect(headersFile(plan([]), 'g', ['/']).text).toBe('');
  });

  it('an app’s home sorts before its <base>*: what it also writes goes to <base>:fudic*, everything under the base but the base', () => {
    const LINK_HOME = '</fudic-main-home.js>; rel=modulepreload';
    const LINK_APP = '</fudic-main-app.js>; rel=modulepreload';
    const { text, diagnostics } = headersFile(
      plan([
        { pattern: '/', headers: { Link: LINK_HOME } },
        { pattern: '/docs/', headers: { Link: '' } },
        { pattern: '/docs/**', headers: { 'X-App': 'docs', Link: LINK_APP } },
        { pattern: '/**', headers: { 'X-App': 'site', Link: LINK_APP } },
      ]),
      'g',
      ['/', '/about', '/docs/', '/docs/cli', '/logo.svg'],
    );
    expect(diagnostics).toEqual([]);
    expect(text).toBe(
      [
        '/',
        `  Link: ${LINK_HOME}`,
        '/*',
        '  X-App: site',
        '/:fudic*',
        '  ! Link',
        `  Link: ${LINK_APP}`,
        '/docs/',
        '  ! Link',
        '/docs/*',
        '  ! X-App',
        '  X-App: docs',
        '/docs/:fudic*',
        '  ! Link',
        `  Link: ${LINK_APP}`,
        '',
      ].join('\n'),
    );
  });

  it('a file in a folder that sorts before <base>:fudic* gets its own value after it, at <base>:fudic/<file>', () => {
    const HOME = { pattern: '/', headers: { Link: '</home.js>' } };
    const APP = { pattern: '/**', headers: { Link: '</app.js>' } };
    const served = ['/', '/.well-known/ard.json', '/.well-known/as-app.json', '/about', '/docs/a'];
    const rules = plan([{ pattern: '/.well-known/as-app.json', headers: { Link: '</app.js>' } }, { pattern: '/.well-known/**', headers: { Link: '', 'X-Kind': 'known' } }, HOME, APP]);
    const { text, diagnostics } = headersFile(rules, 'g', served);
    expect(diagnostics).toEqual([]);
    expect(text).toContain('/:fudic*\n  ! Link\n  Link: </app.js>\n/:fudic/ard.json\n  ! Link\n');
    expect(text).toContain('/.well-known/*\n  ! Link\n  X-Kind: known\n');
    // Its value is already the general one: no rule of its own.
    expect(text).not.toContain('/:fudic/as-app.json');
    // A file with another value, not only turned off.
    const other = headersFile(plan([{ pattern: '/.a/x', headers: { Link: '</x.js>' } }, HOME, APP]), 'g', ['/', '/.a/x', '/about']);
    expect(other.diagnostics).toEqual([]);
    expect(other.text).toContain('/:fudic/x\n  ! Link\n  Link: </x.js>\n');
    // The same name in another folder would get that value too: said, not published.
    expect(headersFile(rules, 'g', [...served, '/docs/ard.json']).diagnostics.map((d) => d.code)).toEqual(['FUD1612']);
  });

  it('a path that sorts before the rule it overrides is FUD1612, with the first one and how many more', () => {
    const rules = plan([
      { pattern: '/', headers: { Link: '</home.js>' } },
      { pattern: '/2fa', headers: { Link: '</2fa.js>' } },
      { pattern: '/3d', headers: { Link: '</3d.js>' } },
      { pattern: '/**', headers: { Link: '</app.js>' } },
    ]);
    const found = headersFile(rules, 'tienda', ['/', '/2fa', '/3d', '/about']).diagnostics;
    expect(found.map((d) => d.code)).toEqual(['FUD1612']);
    expect(found[0]!.message).toContain('in group "tienda", Cloudflare applies the rules of _headers in the order of their paths and would send /2fa another link (and 1 more)');
    expect(headersFile(rules, 'tienda', ['/2fa']).diagnostics[0]!.message).toContain('would send /2fa another link: give');
  });

  it(`criterion 18: ${MAX_RULES + 1} rules is FUD1612; ${MAX_RULES} is not`, () => {
    const rules = (n: number) => Array.from({ length: n }, (_, i) => ({ pattern: `/p${i}`, headers: { 'X-A': '1' } }));
    expect(headersFile(plan(rules(MAX_RULES)), 'g', []).diagnostics).toEqual([]);
    const over = headersFile(plan(rules(MAX_RULES + 1)), 'tienda', []).diagnostics;
    expect(over.map((d) => d.code)).toEqual(['FUD1612']);
    expect(over[0]!.message).toContain('group "tienda" need 101 rules in _headers, and Cloudflare takes 100');
  });

  it('a Link that does not fit loses its last hints, and the page is served with the ones that do', () => {
    const hints = Array.from({ length: 40 }, (_, i) => `</_fudic/0.1.1-92903355/core/module-${i}.js>; rel=modulepreload; fetchpriority=low`);
    const { text, diagnostics } = headersFile(plan([{ pattern: '/a', headers: { Link: hints.join(', ') } }]), 'g', ['/a']);
    expect(diagnostics).toEqual([]);
    const line = text.split('\n')[1]!.trim();
    const kept = line.slice('Link: '.length).split(', ');
    expect(kept).toEqual(hints.slice(0, kept.length));
    expect(line.length).toBeLessThanOrEqual(MAX_LINE);
    expect(line.length + hints[kept.length]!.length + 2).toBeGreaterThan(MAX_LINE);
  });

  it(`criterion 18: a line of ${MAX_LINE + 1} characters is FUD1612 naming its rule; ${MAX_LINE} is not`, () => {
    const line = (n: number) => 'x'.repeat(n - 'X-Long: '.length);
    expect(headersFile(plan([{ pattern: '/a', headers: { 'X-Long': line(MAX_LINE) } }]), 'g', []).diagnostics).toEqual([]);
    const over = headersFile(plan([{ pattern: '/a/**', headers: { 'X-Long': line(MAX_LINE + 1) } }]), 'g', []).diagnostics;
    expect(over.map((d) => d.code)).toEqual(['FUD1612']);
    expect(over[0]!.message).toContain('a header of /a/* in group "g" is a line of 2001 characters');
  });
});

describe('wrangler.json', () => {
  const OWN = { group: 'tienda', workerFirst: [], uploads: false, sourcemaps: false };

  it('criterion 14: a key of fudic’s written with another value is FUD1611, each', () => {
    const found = ownedClashes(
      {
        name: 'other',
        main: 'src/index.ts',
        assets: { directory: 'public' },
        upload_source_maps: true,
        r2_buckets: [{ binding: UPLOADS_BINDING, bucket_name: 'mine' }],
      },
      OWN,
      'wrangler.jsonc',
    );
    expect(found.map((d) => d.code)).toEqual(['FUD1611', 'FUD1611', 'FUD1611', 'FUD1611', 'FUD1611']);
    expect(found.map((d) => d.message).join('\n')).toMatch(/name[\s\S]*main[\s\S]*assets[\s\S]*upload_source_maps[\s\S]*FUDIC_UPLOADS/u);
  });

  it('the same values, or none: nothing to say', () => {
    expect(ownedClashes({}, OWN, 'w')).toEqual([]);
    expect(
      ownedClashes({ name: 'tienda', upload_source_maps: false, r2_buckets: [{ binding: UPLOADS_BINDING, bucket_name: bucketOf('tienda') }, { binding: 'OTHER' }] }, OWN, 'w'),
    ).toEqual([]);
    expect(ownedClashes({ r2_buckets: 'not a list' }, OWN, 'w')).toEqual([]);
  });

  it('the developer’s keys, and fudic’s: name, main, the date by default, the flags added once, assets', () => {
    const config = wranglerConfig({ vars: { A: '1' }, compatibility_flags: ['nodejs_compat', 'mine'], routes: ['x.dev/*'] }, OWN);
    expect(config).toEqual({
      vars: { A: '1' },
      routes: ['x.dev/*'],
      name: 'tienda',
      main: 'worker.mjs',
      compatibility_date: DEFAULT_COMPATIBILITY_DATE,
      compatibility_flags: ['nodejs_compat', 'mine'],
      assets: { directory: 'assets', binding: 'ASSETS', html_handling: 'auto-trailing-slash', not_found_handling: 'none' },
      upload_source_maps: false,
    });
    expect(wranglerConfig({ compatibility_date: '2027-01-01' }, OWN)['compatibility_date']).toBe('2027-01-01');
    // A date that is not one: the default.
    expect(wranglerConfig({ compatibility_date: 20261201 }, OWN)['compatibility_date']).toBe(DEFAULT_COMPATIBILITY_DATE);
  });

  it('enable_request_signal only for a date before it became the default (2026-11-17)', () => {
    expect(wranglerConfig({ compatibility_date: '2026-11-16' }, OWN)['compatibility_flags']).toEqual(['nodejs_compat', 'enable_request_signal']);
    expect(wranglerConfig({ compatibility_date: '2026-11-17' }, OWN)['compatibility_flags']).toEqual(['nodejs_compat']);
    expect(wranglerConfig({ compatibility_date: '2026-11-16', compatibility_flags: ['enable_request_signal'] }, OWN)['compatibility_flags']).toEqual(['enable_request_signal', 'nodejs_compat']);
  });

  it('the pages that kept their token go to the Worker first; uploads add their bucket beside the developer’s', () => {
    const config = wranglerConfig(
      { r2_buckets: [{ binding: 'PHOTOS', bucket_name: 'photos' }, { binding: UPLOADS_BINDING, bucket_name: 'tienda-uploads' }] },
      { group: 'tienda', workerFirst: ['/cuenta'], uploads: true, sourcemaps: false },
    );
    expect((config['assets'] as Record<string, unknown>)['run_worker_first']).toEqual(['/cuenta']);
    expect(config['r2_buckets']).toEqual([
      { binding: 'PHOTOS', bucket_name: 'photos' },
      { binding: UPLOADS_BINDING, bucket_name: 'tienda-uploads' },
    ]);
    // The developer's buckets stay without uploads; none at all, no key.
    expect(wranglerConfig({ r2_buckets: [{ binding: 'PHOTOS', bucket_name: 'photos' }] }, OWN)['r2_buckets']).toEqual([{ binding: 'PHOTOS', bucket_name: 'photos' }]);
    expect(wranglerConfig({}, OWN)).not.toHaveProperty('r2_buckets');
  });
});

describe('the Worker’s source maps, as the apps’ build.sourcemap says (finding 154)', () => {
  const MAPS = { group: 'tienda', workerFirst: [], uploads: false, sourcemaps: true };
  const NONE = { ...MAPS, sourcemaps: false };

  it('they go up only when an app asks for maps, at the top and in each environment', () => {
    const asked = wranglerConfig({ env: { staging: {} } }, MAPS);
    expect(asked['upload_source_maps']).toBe(true);
    expect((asked['env'] as Record<string, Record<string, unknown>>)['staging']!['upload_source_maps']).toBe(true);
    const not = wranglerConfig({ env: { staging: {} } }, NONE);
    expect(not['upload_source_maps']).toBe(false);
    expect((not['env'] as Record<string, Record<string, unknown>>)['staging']!['upload_source_maps']).toBe(false);
  });

  it('the Wrangler file saying otherwise is FUD1611, with what build.sourcemap says; saying the same, nothing', () => {
    const top = ownedClashes({ upload_source_maps: true }, NONE, 'wrangler.jsonc');
    expect(top.map((d) => d.code)).toEqual(['FUD1611']);
    expect(top[0]!.message).toContain("false, as build.sourcemap of the group's apps says");
    const env = ownedClashes({ env: { staging: { upload_source_maps: false } } }, MAPS, 'wrangler.jsonc');
    expect(env[0]!.message).toContain('env.staging.upload_source_maps');
    expect(env[0]!.message).toContain("true, as build.sourcemap of the group's apps says");
    expect(ownedClashes({ upload_source_maps: true, env: { staging: { upload_source_maps: true } } }, MAPS, 'w')).toEqual([]);
  });
});

describe('wrangler.json by environment (SDD-94 §4.3, criterion 5)', () => {
  const OWN = { group: 'tienda', workerFirst: ['/cuenta'], uploads: true, sourcemaps: false };
  const ASSETS = {
    directory: 'assets',
    binding: 'ASSETS',
    html_handling: 'auto-trailing-slash',
    not_found_handling: 'none',
    run_worker_first: ['/cuenta'],
  };

  it('the Worker and the bucket of an environment', () => {
    expect(workerOf('tienda')).toBe('tienda');
    expect(workerOf('tienda', 'staging')).toBe('tienda-staging');
    expect(bucketOf('tienda')).toBe('tienda-uploads');
    expect(bucketOf('tienda', 'staging')).toBe('tienda-uploads-staging');
  });

  it('environmentsOf: the blocks of env that are objects; none without env, or with one that is not an object', () => {
    expect(environmentsOf({ env: { staging: { vars: {} }, broken: 3, list: [] } })).toEqual({ staging: { vars: {} } });
    expect(environmentsOf({})).toEqual({});
    expect(environmentsOf({ env: [] })).toEqual({});
    expect(environmentsOf({ env: null })).toEqual({});
  });

  it('each environment written whole: the developer’s keys, and every one of fudic’s, so nothing depends on what Wrangler inherits', () => {
    const config = wranglerConfig(
      {
        compatibility_date: '2026-12-01',
        compatibility_flags: ['mine'],
        vars: { STAGE: 'prod' },
        env: {
          staging: { vars: { STAGE: 'staging' }, routes: ['staging.x.dev/*'], r2_buckets: [{ binding: 'PHOTOS', bucket_name: 'photos-staging' }] },
          qa: { compatibility_date: '2026-11-16', compatibility_flags: ['qa-flag'] },
        },
      },
      OWN,
    );
    expect(config['name']).toBe('tienda');
    expect((config['env'] as Record<string, unknown>)['staging']).toEqual({
      vars: { STAGE: 'staging' },
      routes: ['staging.x.dev/*'],
      name: 'tienda-staging',
      main: 'worker.mjs',
      // The top's date and flags, when the environment says none.
      compatibility_date: '2026-12-01',
      compatibility_flags: ['mine', 'nodejs_compat'],
      assets: ASSETS,
      upload_source_maps: false,
      r2_buckets: [
        { binding: 'PHOTOS', bucket_name: 'photos-staging' },
        { binding: UPLOADS_BINDING, bucket_name: 'tienda-uploads-staging' },
      ],
    });
    // Its own date and flags, when it says them; the flag of its date added.
    expect((config['env'] as Record<string, Record<string, unknown>>)['qa']).toMatchObject({
      name: 'tienda-qa',
      compatibility_date: '2026-11-16',
      compatibility_flags: ['qa-flag', 'nodejs_compat', 'enable_request_signal'],
      r2_buckets: [{ binding: UPLOADS_BINDING, bucket_name: 'tienda-uploads-qa' }],
    });
  });

  it('without env, no env key; an env with no block in it is left as the developer wrote it, for Wrangler to say', () => {
    expect(wranglerConfig({}, OWN)).not.toHaveProperty('env');
    expect(wranglerConfig({ env: { x: 1 } }, OWN)['env']).toEqual({ x: 1 });
  });

  it('FUD1611 inside each env, named env.<name>.<key>; the same values, nothing to say', () => {
    const found = ownedClashes(
      {
        env: {
          staging: {
            name: 'tienda',
            main: 'src/index.ts',
            assets: {},
            upload_source_maps: true,
            r2_buckets: [{ binding: UPLOADS_BINDING, bucket_name: 'tienda-uploads' }],
          },
        },
      },
      OWN,
      'wrangler.jsonc',
    );
    expect(found.map((d) => d.code)).toEqual(['FUD1611', 'FUD1611', 'FUD1611', 'FUD1611', 'FUD1611']);
    const text = found.map((d) => d.message).join('\n');
    expect(text).toMatch(/env\.staging\.name[\s\S]*env\.staging\.main[\s\S]*env\.staging\.assets[\s\S]*env\.staging\.upload_source_maps[\s\S]*env\.staging\.FUDIC_UPLOADS/u);
    expect(text).toContain('"tienda-staging", the group and its environment');
    expect(text).toContain('the bucket "tienda-uploads-staging"');
    expect(
      ownedClashes(
        { env: { staging: { name: 'tienda-staging', upload_source_maps: false, r2_buckets: [{ binding: UPLOADS_BINDING, bucket_name: 'tienda-uploads-staging' }] } } },
        OWN,
        'w',
      ),
    ).toEqual([]);
  });
});
