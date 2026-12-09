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
export const CHECKS = {};

/**
 * Findings backed by a solution's own `fudic test` or `fudic spec`, not by a request: the tutorial
 * writes the test that would fail without the fix.
 *
 * @type {Record<string, string[]>}
 */
export const BACKED_BY_TESTS = {};
