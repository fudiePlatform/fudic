/**
 * What each tutorial's solution must still do, checked by `pnpm verify:tutorials`.
 *
 * Every solution under `tutorials/<slug>/` is installed from the local registry, built, tested
 * and, when it has criteria, run with `fudic spec`. On top of that, the requests listed here are
 * sent to its `fudic preview`. A check names the findings it backs (`'76'` for
 * docs/web/hallazgos-fudic.md, `'CLI-26'` for hallazgos-cli.md), so a green run says which of them
 * still hold in the version that was published.
 *
 * A check:
 *   path        the URL path, with its query string.
 *   request     optional request headers. `'if-none-match': '@etag'` sends the ETag of the
 *               previous response to the same path.
 *   status      the expected status (200 when absent).
 *   contains    strings the body must contain.
 *   absent      strings the body must not contain.
 *   headers     response headers that must contain the given text (lowercase names).
 *   findings    the findings this check backs.
 *
 * @typedef {{ path: string, request?: Record<string, string>, status?: number, contains?: string[],
 *   absent?: string[], headers?: Record<string, string>, findings?: string[] }} Check
 */

/** @type {Record<string, Check[]>} */
export const CHECKS = {
  'first-app': [
    {
      path: '/',
      contains: [
        '<title>My first app</title>',
        '<main><h1>Hello, Fudic</h1><p>This page is painted on the server.</p></main>',
      ],
      absent: ['@code', '@name', 'myapp-counter'],
      headers: {
        'content-security-policy': "default-src 'none'",
        'cross-origin-embedder-policy': 'credentialless',
        'cross-origin-resource-policy': 'same-origin',
      },
      findings: ['128'],
    },
    { path: '/', headers: { 'x-content-type-options': 'nosniff' }, findings: ['95'] },
    {
      path: '/',
      headers: { link: '/assets/inter-tight-wght-400-600-' },
      findings: ['4', 'CLI-23'],
    },
    { path: '/', request: { 'if-none-match': '@etag' }, status: 304, findings: ['107'] },
  ],
  'first-component': [
    {
      path: '/',
      contains: [
        '<h1>Home</h1><myapp-card data-fud-adopt="base p myapp-card">',
        '<template shadowrootmode="open" shadowrootadoptedstylesheets="base p myapp-card">',
        '<div class="card"><p>My first component.</p></div>',
      ],
      absent: ['<script type="module"', 'fudic-main'],
    },
  ],
  editor: [
    {
      path: '/',
      contains: ['<h1>Home</h1>', '<li>One</li>', '<li>Two</li>', '<myapp-card data-fud-adopt="base">'],
    },
  ],
};

/**
 * Findings backed by a solution's own `fudic test` or `fudic spec`, not by a request: the tutorial
 * writes the test that would fail without the fix.
 *
 * @type {Record<string, string[]>}
 */
export const BACKED_BY_TESTS = {};
