/** A prerendered page served as it is: its nonce token proved by hashes instead (finding 107). */

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { NONCE_TOKEN } from '../src/csp.js';
import { hashSource, staticPage, type StaticPage } from '../src/static-page.js';

const N = `nonce="${NONCE_TOKEN}"`;

/** The hash source of `text` as `node:crypto` computes it: the reference. */
const sha = (text: string): string => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

async function page(html: string): Promise<StaticPage> {
  const out = await staticPage(html);
  expect(out).not.toBeNull();
  return out!;
}

describe('hashSource', () => {
  it('is the sha256 of the UTF-8 text, as a CSP source', async () => {
    expect(await hashSource('a = "ñ";')).toBe(sha('a = "ñ";'));
  });

  it('hashes line breaks as the parser leaves them, \\n', async () => {
    expect(await hashSource('a\r\nb\rc')).toBe(sha('a\nb\nc'));
  });
});

describe('staticPage', () => {
  it('takes the nonce off inline scripts and styles and names them by hash', async () => {
    const out = await page(`<head><script ${N}>theme()</script><style ${N}>p{}</style><style>q{}</style></head>`);
    expect(out.html).toBe('<head><script>theme()</script><style>p{}</style><style>q{}</style></head>');
    expect(out.scripts).toEqual([sha('theme()')]);
    expect(out.styles).toEqual([sha('p{}')]);
    expect(out.external).toBe(false);
    expect(out.own).toBe(false);
    expect(out.origins).toEqual([]);
  });

  it('names a repeated element once', async () => {
    const out = await page(`<style ${N}>p{}</style><template shadowrootmode="open"><style ${N}>p{}</style></template>`);
    expect(out.styles).toEqual([sha('p{}')]);
  });

  it('takes the nonce off a module preload and leaves a link without it alone', async () => {
    const out = await page(`<link rel="modulepreload" ${N} href="/a.js"><link rel="icon" href="/i.svg">`);
    expect(out.html).toBe('<link rel="modulepreload" href="/a.js"><link rel="icon" href="/i.svg">');
  });

  it('reads a script as raw text: a tag inside it is not one', async () => {
    // Read as a comment, `<!--` would swallow the style after it, token and all.
    const body = `x = "<style>"; y = '<!--';`;
    const out = await page(`<script ${N}>${body}</script ><style ${N}>p{}</style>`);
    expect(out.scripts).toEqual([sha(body)]);
    expect(out.styles).toEqual([sha('p{}')]);
    expect(out.html).toBe(`<script>${body}</script ><style>p{}</style>`);
  });

  it('leaves a script without the token as it is', async () => {
    const html = '<script type="application/json">{}</script>';
    const out = await page(html);
    expect(out.html).toBe(html);
    expect(out.scripts).toEqual([]);
  });

  it('skips a comment: a `<script` in it starts nothing', async () => {
    const out = await page(`<!-- <script> --><script ${N}>a()</script>`);
    expect(out.html).toBe('<!-- <script> --><script>a()</script>');
    expect(out.scripts).toEqual([sha('a()')]);
  });

  it('SDD-93 task 31: keeps an external script as written, its nonce off, and says it loads one by URL', async () => {
    const out = await page(`<script type="module" ${N} src="/main.js?a=1&amp;b=2" async></script>`);
    // No loader, no inline script: the page is the page, and `'self'` lets the script in.
    expect(out.html).toBe('<script type="module" src="/main.js?a=1&amp;b=2" async></script>');
    expect(out.scripts).toEqual([]);
    expect(out.external).toBe(true);
    expect(out.own).toBe(true);
    expect(out.origins).toEqual([]);
  });

  it('a classic external script goes the same way', async () => {
    const out = await page(`<script ${N} src="/legacy.js"></script>`);
    expect(out.html).toBe('<script src="/legacy.js"></script>');
    expect(out.external).toBe(true);
  });

  it('an inline module script is named by its hash, and loads nothing by URL itself', async () => {
    // `fudic:runtime?inline`: the coordinator in the page, importing the runtime's pieces.
    const out = await page(`<script type="module" ${N}>import "/_fudic/h.js";\r\nrun()</script>`);
    expect(out.html).toBe('<script type="module">import "/_fudic/h.js";\r\nrun()</script>');
    expect(out.scripts).toEqual([sha('import "/_fudic/h.js";\nrun()')]);
    expect(out.external).toBe(false);
  });

  it('collects the origins of the scripts it loads from elsewhere, each once', async () => {
    const out = await page(
      [
        `<script ${N} src="https://W.Example/x.js"></script>`,
        `<script ${N} src="https://w.example/y.js"></script>`,
        // A protocol-relative URL is the page's scheme, and a page with a CSP is served over HTTPS.
        `<script ${N} src=" //cdn.example/z.js"></script>`,
        `<script ${N} src="http://h.example:8080/a.js"></script>`,
        `<script ${N} src="/own.js"></script>`,
      ].join(''),
    );
    expect(out.origins).toEqual(['https://w.example', 'https://cdn.example', 'http://h.example:8080']);
    expect(out.own).toBe(true);
    expect(out.external).toBe(true);
    // Only scripts of elsewhere: none of its own origin.
    expect((await page(`<script ${N} src="https://w.example/x.js"></script>`)).own).toBe(false);
  });

  it('is null while the token is anywhere else, or in an element left open', async () => {
    expect(await staticPage(`<p data-n="${NONCE_TOKEN}"></p>`)).toBeNull();
    expect(await staticPage(`<script ${N}>never closed`)).toBeNull();
  });

  it('gives the same strong ETag to the same page, and another to another', async () => {
    const a = await page(`<script ${N}>a()</script>`);
    const again = await page(`<script ${N}>a()</script>`);
    const b = await page(`<script ${N}>b()</script>`);
    expect(a.etag).toMatch(/^"[A-Za-z0-9_-]{27}"$/u);
    expect(again.etag).toBe(a.etag);
    expect(b.etag).not.toBe(a.etag);
  });
});
