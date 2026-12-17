/**
 * A prerendered page as the build writes it (SDD-92 §3.1, §4.3, criteria 1–4): its policy split in
 * two, what a `<meta>` carries inside the page, and the rest in a header shared by every page.
 */

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { NONCE_TOKEN } from '../src/csp.js';
import { splitPolicy, staticPageHeaders, type ManifestHeaders } from '../src/headers.js';
import { etagOf, finishPage, staticPage } from '../src/static-page.js';

const N = `nonce="${NONCE_TOKEN}"`;

const sha = (text: string): string => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

/** `page.headers` with these, and nothing else of the app's. */
const headersOf = (page: Record<string, string>): ManifestHeaders => ({ page, sw: {}, assets: [] });

const STRICT =
  "default-src 'none'; script-src 'self' 'nonce-{nonce}'; style-src 'self' 'nonce-{nonce}'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types fudic";

/** The policy of a finished page's `<meta>`, unescaped. */
const metaOf = (html: string): string | undefined =>
  /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/u.exec(html)?.[1]?.replace(/&quot;/gu, '"').replace(/&amp;/gu, '&');

describe('splitPolicy', () => {
  it('sends frame-ancestors, report-uri and sandbox to the header, the rest to the <meta>, in order', () => {
    expect(splitPolicy("default-src 'none'; frame-ancestors 'none'; script-src 'self'; report-uri /r; sandbox allow-scripts; img-src data:")).toEqual({
      meta: "default-src 'none'; script-src 'self'; img-src data:",
      header: "frame-ancestors 'none'; report-uri /r; sandbox allow-scripts",
    });
  });

  it('reads directive names in any case, skips empty parts and trims each directive', () => {
    expect(splitPolicy("  Frame-Ancestors 'self' ;; SANDBOX ; script-src 'self' ;")).toEqual({
      meta: "script-src 'self'",
      header: "Frame-Ancestors 'self'; SANDBOX",
    });
  });

  it('either side may be empty', () => {
    expect(splitPolicy('')).toEqual({ meta: '', header: '' });
    expect(splitPolicy("frame-ancestors 'none'")).toEqual({ meta: '', header: "frame-ancestors 'none'" });
    expect(splitPolicy("script-src 'self'")).toEqual({ meta: "script-src 'self'", header: '' });
  });

  it('a directive that only starts like one of the header’s stays in the <meta>', () => {
    expect(splitPolicy("frame-src 'self'; report-to csp")).toEqual({ meta: "frame-src 'self'; report-to csp", header: '' });
  });
});

describe('staticPageHeaders', () => {
  it('keeps page.headers, its CSP cut to what only a header carries', () => {
    expect(
      staticPageHeaders(headersOf({ 'Content-Security-Policy': STRICT, 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' })),
    ).toEqual({ 'Content-Security-Policy': "frame-ancestors 'none'", 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' });
  });

  it('drops the CSP when all of it goes in the <meta>, whatever the case of its name', () => {
    expect(staticPageHeaders(headersOf({ 'content-security-policy': "script-src 'self'", 'Referrer-Policy': 'no-referrer' }))).toEqual({
      'Referrer-Policy': 'no-referrer',
    });
  });

  it('keeps a report-only policy whole: no <meta> carries one', () => {
    const reportOnly = "script-src 'self'; report-uri /r";
    expect(staticPageHeaders(headersOf({ 'Content-Security-Policy-Report-Only': reportOnly }))).toEqual({
      'Content-Security-Policy-Report-Only': reportOnly,
    });
  });

  it('nothing in, nothing out', () => {
    expect(staticPageHeaders(headersOf({}))).toEqual({});
  });

  it('with the hashes of every finished page: the guards of the policy too, so the header is strict on its own', () => {
    const policy = `default-src 'none'; script-src 'self' 'nonce-{nonce}' 'unsafe-inline'; style-src 'self' 'nonce-{nonce}'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`;
    // Only what guards against an injected script: a `default-src` or a `style-src` in the header
    // would block what each page's own `<meta>` lets in.
    expect(staticPageHeaders(headersOf({ 'Content-Security-Policy': policy }), ["'sha256-a'", "'sha256-b'"])).toEqual({
      'Content-Security-Policy': "script-src 'self' 'sha256-a' 'sha256-b' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    });
    // No page with an inline script: no hash, and no 'unsafe-inline' left to let one in.
    expect(staticPageHeaders(headersOf({ 'Content-Security-Policy': policy }), [])['Content-Security-Policy']).toBe(
      "script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    );
    // A policy with no guard and nothing for the header: no header.
    expect(staticPageHeaders(headersOf({ 'Content-Security-Policy': "img-src 'self'" }), ["'sha256-a'"])).toEqual({});
  });
});

describe('etagOf', () => {
  it('is a quoted, URL-safe tag of 27 characters: the same bytes, the same tag', async () => {
    const a = await etagOf('<p>a</p>');
    expect(a).toMatch(/^"[A-Za-z0-9_-]{27}"$/u);
    expect(await etagOf('<p>a</p>')).toBe(a);
    expect(await etagOf('<p>b</p>')).not.toBe(a);
  });

  it('is the tag staticPage gives the same page', async () => {
    const page = await staticPage(`<script ${N}>a()</script>`);
    expect(page!.etag).toBe(await etagOf(page!.html));
  });
});

describe('finishPage', () => {
  const doc = (head: string, body = ''): string => `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`;

  it('criterion 1: no token, no nonce, and the <meta> right behind <meta charset>, before any script, style or link', async () => {
    const html = doc(`<link rel="stylesheet" href="/a.css"><style ${N}>p{}</style><script ${N}>a()</script>`);
    const out = await finishPage(html, headersOf({ 'Content-Security-Policy': STRICT }));
    expect(out.static).toBe(true);
    expect(out.html).not.toContain(NONCE_TOKEN);
    expect(out.html).not.toContain('nonce');
    expect(out.html).toMatch(/^<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="[^"]+"><link /u);
  });

  it('criterion 2: the <meta> is page.headers’ policy with the page’s exact hashes, without frame-ancestors, report-uri or sandbox', async () => {
    const policy = `${STRICT}; report-uri /csp; sandbox allow-scripts allow-same-origin`;
    const out = await finishPage(doc(`<style ${N}>p{}</style><script ${N}>a()</script>`), headersOf({ 'Content-Security-Policy': policy }));
    expect(metaOf(out.html)).toBe(
      `default-src 'none'; script-src 'self' ${sha('a()')}; style-src 'self' ${sha('p{}')}; require-trusted-types-for 'script'; trusted-types fudic`,
    );
  });

  it('criterion 3: an inline script one page uses is in that page’s policy only', async () => {
    const headers = headersOf({ 'Content-Security-Policy': STRICT });
    const a = await finishPage(doc(`<script ${N}>shared()</script><script ${N}>onlyA()</script>`), headers);
    const b = await finishPage(doc(`<script ${N}>shared()</script>`), headers);
    expect(metaOf(a.html)).toContain(sha('onlyA()'));
    expect(metaOf(a.html)).toContain(sha('shared()'));
    expect(metaOf(b.html)).not.toContain(sha('onlyA()'));
    expect(metaOf(b.html)).toContain(sha('shared()'));
    expect(metaOf(a.html)).not.toBe(metaOf(b.html));
  });

  it('criterion 4: a script of an origin the policy does not name keeps its token, and the page is not static', async () => {
    const html = doc(`<script ${N} src="https://cdn.example/x.js"></script>`);
    const out = await finishPage(html, headersOf({ 'Content-Security-Policy': STRICT }));
    expect(out).toEqual({ html, static: false, scripts: [] });
  });

  it('a script of an origin the policy names goes without its nonce', async () => {
    const policy = "script-src 'self' 'nonce-{nonce}' https://cdn.example";
    const out = await finishPage(doc(`<script ${N} src="https://cdn.example/x.js"></script>`), headersOf({ 'Content-Security-Policy': policy }));
    expect(out.static).toBe(true);
    expect(out.html).toContain('<script src="https://cdn.example/x.js"></script>');
    expect(metaOf(out.html)).toBe("script-src 'self' https://cdn.example");
  });

  it("behind 'strict-dynamic' a script by URL keeps its token: the browser ignores 'self'", async () => {
    const html = doc(`<script type="module" ${N} src="/main.js"></script>`);
    const out = await finishPage(html, headersOf({ 'Content-Security-Policy': "script-src 'self' 'nonce-{nonce}' 'strict-dynamic'" }));
    expect(out).toEqual({ html, static: false, scripts: [] });
  });

  it('a page with the token somewhere no hash proves keeps it', async () => {
    const html = doc('', `<p data-n="${NONCE_TOKEN}"></p>`);
    expect(await finishPage(html, headersOf({ 'Content-Security-Policy': STRICT }))).toEqual({ html, static: false, scripts: [] });
  });

  it('a report-only policy that asks for a nonce keeps the token: no <meta> carries one', async () => {
    const html = doc(`<script ${N}>a()</script>`);
    const headers = headersOf({ 'Content-Security-Policy': STRICT, 'content-security-policy-report-only': "script-src 'nonce-{nonce}'" });
    expect(await finishPage(html, headers)).toEqual({ html, static: false, scripts: [] });
  });

  it('a report-only policy without a nonce does not stop it', async () => {
    const headers = headersOf({ 'Content-Security-Policy': STRICT, 'Content-Security-Policy-Report-Only': "script-src 'self'" });
    expect((await finishPage(doc(`<script ${N}>a()</script>`), headers)).static).toBe(true);
  });

  it('with no policy, or one only a header carries, the page goes without a <meta>', async () => {
    const html = doc(`<script ${N}>a()</script>`);
    const bare = await finishPage(html, headersOf({ 'Referrer-Policy': 'no-referrer' }));
    // With the hash of its script: what the app's header lets in.
    expect(bare).toEqual({ html: doc('<script>a()</script>'), static: true, scripts: [sha('a()')] });
    const headerOnly = await finishPage(html, headersOf({ 'Content-Security-Policy': "frame-ancestors 'none'" }));
    expect(headerOnly).toEqual({ html: doc('<script>a()</script>'), static: true, scripts: [sha('a()')] });
  });

  it('escapes the policy as an attribute value', async () => {
    const policy = `img-src https://img.example/?a=1&b="2"`;
    const out = await finishPage(doc(''), headersOf({ 'Content-Security-Policy': policy }));
    expect(out.html).toContain('content="img-src https://img.example/?a=1&amp;b=&quot;2&quot;"');
    expect(metaOf(out.html)).toBe(policy);
  });

  describe('where the <meta> goes without a <meta charset> before the first resource', () => {
    const headers = headersOf({ 'Content-Security-Policy': "script-src 'self'" });
    const META = `<meta http-equiv="Content-Security-Policy" content="script-src 'self'">`;

    it('behind <head>, when the charset comes after a script', async () => {
      const out = await finishPage('<html><head data-x="1"><script src="/a.js"></script><meta charset="utf-8"></head></html>', headers);
      expect(out.html).toBe(`<html><head data-x="1">${META}<script src="/a.js"></script><meta charset="utf-8"></head></html>`);
    });

    it('behind <html>, without a <head>', async () => {
      expect((await finishPage('<html lang="es"><style>p{}</style></html>', headers)).html).toBe(`<html lang="es">${META}<style>p{}</style></html>`);
    });

    it('behind the doctype, without <html>', async () => {
      expect((await finishPage('<!doctype html><link rel="icon" href="/i.svg">', headers)).html).toBe(`<!doctype html>${META}<link rel="icon" href="/i.svg">`);
    });

    it('right before the first resource, without any opening', async () => {
      expect((await finishPage('<p>x</p><script src="/a.js"></script>', headers)).html).toBe(`<p>x</p>${META}<script src="/a.js"></script>`);
    });

    it('at the end, with neither an opening nor a resource', async () => {
      expect((await finishPage('<p>x</p>', headers)).html).toBe(`<p>x</p>${META}`);
    });

    it('a <linkage> or a <styled> element is no resource', async () => {
      const out = await finishPage('<head><linkage></linkage><styled></styled><meta charset="utf-8"></head>', headers);
      expect(out.html).toBe(`<head><linkage></linkage><styled></styled><meta charset="utf-8">${META}</head>`);
    });
  });
});
