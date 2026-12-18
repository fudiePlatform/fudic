/**
 * SDD-92 criterion 5: the website's `ssg` pages, served as plain files — no CSP header, no fudic in
 * front — load in Chrome, Edge and Firefox without a single violation of the policy in their own
 * `<meta>`, with the runtime started and the `fudic` Trusted Types policy created where a page
 * creates anything. And the counter-proof: an inline script the policy does not list is blocked.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

interface Built {
  readonly base: string;
  readonly pages: readonly { readonly path: string; readonly static: boolean }[];
}

const built = (app: string): Built =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../apps/${app}/.fudic/edge/deploy.json`, import.meta.url)), 'utf8')) as Built;

/** A spread of each app's static pages: the first, the last and one in every `step`. */
function sample(app: string, step: number): readonly string[] {
  const { base, pages } = built(app);
  const statics = pages.filter((p) => p.static).map((p) => `${base}${p.path.slice(1)}`);
  return [...new Set(statics.filter((_, i) => i === 0 || i === statics.length - 1 || i % step === 0))];
}

const PAGES = [...sample('site', 12), ...sample('mcp', 8), ...sample('tutorials', 15)];

/** A page without its language's prefix only sends the reader on, with a `<meta>` refresh. */
const REFRESH = /<meta http-equiv="refresh"/u;

/** What a page did while it loaded: the policy's violations, the Trusted Types policies, the elements defined. */
interface Seen {
  readonly violations: readonly string[];
  readonly policies: readonly string[];
  readonly defined: readonly string[];
}

/** Watches from before the first byte of the page runs. */
async function watch(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen = { violations: [] as string[], policies: [] as string[], defined: [] as string[] };
    (window as unknown as { __seen: typeof seen }).__seen = seen;
    document.addEventListener('securitypolicyviolation', (e) => seen.violations.push(`${e.violatedDirective} ${e.blockedURI} ${e.sample}`));
    const tt = (window as unknown as { trustedTypes?: { createPolicy: (name: string, rules: unknown) => unknown } }).trustedTypes;
    if (tt !== undefined) {
      const create = tt.createPolicy.bind(tt);
      tt.createPolicy = (name, rules) => {
        seen.policies.push(name);
        return create(name, rules);
      };
    }
    const define = customElements.define.bind(customElements);
    customElements.define = (name, ctor, options) => {
      seen.defined.push(name);
      define(name, ctor, options);
    };
  });
}

const seenOn = (page: Page): Promise<Seen> => page.evaluate(() => (window as unknown as { __seen: Seen }).__seen);

test.describe('the website as plain files (criterion 5)', () => {
  test('every page carries its policy in a <meta>, and loads without a violation', async ({ page }) => {
    await watch(page);
    const policies = new Set<string>();
    let started = 0;
    for (const path of PAGES) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      // Plain files: the policy is the page's own, not the server's.
      expect(response?.headers()['content-security-policy'], path).toBeUndefined();
      // Asked apart: a redirect page is gone, and its body with it, by the time it would be read.
      const html = await (await page.request.get(path)).text();
      expect(html, path).toMatch(/<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="[^"]*script-src 'self'/iu);
      expect(html, path).not.toContain('__FUDIC_NONCE__');
      // A redirect: what is watched is the page it lands on, in the reader's language.
      if (REFRESH.test(html)) await page.waitForURL((url) => url.pathname !== path);
      await page.waitForLoadState('networkidle');
      const seen = await seenOn(page);
      expect(seen.violations, path).toEqual([]);
      // Only fudic's policy, wherever one is made.
      for (const name of seen.policies) expect(name, path).toBe('fudic');
      seen.policies.forEach((name) => policies.add(name));
      if (/<script type="module" src="\/[^"]*fudic-main-/u.test(html)) {
        // The runtime started: the page's components are defined.
        expect(seen.defined.length, path).toBeGreaterThan(0);
        started += 1;
      }
    }
    expect(started).toBeGreaterThan(0);
    // The runtime makes its policy on first use; none of these paints HTML in the browser.
    expect([...policies].filter((name) => name !== 'fudic')).toEqual([]);
  });

  test('the policy of the <meta> lets the fudic Trusted Types policy be created, and no other', async ({ page }) => {
    // A page that stays: one in a language, not the redirect to it.
    await page.goto(PAGES.find((path) => /^\/(?:[a-z]+\/)?(?:en|es)(?:\/|$)/u.test(path))!);
    await page.waitForLoadState('networkidle');
    const made = await page.evaluate(() => {
      const tt = (window as unknown as { trustedTypes?: { createPolicy: (name: string, rules: unknown) => unknown } }).trustedTypes;
      if (tt === undefined) return 'no trusted types';
      const tryMake = (name: string): string => {
        try {
          tt.createPolicy(name, { createHTML: (s: string) => s });
          return 'made';
        } catch {
          return 'refused';
        }
      };
      return `${tryMake('fudic')} ${tryMake('intruder')}`;
    });
    expect(made).toBe('made refused');
  });

  test('counter-proof: an inline script the policy does not list is blocked', async ({ page }) => {
    await watch(page);
    const path = PAGES[0]!;
    await page.route(`**${path}`, async (route) => {
      const response = await route.fetch();
      const html = (await response.text()).replace('</body>', '<script>window.__intruder = 1;</script></body>');
      await route.fulfill({ response, body: html });
    });
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => (window as unknown as { __intruder?: number }).__intruder)).toBeUndefined();
    const seen = await seenOn(page);
    expect(seen.violations.some((v) => v.startsWith('script-src'))).toBe(true);
  });
});
