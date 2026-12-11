/** SDD-84 §3.7: the app's headers as the manifest carries them, and the rule of `assets.headers`. */

import { describe, expect, it } from 'vitest';
import {
  assetDecisionsFor,
  assetHeadersFor,
  fillPlaceholders,
  globMatches,
  hashPolicy,
  orderAssetRules,
  pageHeadersFor,
  staticPageHeadersFor,
  PLACEHOLDERS,
  wantsNonce,
  type ManifestHeaders,
  type PageHashes,
} from '../src/headers.js';
import { LINKER_NEEDS } from '../src/linker.js';
import { HEADERS } from './helpers.js';

const NO_NONCE: ManifestHeaders = { ...HEADERS, page: { 'Content-Security-Policy': "script-src 'self' 'unsafe-inline'" } };

describe('placeholders', () => {
  it('has one today, the nonce', () => {
    expect(PLACEHOLDERS).toEqual(['nonce']);
  });

  it('fills every {nonce} and leaves the text alone without a value', () => {
    expect(fillPlaceholders("script-src 'nonce-{nonce}'; style-src 'nonce-{nonce}'", { nonce: 'abc' })).toBe(
      "script-src 'nonce-abc'; style-src 'nonce-abc'",
    );
    expect(fillPlaceholders("script-src 'nonce-{nonce}'", {})).toBe("script-src 'nonce-{nonce}'");
  });

  it('asks for a nonce only when some page value holds {nonce}', () => {
    expect(wantsNonce(HEADERS)).toBe(true);
    expect(wantsNonce(NO_NONCE)).toBe(false);
  });

  it('gives the page headers of one response, filled', () => {
    const headers = pageHeadersFor(HEADERS, { nonce: 'n1' });
    expect(headers.get('content-security-policy')).toContain("'nonce-n1'");
    expect(headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(headers.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(headers.get('strict-transport-security')).toContain('max-age=63072000');
  });
});

describe('assets.headers', () => {
  it('matches `*` inside a segment and `**` across them', () => {
    expect(globMatches('/assets/**', '/assets/a/b.png')).toBe(true);
    expect(globMatches('/fonts/*', '/fonts/a.woff2')).toBe(true);
    expect(globMatches('/fonts/*', '/fonts/a/b.woff2')).toBe(false);
    expect(globMatches('/**', '/favicon.ico')).toBe(true);
    expect(globMatches('/a.b', '/aXb')).toBe(false);
  });

  it('orders a path without wildcards first, then by literal characters, a tie in file order', () => {
    const rules = [{ pattern: '/**' }, { pattern: '/a/*' }, { pattern: '/b/*' }, { pattern: '/legacy.js' }, { pattern: '/assets/**' }];
    expect(orderAssetRules(rules).map((r) => r.pattern)).toEqual(['/legacy.js', '/assets/**', '/a/*', '/b/*', '/**']);
  });

  it('takes each header from the most specific rule that matches, by name in any case', () => {
    const headers: ManifestHeaders = {
      ...HEADERS,
      assets: orderAssetRules([
        { pattern: '/**', headers: { 'Cache-Control': 'no-cache', 'X-Frame': 'deny' } },
        { pattern: '/assets/**', headers: { 'cache-control': 'public, max-age=31536000, immutable' } },
        { pattern: '/legacy.js', headers: { 'Cache-Control': '' } },
      ]),
    };
    expect(assetHeadersFor(headers, '/assets/x-1a2b.js')).toEqual({ 'cache-control': 'public, max-age=31536000, immutable', 'X-Frame': 'deny' });
    expect(assetHeadersFor(headers, '/favicon.ico')).toEqual({ 'Cache-Control': 'no-cache', 'X-Frame': 'deny' });
    // An empty value sends nothing, and says so to whoever has to stop the host's own.
    expect(assetHeadersFor(headers, '/legacy.js')).toEqual({ 'X-Frame': 'deny' });
    expect(assetDecisionsFor(headers, '/legacy.js')).toEqual({ 'Cache-Control': '', 'X-Frame': 'deny' });
  });
});

describe('the linker', () => {
  it('declares that it evaluates text (SDD-84 §3.4)', () => {
    expect(LINKER_NEEDS).toEqual([{ loads: 'eval', piece: 'the Service Worker linker' }]);
  });
});

describe('the headers of a prerendered page served as it is (finding 107)', () => {
  const HASHES: PageHashes = { scripts: ["'sha256-s'"], styles: ["'sha256-c'"], external: false, own: false, origins: [] };

  it("fills 'nonce-{nonce}' of each directive with the hashes it proves its elements with", () => {
    const csp =
      "default-src 'nonce-{nonce}'; script-src 'nonce-{nonce}' 'strict-dynamic'; script-src-elem 'nonce-{nonce}'; " +
      "style-src 'self' 'nonce-{nonce}'; style-src-elem 'nonce-{nonce}'; img-src 'self'";
    expect(hashPolicy(csp, HASHES)).toBe(
      "default-src 'sha256-s' 'sha256-c'; script-src 'sha256-s' 'strict-dynamic'; script-src-elem 'sha256-s'; " +
        "style-src 'self' 'sha256-c'; style-src-elem 'sha256-c'; img-src 'self'",
    );
  });

  it("drops 'unsafe-inline' where no hash is left, which the nonce kept ignored", () => {
    const none = { scripts: [], styles: [], external: false, own: false, origins: [] };
    expect(hashPolicy("script-src 'nonce-{nonce}' 'unsafe-inline' https:; style-src-attr 'unsafe-inline'", none)).toBe(
      "script-src https:; style-src-attr 'unsafe-inline'",
    );
    expect(hashPolicy("script-src-attr 'nonce-{nonce}'", HASHES)).toBe('script-src-attr');
  });

  it('gives every page header, the CSP and its report-only one with hashes', () => {
    const headers = staticPageHeadersFor(
      {
        ...HEADERS,
        page: {
          'Content-Security-Policy': "script-src 'nonce-{nonce}'",
          'Content-Security-Policy-Report-Only': "style-src 'nonce-{nonce}'",
          'Referrer-Policy': 'no-referrer',
        },
      },
      HASHES,
    )!;
    expect(headers.get('content-security-policy')).toBe("script-src 'sha256-s'");
    expect(headers.get('content-security-policy-report-only')).toBe("style-src 'sha256-c'");
    expect(headers.get('referrer-policy')).toBe('no-referrer');
  });

  const page = (csp: string): ManifestHeaders => ({ ...HEADERS, page: { 'Content-Security-Policy': csp } });

  it("SDD-93 task 31: a script of its own origin goes in by 'self'; behind 'strict-dynamic', only with its nonce", () => {
    const loads = { ...HASHES, external: true, own: true };
    expect(staticPageHeadersFor(page("script-src 'self' 'nonce-{nonce}'"), loads)!.get('content-security-policy')).toBe(
      "script-src 'self' 'sha256-s'",
    );
    // Behind 'strict-dynamic' a browser ignores 'self': the page keeps its nonce, wherever the
    // directive that decides scripts is.
    expect(staticPageHeadersFor(page("script-src 'nonce-{nonce}' 'strict-dynamic'"), loads)).toBeNull();
    expect(staticPageHeadersFor(page("default-src 'nonce-{nonce}' 'strict-dynamic';"), loads)).toBeNull();
    expect(staticPageHeadersFor(page("script-src 'self'; script-src-elem 'nonce-{nonce}' 'strict-dynamic'"), loads)).toBeNull();
    // A page that loads nothing by URL has no script a nonce was letting in.
    expect(staticPageHeadersFor(page("script-src 'nonce-{nonce}' 'strict-dynamic'"), HASHES)).not.toBeNull();
    // Nor does a policy that names no nonce.
    expect(staticPageHeadersFor(page("script-src 'strict-dynamic' 'self'"), loads)).not.toBeNull();
    // Without 'self' only the nonce let it in, so the page keeps it; `*` and `https:` also let it in.
    expect(staticPageHeadersFor(page("script-src 'nonce-{nonce}'"), loads)).toBeNull();
    expect(staticPageHeadersFor(page("script-src 'nonce-{nonce}' *"), loads)).not.toBeNull();
    expect(staticPageHeadersFor(page("script-src 'nonce-{nonce}' HTTPS:"), loads)).not.toBeNull();
    // Scripts of elsewhere only, named by the policy: no 'self' is needed.
    expect(
      staticPageHeadersFor(page("script-src 'nonce-{nonce}' https://w.example"), { ...HASHES, external: true, origins: ['https://w.example'] }),
    ).not.toBeNull();
  });

  it('a script of another origin goes in only by a source that names it', () => {
    const at = (origin: string): typeof HASHES => ({ ...HASHES, external: true, origins: [origin] });
    const csp = (sources: string): ManifestHeaders => page(`script-src 'self' 'nonce-{nonce}' ${sources}`.trim());
    // Not named: only the nonce let it in, so the page keeps it.
    expect(staticPageHeadersFor(csp(''), at('https://w.example'))).toBeNull();
    // Named by `*`, by its scheme, by its host with or without the scheme, or by a wildcard.
    expect(staticPageHeadersFor(csp('*'), at('https://w.example'))).not.toBeNull();
    expect(staticPageHeadersFor(csp('HTTPS:'), at('https://w.example'))).not.toBeNull();
    expect(staticPageHeadersFor(csp('https://w.example'), at('https://w.example'))).not.toBeNull();
    expect(staticPageHeadersFor(csp('W.example/path/'), at('https://w.example'))).not.toBeNull();
    expect(staticPageHeadersFor(csp('*.example'), at('https://cdn.w.example'))).not.toBeNull();
    expect(staticPageHeadersFor(csp('w.example:8080'), at('http://w.example:8080'))).not.toBeNull();
    // Another scheme, another host, a keyword, a wildcard that is not its domain: no.
    expect(staticPageHeadersFor(csp('http://w.example'), at('https://w.example'))).toBeNull();
    expect(staticPageHeadersFor(csp('x.example'), at('https://w.example'))).toBeNull();
    expect(staticPageHeadersFor(csp("'unsafe-inline'"), at('https://w.example'))).toBeNull();
    expect(staticPageHeadersFor(csp('*.other'), at('https://w.example'))).toBeNull();
    // Every origin has to be named, not one of them.
    expect(
      staticPageHeadersFor(csp('https://w.example'), { ...HASHES, external: true, origins: ['https://w.example', 'https://x.example'] }),
    ).toBeNull();
    // A policy with no directive for scripts lets every one in.
    expect(staticPageHeadersFor(page("style-src 'nonce-{nonce}'"), at('https://w.example'))).not.toBeNull();
  });
});
