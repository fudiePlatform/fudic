/**
 * What the CLI writes, and what a missing file reads as: one text, so the two never differ.
 * The page policy is the strict CSP Lighthouse asks for, and what HTTP Observatory scores highest
 * (finding 128): `default-src 'none'`, each kind the page loads named, inline `<script>` and
 * `<style>` by nonce (by hash on a prerendered page) and only `style="…"` attributes inline. Every
 * script fudic loads by URL is of this origin, so `'self'` lets it in with all it imports, and a
 * prerendered page keeps its `<script src>` as written: without `'strict-dynamic'`, which would
 * make the browser ignore `'self'` and ask a nonce of every script.
 */

import type { HeadersKind } from './segments.js';

/** The first line of `page.headers`: with a Service Worker, it paints pages with them too. */
const PAGE_TITLE = '# The headers of every page: what the server sends and what the Service Worker paints.';

export const HEADERS_TEMPLATES: Readonly<Record<HeadersKind, string>> = {
  page: `${PAGE_TITLE}
# The 103 Early Hints carry only the Content-Security-Policy and the Referrer-Policy.
# {nonce}: fudic proves its own scripts and styles with it. A page painted per request gets a new
# nonce on each response; a prerendered page, their hashes, so it is the same on every visit (a 304).
# 'unsafe-inline' beside them is only for browsers older than nonces: the rest ignore it, and fudic
# drops it from a prerendered page with no script to hash.

Content-Security-Policy:
  default-src 'none'
  script-src 'self' 'nonce-{nonce}' 'unsafe-inline'
  style-src 'self' 'nonce-{nonce}'
  style-src-attr 'unsafe-inline'
  img-src 'self' data:
  font-src 'self'
  connect-src 'self'
  manifest-src 'self'
  worker-src 'self'
  form-action 'self'
  object-src 'none'
  base-uri 'none'
  frame-ancestors 'none'
  require-trusted-types-for 'script'
  trusted-types fudic
Referrer-Policy: strict-origin-when-cross-origin
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: credentialless
Cross-Origin-Resource-Policy: same-origin
X-Content-Type-Options: nosniff
Strict-Transport-Security: max-age=63072000; includeSubDomains; preload
`,
  sw: `# The headers of /fudic-sw.js. A Service Worker does not inherit the page's policy.
# 'unsafe-eval' is what lets it link the route chunks: without it the worker installs
# but paints no page, and every page goes to the server.

Content-Security-Policy:
  default-src 'self'
  script-src 'self' 'unsafe-eval'
`,
  assets: `# The headers of the app's static files, by path without the base.
# The most specific path wins, header by header. An empty value sends nothing.
# Several paths one under the other share the headers below them.

/**
  Cache-Control: no-cache
  X-Content-Type-Options: nosniff
  Cross-Origin-Resource-Policy: same-origin

# What the build names with a hash: a new version is a new name, so the old one can stay.
# /_fudic/ is the runtime, /fudic-main-*.js and /fudic-boot-*.js the scripts of each page.
/assets/**
/_fudic/**
/fudic-main-*.js
/fudic-boot-*.js
  Cache-Control: public, max-age=31536000, immutable
`,
};

/**
 * `assets.headers` for an app with a Service Worker: what the worker keeps — the runtime under
 * `/_fudic/` and `/assets/**`, which `sw.json` caches cache-first — has no HTTP cache of its own.
 * With one, the browser would keep each of those files twice and serve it from its own cache,
 * past the worker.
 */
export const ASSETS_HEADERS_WITH_SW = `# The headers of the app's static files, by path without the base.
# The most specific path wins, header by header. An empty value sends nothing.
# Several paths one under the other share the headers below them.

/**
  Cache-Control: no-cache
  X-Content-Type-Options: nosniff
  Cross-Origin-Resource-Policy: same-origin

# What the build names with a hash and the Service Worker does not keep: a new version is a new
# name, so the old one can stay. What the worker keeps (/_fudic/, and what sw.json caches
# cache-first, /assets/**) stays no-cache: the worker is its only cache.
/fudic-main-*.js
/fudic-boot-*.js
  Cache-Control: public, max-age=31536000, immutable
`;

/** The `assets.headers` of an app, with a Service Worker or without. */
export const assetsHeadersTemplate = (sw: boolean): string => (sw ? ASSETS_HEADERS_WITH_SW : HEADERS_TEMPLATES.assets);

/**
 * `page.headers` as `fudic new` writes it for an app with no Service Worker (CLI-3): the same
 * headers, and a first line that does not name a worker the app does not have.
 */
export const PAGE_HEADERS_WITHOUT_SW = HEADERS_TEMPLATES.page.replace(PAGE_TITLE, '# The headers of every page, as the server sends them.');
