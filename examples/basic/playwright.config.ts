import { defineConfig } from '@playwright/test';

/**
 * Three servers, because the framework has three shapes and hydration has to work in all
 * of them (SDD-17 §4.7.1).
 *
 *  - `preview`   — the real build, `sw.json` and all: the production edge, served by
 *                  `vite preview`. This is where the Service Worker specs live.
 *  - `dev`       — `pnpm dev`. No Service Worker anywhere, and chunk URLs served by the dev
 *                  server per tag instead of derived from a build id.
 *  - `nosw`      — a real BUILD with no `sw.json`: derived URLs, no worker. The combination
 *                  the other two do not cover.
 *
 * It uses the system Chrome (`channel: 'chrome'`) instead of Playwright's bundled browsers:
 * what is under test is Service Worker and hydration behaviour in the browser the developer
 * actually reproduces the bug in, and it keeps the repo free of a browser download.
 *
 * One worker, no retries: every spec drives a lifecycle across several loads, and both
 * parallelism and a retry would hide exactly the state we are measuring.
 */
// The DI suite runs in all three for the same reason as the route smoke test: the URL of an
// IoC module is derived in a build and served per tag in dev, and a container tree that only
// came up in one of the two shapes would not be verified at all.
//
// The route smoke test runs in all three, and that is the point of it: the two bugs it was
// written for were visible in exactly one shape each — one only in dev, one only in a build.
//
// The hydration suite runs in all three for a stronger reason: it carries the warm criteria
// (§6.15–21) and criterion 24 asks for them against BOTH channels. `preview` measures the
// Service Worker one, `dev` and `nosw` the `modulepreload` one, and every other criterion is
// asserted three times over — hydration must not be able to tell the shapes apart.
//
// `/usuarios` runs in all three because SDD-60 §6.32 asks for it in dev, build and preview: its
// functions are dispatched by the dev server in one and by the edge bundle in the other two.
//
// The remote rule of `/formularios` runs in all three for the same reason (SDD-80 criterion 38):
// its question is answered by the dev server in one and by the edge in the other two.
//
// Files run in all three (SDD-81 §4.6): an upload is read by the dev server in one and by the
// server of the build, with its disk spool, in the other two.
const THREE_WAY = /(hydration|routes|di|usuarios|remote-rule|ficheros)\.spec\.ts/u;

// The concurrency suite runs in ONE shape, and it is the only one that can run it: two
// responses of one page overlap only where a server answers two requests at the same time.
// A preview build has no server for a per-request route, and the Service Worker renders in
// the browser that asked, one page at a time.
const DEV_ONLY = /sesion\.spec\.ts/u;

// The headers of the app (SDD-84) run in the two builds: dev sends no page CSP on purpose.
const HEADERS = /headers\.spec\.ts/u;

// What the browser creates by cloning a template (SDD-85) runs in the two builds: with a worker
// and without one, because the worker is what asks for the Trusted Types policy first, and only
// the build without it can show that a page that creates nothing does not create the policy.
const CREATE = /(create|classes)\.spec\.ts/u;

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  reporter: [['list']],
  use: {
    channel: 'chrome',
    serviceWorkers: 'allow',
  },
  projects: [
    { name: 'preview', testIgnore: DEV_ONLY, use: { baseURL: 'http://localhost:4173' } },
    {
      name: 'dev',
      testMatch: [THREE_WAY, DEV_ONLY],
      use: { baseURL: 'http://localhost:5273' },
    },
    { name: 'nosw', testMatch: [THREE_WAY, HEADERS, CREATE], use: { baseURL: 'http://localhost:4273' } },
    // The same build as `preview`, served as Cloudflare serves it (SDD-92 criteria 26, 27): its files
    // from Cloudflare's, the rest by the Worker, through `fudic preview` and `wrangler dev`. The
    // whole preview suite, and the concurrency one too: a Worker answers two requests at once.
    { name: 'cloudflare', use: { baseURL: 'http://localhost:4473' } },
  ],
  webServer: [
    {
      command: 'vite preview --port 4173 --strictPort',
      url: 'http://localhost:4173/',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      // The readiness probe is the manifest and not a page: the dev server renders a route
      // only for a request that accepts `text/html`, and a probe does not.
      command: 'vite --port 5273 --strictPort',
      url: 'http://localhost:5273/fudic-routes.json',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      // This repository's CLI, as `fudic preview` runs for an app with `deploy`: the group prepared
      // from the build and served by `wrangler dev`, behind the proxy.
      command: 'node ../../packages/cli/dist/bin.js preview --port 4473',
      url: 'http://localhost:4473/',
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command: 'vite preview --config nosw/vite.config.ts --port 4273 --strictPort',
      url: 'http://localhost:4273/hidratacion',
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
