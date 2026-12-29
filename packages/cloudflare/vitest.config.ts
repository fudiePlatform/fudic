import { fileURLToPath } from 'node:url';
import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

/**
 * Two projects: what runs in Node (the connector, `dev`, the Wrangler file), and what runs in the
 * Worker, tested in `workerd` itself — Cloudflare's runtime, with R2 and `ASSETS` as Wrangler
 * simulates them. Coverage is istanbul's: v8's does not reach into `workerd`, and both projects
 * count towards one total.
 */
export default defineConfig({
  test: {
    // Each run in a temporary folder of its own, removed at the end (finding 130).
    globalSetup: ['../../scripts/vitest-temp.mjs'],
    projects: [
      {
        extends: true,
        test: { name: 'node', environment: 'node', include: ['test/**/*.test.ts'], exclude: ['test/worker/**'] },
      },
      {
        extends: true,
        plugins: [
          cloudflareTest({
            miniflare: {
              compatibilityDate: '2026-12-01',
              compatibilityFlags: ['nodejs_compat'],
              r2Buckets: ['FUDIC_UPLOADS'],
              kvNamespaces: ['FUDIC_FILES'],
            },
          }),
        ],
        test: { name: 'workerd', include: ['test/worker/**/*.test.ts'] },
      },
    ],
    coverage: {
      provider: 'istanbul',
      reporter: ['text', 'html'],
      // The denominator is the whole package, not what the tests chose to look at.
      include: ['src/**/*.ts'].map((glob) => fileURLToPath(new URL(glob, import.meta.url)).replace(/\\/gu, '/')),
      thresholds: {
        // New package: born at 100 in the four metrics.
        lines: 100,
        functions: 100,
        branches: 100,
        statements: 100,
      },
    },
  },
});
