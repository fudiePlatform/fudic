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
  const HASHES = { scripts: ["'sha256-s'"], styles: ["'sha256-c'"], imports: false };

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
    const none = { scripts: [], styles: [], imports: false };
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

  it("with a loader, needs 'strict-dynamic' where scripts are decided; null without it", () => {
    const loads = { ...HASHES, imports: true };
    const page = (csp: string): ManifestHeaders => ({ ...HEADERS, page: { 'Content-Security-Policy': csp } });
    expect(staticPageHeadersFor(page("script-src 'nonce-{nonce}' 'strict-dynamic'"), loads)).not.toBeNull();
    expect(staticPageHeadersFor(page("default-src 'nonce-{nonce}' 'strict-dynamic';"), loads)).not.toBeNull();
    expect(staticPageHeadersFor(page("script-src 'strict-dynamic'; script-src-elem 'nonce-{nonce}'"), loads)).toBeNull();
    expect(staticPageHeadersFor(page("script-src 'nonce-{nonce}' 'self'"), loads)).toBeNull();
    expect(staticPageHeadersFor(page("img-src 'nonce-{nonce}'"), loads)).toBeNull();
    // A policy that names no nonce has nothing a loader could break.
    expect(staticPageHeadersFor(page("script-src 'self'"), loads)).not.toBeNull();
  });
});
