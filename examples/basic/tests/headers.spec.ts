/**
 * The headers of the app (SDD-84): what `page.headers`, `sw.headers` and `assets.headers` say is
 * what goes out, in a real build. It runs in `preview` (with a Service Worker) and in `nosw`.
 * Both previews are plain `http:`, so no response carries HSTS (§4.1).
 */

import { test, expect, type Page } from '@playwright/test';

// The build with `sw.json`, served by Node (preview) or by Cloudflare's `wrangler dev` (cloudflare, SDD-92).
const hasWorker = (name: string): boolean => name === 'preview' || name === 'cloudflare';

/** Every CSP or Trusted Types violation the page reports while it loads and hydrates. */
function violations(page: Page): string[] {
  const seen: string[] = [];
  page.on('console', (message) => {
    const text = message.text();
    if (/Content Security Policy|Trusted Type/iu.test(text)) seen.push(text);
  });
  page.on('pageerror', (error) => {
    if (/Trusted|Content Security Policy/iu.test(error.message)) seen.push(error.message);
  });
  return seen;
}

test('a page painted per request carries the headers of page.headers, with a new nonce per response', async ({ request }) => {
  // `/sesion/:user` is rendered on every request: a prerendered page goes with hashes instead (below).
  const first = await request.get('/sesion/luis');
  const second = await request.get('/sesion/luis');
  const csp = first.headers()['content-security-policy'] ?? '';
  expect(csp).toContain("img-src 'self' data: https://images.example.com");
  // The app's own scripts by origin, the inline ones by nonce (SDD-93 task 31).
  expect(csp).toMatch(/script-src 'self' 'nonce-[^']+'/u);
  expect(csp).not.toContain("'strict-dynamic'");
  expect(csp).toContain('require-trusted-types-for');
  const nonceOf = (value: string) => /'nonce-([^']+)'/u.exec(value)?.[1];
  expect(nonceOf(csp)).toBeTruthy();
  expect(nonceOf(csp)).not.toBe(nonceOf(second.headers()['content-security-policy'] ?? ''));
  expect(first.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(first.headers()['cross-origin-opener-policy']).toBe('same-origin');
  expect(first.headers()['strict-transport-security']).toBeUndefined();
  const html = await first.text();
  expect(html).not.toContain('__FUDIC_NONCE__');
  expect(html).toContain(`nonce="${nonceOf(csp)}"`);
});

/** The policy a finished page carries in its own `<meta>`, unescaped. */
const metaPolicyOf = (html: string): string =>
  (/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/u.exec(html)?.[1] ?? '').replace(/&quot;/gu, '"').replace(/&amp;/gu, '&');

test('SDD-92: a prerendered page goes the same on every visit: its policy with hashes in its <meta>, the header part in the header, and a 304', async ({ request }) => {
  const first = await request.get('/');
  // The header is a strict policy on its own, the same for every finished page: the guards against
  // an injected script, with the hashes of every such page, and what a `<meta>` cannot carry.
  const header = first.headers()['content-security-policy'] ?? '';
  expect(header).toMatch(/^script-src 'self'( 'sha256-[^']+')+ 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'$/u);
  const html = await first.text();
  expect(html).not.toContain('nonce=');
  expect(html).not.toContain('__FUDIC_NONCE__');
  // Right behind `<meta charset>`, before any script, style or link.
  expect(html).toMatch(/<meta charset="utf-8">\s*<meta http-equiv="Content-Security-Policy" content="/iu);
  const meta = metaPolicyOf(html);
  expect(meta).toContain("img-src 'self' data: https://images.example.com");
  expect(meta).toMatch(/script-src 'self'[^;]*'sha256-/u);
  // A script the <meta> lets in, the header lets in too: the browser runs it only if both do.
  for (const hash of /script-src ([^;]*)/u.exec(meta)![1]!.match(/'sha256-[^']+'/gu)!) expect(header).toContain(hash);
  expect(meta).not.toContain("'nonce-");
  expect(meta).not.toContain('frame-ancestors');
  const etag = first.headers()['etag'];
  expect(etag).toBeTruthy();
  const again = await request.get('/', { headers: { 'if-none-match': etag! } });
  expect(again.status()).toBe(304);
});

test('SDD-93 task 31: a prerendered page that hydrates loads main as written, let in by self, and answers 304', async ({ request }, info) => {
  const first = await request.get('/hidratacion');
  const html = await first.text();
  const csp = metaPolicyOf(html);
  expect(csp).toMatch(/script-src 'self'/u);
  expect(csp).not.toContain("'nonce-");
  // No loader writes it in: the script is the page's own, without its nonce. Without a worker a
  // preload heads it; with one nothing is preloaded, or the file would be downloaded twice.
  const preloaded = /<link rel="modulepreload" href="\/fudic-main-[^"]+\.js">/u.test(html);
  expect(preloaded).toBe(info.project.name === 'nosw');
  expect(html).toMatch(/<script type="module" src="\/fudic-main-[^"]+\.js"><\/script>/u);
  expect(html).not.toContain('nonce=');
  const again = await request.get('/hidratacion', { headers: { 'if-none-match': first.headers()['etag']! } });
  expect(again.status()).toBe(304);
});

test('the static files take the most specific rule of assets.headers', async ({ request }) => {
  const html = await (await request.get('/')).text();
  const asset = /\/assets\/[^"'\s]+\.(?:js|css)/u.exec(html)?.[0];
  expect(asset).toBeTruthy();
  const hashed = await request.get(asset!);
  // The worker keeps /assets/** (sw.json, cache-first): it is their only cache, no HTTP one.
  expect(hashed.headers()['cache-control']).toBe('no-cache');
  expect(hashed.headers()['content-security-policy']).toBeUndefined();
  const logo = await request.get('/logo.svg');
  expect(logo.headers()['cache-control']).toBe('no-cache');
});

test('/fudic-sw.js carries sw.headers and the headers of fudic', async ({ request }, info) => {
  test.skip(!hasWorker(info.project.name), 'no Service Worker in this build');
  const sw = await request.get('/fudic-sw.js');
  expect(sw.headers()['content-security-policy']).toBe("default-src 'self'; script-src 'self' 'unsafe-eval'");
  expect(sw.headers()['cache-control']).toBe('no-cache');
  expect(sw.headers()['service-worker-allowed']).toBeTruthy();
});

test('a page hydrates under the strict policy without a single violation', async ({ page }) => {
  const seen = violations(page);
  // A hydrating page twice (the second, painted by the worker in preview), raw HTML and a form.
  for (const path of ['/hidratacion', '/hidratacion', '/raw', '/formularios']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }
  expect(seen).toEqual([]);
});
