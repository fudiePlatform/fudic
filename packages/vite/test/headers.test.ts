/**
 * SDD-84 §4.2: the three `.headers` in the build — as the manifest carries them, as dev serves
 * them, and the checks that need the output (criteria 13, 14, 18 and 19, the build's part).
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ASSETS_HEADERS_WITH_SW, HEADERS_TEMPLATES, readHeaders, type ConfigIo, type CspNeed, type HeadersRead } from '@fudic/config';
import { LINKER_NEEDS } from '@fudic/transport';
import {
  builtFilesOf,
  checkAssets,
  checkEmitted,
  acceptedHeadersOf,
  CSP_NEEDS_FILE,
  cspNeedsJson,
  dedupe,
  devHeadersOf,
  isHashedName,
  manifestHeadersOf,
  pageCspOf,
  policyOf,
  publicFilesOf,
  writeCspNeeds,
} from '../src/headers.js';

/** The headers of an app whose files are `files` (by name); the others, their templates. */
function app(files: Readonly<Record<string, string>> = {}, sw = true): HeadersRead {
  const io: ConfigIo = {
    exists: (path) => path.slice(path.lastIndexOf('/') + 1) in files,
    read: (path) => files[path.slice(path.lastIndexOf('/') + 1)]!,
  };
  return readHeaders('/app', io, { kind: 'app', sw });
}

const codes = (diagnostics: readonly { readonly code: string }[]): readonly string[] => diagnostics.map((d) => d.code);
const polyfill: CspNeed = { loads: 'inline-script', piece: 'the style polyfill' };
const policy: CspNeed = { loads: 'policy', policy: 'fudic', piece: 'the Trusted Types policy' };
const styles: CspNeed = { loads: 'inline-style', piece: 'the style modules' };
/** What a hydrating page of the template needs: its components' styles are `<style>` elements too. */
const hydrating: readonly CspNeed[] = [polyfill, policy, styles];

describe('what the manifest carries', () => {
  it('each file by name, and the rules of assets.headers most specific first', () => {
    const headers = manifestHeadersOf(app().config);
    expect(headers.page['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(headers.page['Content-Security-Policy']).toContain("script-src 'self' 'nonce-{nonce}'");
    expect(headers.sw).toEqual({ 'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-eval'" });
    // An app with a worker and no assets.headers reads as the template with one: what the worker
    // keeps (/assets/**, /_fudic/**) stays no-cache.
    expect(headers.assets.map((rule) => rule.pattern)).toEqual(['/fudic-main-*.js', '/fudic-boot-*.js', '/**']);
  });

  it('dev, without the page CSP nor HSTS; the rest as it is (criterion 28)', () => {
    const headers = devHeadersOf(manifestHeadersOf(app().config));
    expect(Object.keys(headers.page)).toEqual([
      'Referrer-Policy',
      'Cross-Origin-Opener-Policy',
      'Cross-Origin-Embedder-Policy',
      'Cross-Origin-Resource-Policy',
      'X-Content-Type-Options',
    ]);
    expect(headers.sw).toEqual(manifestHeadersOf(app().config).sw);
  });

  it('dev leaves out a line with an error, in any of the three files (finding 96)', () => {
    const read = app({
      'page.headers': 'Permissions-Policy: camera=none\nX-A: 1\n',
      'sw.headers': "Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-eval'\nPermissions-Policy: camera=none\n",
      'assets.headers': '/**\n  Permissions-Policy: camera=none\n  X-B: 2\n',
    });
    expect(codes(read.diagnostics)).toContain('FUD1543');
    const accepted = acceptedHeadersOf(read);
    expect(accepted.page.map((e) => e.name)).toEqual(['X-A']);
    expect(accepted.sw.map((e) => e.name)).toEqual(['Content-Security-Policy']);
    expect(accepted.assets[0]!.headers.map((e) => e.name)).toEqual(['X-B']);
    // Nothing wrong, nothing left out.
    expect(acceptedHeadersOf(app())).toEqual(app().config);
  });

  it('the page CSP, or none', () => {
    expect(pageCspOf(manifestHeadersOf(app().config))).toContain("'nonce-{nonce}'");
    expect(pageCspOf(manifestHeadersOf(app({ 'page.headers': 'X-A: 1\n' }).config))).toBeUndefined();
  });
});

describe('what the output needs (§3.4)', () => {
  it('reads the policy of the file, or of its template when there is none', () => {
    const written = 'Content-Security-Policy: script-src \'self\'\n';
    expect(policyOf(app({ 'page.headers': written }), 'page')!.directives.map((d) => d.name)).toEqual(['script-src']);
    expect(policyOf(app(), 'page')!.directives.map((d) => d.name)).toContain('trusted-types');
    expect(policyOf(app({ 'page.headers': 'X-A: 1\n' }), 'page')).toBeUndefined();
  });

  it('criterion 10, the build’s part: what hydrates and the policy does not let in is FUD1545', () => {
    const read = app({ 'page.headers': "Content-Security-Policy: script-src 'self'\n" });
    const [diagnostic] = checkEmitted(read, { page: [polyfill] });
    expect(diagnostic!.code).toBe('FUD1545');
    expect(diagnostic!.message).toContain('the style polyfill');
    expect(diagnostic!.file).toBe('page.headers');
  });

  it('criterion 13: sw.headers without unsafe-eval is FUD1548, naming the linker', () => {
    const read = app({ 'sw.headers': "Content-Security-Policy: script-src 'self'\n" });
    const found = checkEmitted(read, { page: hydrating, sw: LINKER_NEEDS });
    expect(codes(found)).toEqual(['FUD1548']);
    expect(found[0]!.message).toContain('the Service Worker linker');
  });

  it('criterion 14: tomorrow without touching code — a linker that needs nothing makes unsafe-eval FUD1556', () => {
    const found = checkEmitted(app(), { page: hydrating, sw: [] });
    expect(codes(found)).toEqual(['FUD1556']);
    expect(found[0]!.file).toBe('sw.headers');
    // And an app with no page that hydrates: the nonce is kept for nothing.
    expect(codes(checkEmitted(app(), { page: [], sw: LINKER_NEEDS }))).toContain('FUD1556');
  });

  it('the templates let in what the output needs, and an app with no worker checks no sw.headers', () => {
    expect(checkEmitted(app(), { page: hydrating, sw: LINKER_NEEDS })).toEqual([]);
    expect(checkEmitted(app({ 'sw.headers': "Content-Security-Policy: script-src 'self'\n" }), { page: hydrating })).toEqual([]);
  });

  it('leaves them for the editor, each once, by file', () => {
    expect(dedupe([polyfill, polyfill, ...LINKER_NEEDS])).toEqual([polyfill, ...LINKER_NEEDS]);
    expect(JSON.parse(cspNeedsJson({ page: [polyfill, polyfill], sw: LINKER_NEEDS }))).toEqual({
      'page.headers': [polyfill],
      'sw.headers': LINKER_NEEDS,
    });
    expect(JSON.parse(cspNeedsJson({ page: [] }))).toEqual({ 'page.headers': [] });
    const root = mkdtempSync(join(tmpdir(), 'fudic-needs-'));
    writeCspNeeds(root, { page: [polyfill] });
    expect(JSON.parse(readFileSync(join(root, CSP_NEEDS_FILE), 'utf8'))).toEqual({ 'page.headers': [polyfill] });
    // The same needs again write nothing: dev renders every page through here, and each write
    // woke the watchers of the project (finding 172). New ones are written.
    const written = statSync(join(root, CSP_NEEDS_FILE)).mtimeMs;
    utimesSync(join(root, CSP_NEEDS_FILE), new Date(0), new Date(0));
    writeCspNeeds(root, { page: [polyfill] });
    expect(statSync(join(root, CSP_NEEDS_FILE)).mtimeMs).toBe(0);
    writeCspNeeds(root, { page: [polyfill, policy] });
    expect(statSync(join(root, CSP_NEEDS_FILE)).mtimeMs).toBeGreaterThanOrEqual(written);
    rmSync(root, { recursive: true, force: true });
  });
});

describe('assets.headers against the build (§3.4)', () => {
  const files = builtFilesOf(['assets/main-1a2B3c4D.js', 'fudic-boot.js', 'index.html'], ['/favicon.ico', '/fonts/a.woff2']);
  const rules = (text: string) => app({ 'assets.headers': text }).config.assets;

  it('names the build’s files, hashed by their name, the public ones never', () => {
    expect(files).toEqual([
      { path: '/assets/main-1a2B3c4D.js', hashed: true },
      { path: '/fudic-boot.js', hashed: false },
      { path: '/index.html', hashed: false },
      { path: '/favicon.ico', hashed: false },
      { path: '/fonts/a.woff2', hashed: false },
    ]);
    expect(isHashedName('assets/x-routes')).toBe(false);
    expect(isHashedName('.hidden-12345678')).toBe(true);
    expect(isHashedName('assets/app-adjuntos-CXRWQ5TD.js.map')).toBe(true);
    expect(isHashedName('assets/h/di-owner.ioc-Cgv3q_WR.js')).toBe(true);
    expect(isHashedName('logo.svg')).toBe(false);
    // The runtime keeps its names under a folder with the hash: that folder changes instead.
    expect(isHashedName('_fudic/0.0.1-689426ec/core/effect.js')).toBe(true);
    expect(isHashedName('_fudic/0.0.1/core/effect.js')).toBe(false);
  });

  it("the runtime under /_fudic/** takes immutable without FUD1552, and fudic's paths this build lacks are no FUD1553", () => {
    const runtime = builtFilesOf(['_fudic/0.0.1-689426ec/core/effect.js', 'assets/main-1a2B3c4D.js'], []);
    expect(checkAssets(rules(HEADERS_TEMPLATES.assets), runtime, null)).toEqual([]);
    expect(codes(checkAssets(rules('/nada-*.js\n  X-A: 1\n/fudic-main-*.js\n  X-A: 1\n'), runtime, null))).toEqual(['FUD1553']);
  });

  it('each template says nothing for its app: without a worker, and with one', () => {
    expect(checkAssets(rules(HEADERS_TEMPLATES.assets), files, null)).toEqual([]);
    const worker = { shell: ['/fudic-boot.js'], cacheFirst: ['/assets/**'], runtime: '/_fudic/' };
    expect(checkAssets(rules(ASSETS_HEADERS_WITH_SW), files, worker)).toEqual([]);
    // The template without one, in an app with one: /assets/** and /_fudic/** would be kept twice.
    expect(codes(checkAssets(rules(HEADERS_TEMPLATES.assets), files, worker))).toEqual(['FUD1551', 'FUD1551']);
  });

  it('a long cache on what the worker keeps is FUD1551, on the rule; no-cache there is right', () => {
    const text = '/**\n  Cache-Control: no-cache\n/assets/**\n  Cache-Control: public, max-age=31536000, immutable\n';
    const found = checkAssets(rules(text), files, { shell: [], cacheFirst: ['/assets/**'] });
    expect(codes(found)).toEqual(['FUD1551']);
    expect(found[0]!.message).toContain('immutable on /assets/** keeps /assets/main-1a2B3c4D.js twice');
    expect(text.slice(found[0]!.span!.start, found[0]!.span!.end)).toBe('/assets/**');
    // A day of max-age on a hashed shell entry too; no worker, nothing.
    const shell = checkAssets(rules('/**\n  Cache-Control: max-age=86400\n/fudic-boot.js\n  Cache-Control: no-cache\n'), files, { shell: ['/assets/main-1a2B3c4D.js'], cacheFirst: [] });
    expect(codes(shell)).toEqual(['FUD1551', 'FUD1552']);
    expect(checkAssets(rules(text), files, null)).toEqual([]);
    expect(checkAssets(rules('/**\n  Cache-Control: no-cache\n'), files, { shell: [], cacheFirst: ['/assets/**'] })).toEqual([]);
  });

  it('the runtime the worker keeps, with a long cache, is FUD1551 though the build does not emit it', () => {
    const text = '/**\n  Cache-Control: no-cache\n/_fudic/**\n  Cache-Control: public, max-age=31536000, immutable\n';
    const found = checkAssets(rules(text), files, { shell: [], cacheFirst: [], runtime: '/_fudic/' });
    expect(codes(found)).toEqual(['FUD1551']);
    expect(found[0]!.message).toContain('/_fudic/');
    // Without a published runtime the worker keeps none of it.
    expect(checkAssets(rules(text), files, { shell: [], cacheFirst: [] })).toEqual([]);
  });

  it('criterion 19: immutable on /** is FUD1552, naming a file without a hash; /nada/** is FUD1553', () => {
    const found = checkAssets(rules('/**\n  Cache-Control: public, immutable\n/nada/**\n  X-A: 1\n'), files, null);
    expect(codes(found)).toEqual(['FUD1552', 'FUD1553']);
    expect(found[0]!.message).toContain('/fudic-boot.js');
    // A day or more of max-age is long too; less is not.
    expect(codes(checkAssets(rules('/**\n  Cache-Control: max-age=86400\n'), files, null))).toEqual(['FUD1552']);
    expect(checkAssets(rules('/**\n  Cache-Control: max-age=600\n'), files, null)).toEqual([]);
  });

  it('a rule that sends nothing, or other headers only, is not a cache to check', () => {
    expect(checkAssets(rules('/**\n  Cache-Control: no-cache\n/legacy.js\n  Cache-Control:\n'), [{ path: '/legacy.js', hashed: false }], null)).toEqual([]);
    expect(checkAssets(rules('/**\n  X-A: 1\n'), files, null)).toEqual([]);
  });

  it('lists the public directory, nested, with forward slashes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fudic-public-'));
    mkdirSync(join(dir, 'fonts'));
    writeFileSync(join(dir, 'favicon.ico'), '');
    writeFileSync(join(dir, 'fonts', 'a.woff2'), '');
    expect([...publicFilesOf(dir)].sort()).toEqual(['/favicon.ico', '/fonts/a.woff2']);
    expect(publicFilesOf('')).toEqual([]);
    expect(publicFilesOf(join(dir, 'none'))).toEqual([]);
  });
});
