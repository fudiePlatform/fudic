import { defineConfig } from '@playwright/test';

/**
 * One server, because the subject is one ORIGIN — and two more for the error pages.
 *
 * Everything else in this repo's end-to-end suites varies the shape of a single
 * application. This one varies the number of applications and holds the origin fixed,
 * which is the only way to observe a store that belongs to the origin — `CacheStorage`.
 *
 * `serve.mjs` is static on purpose: it paints no error page and answers no function. The
 * error pages (SDD-87, `tests/errores.spec.ts`) need each app's own server, so each app runs
 * under `vite preview` on a port of its own: admin under `/admin/`, tienda at `/`.
 *
 * System Chrome (`channel: 'chrome'`), one worker and no retries, for the same reasons as
 * `examples/basic`: the behaviour under test is Service Worker lifecycle, every spec
 * drives several loads across it, and both parallelism and a retry would hide the state
 * being measured.
 */
const ADMIN = 'http://localhost:4374';
const TIENDA = 'http://localhost:4375';

/**
 * On Cloudflare (`node e2e.mjs --cloudflare=one|two`, SDD-92 criterion 31) one `fudic preview` is
 * the origin and serves everything: the files, the error pages and the functions of both apps,
 * whether they are one group or two. The specs read it from `FUDIC_E2E_ORIGIN`.
 */
const CLOUDFLARE = process.env['FUDIC_E2E_CLOUDFLARE'];
const ORIGIN = 'http://localhost:4376';
if (CLOUDFLARE !== undefined) process.env['FUDIC_E2E_ORIGIN'] = ORIGIN;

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
    baseURL: CLOUDFLARE === undefined ? 'http://localhost:4373' : ORIGIN,
  },
  webServer: CLOUDFLARE !== undefined ? [
    {
      command: 'node ../../packages/cli/dist/bin.js preview --port 4376',
      url: `${ORIGIN}/admin/`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ] : [
    {
      command: 'node serve.mjs',
      url: 'http://localhost:4373/',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @fudic/example-admin exec vite preview --port 4374 --strictPort',
      url: `${ADMIN}/admin/`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @fudic/example-tienda exec vite preview --port 4375 --strictPort',
      url: `${TIENDA}/`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
