import { defineConfig } from '@playwright/test';

/**
 * The website's pages served as plain files (SDD-92 criterion 5): a page that leaves the build
 * finished has to be safe and work with no server of fudic in front, in the three engines people
 * use. Chrome and Edge are the system's (`channel`); Firefox is Playwright's own, the only one it
 * drives.
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:4390' },
  projects: [
    { name: 'chrome', use: { browserName: 'chromium', channel: 'chrome' } },
    { name: 'edge', use: { browserName: 'chromium', channel: 'msedge' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
    // Safari's engine: the components, and what only a browser can say of the icons of the guide.
    { name: 'webkit', testMatch: /(?:icon-.*|components-a11y)\.spec\.ts/u, use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: 'node tests/files-server.mjs',
    url: 'http://127.0.0.1:4390/',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
