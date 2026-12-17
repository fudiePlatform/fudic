/**
 * SDD-94 criterion 5 — an environment of the Wrangler file, as Wrangler takes it. `fudic preview`
 * (the `cloudflare` project's server) prepared the group from `wrangler.jsonc`, which declares
 * `env.staging`: the prepared `wrangler.json` carries that block whole, and Wrangler packs it with
 * `deploy --dry-run --outdir --env staging`, its Worker, its bucket and its vars.
 */

import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = fileURLToPath(new URL('..', import.meta.url));
const PREPARED = join(APP, '.fudic', 'cloudflare', 'basic');
const WRANGLER = join(APP, 'node_modules', 'wrangler', 'bin', 'wrangler.js');

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'cloudflare', 'the group is prepared by fudic preview, the cloudflare project');
});

test('the prepared wrangler.json writes env.staging whole: fudic’s keys and the developer’s', async ({ page }) => {
  // The server is up: the group was prepared before it answered.
  await page.goto('/');
  const config = JSON.parse(readFileSync(join(PREPARED, 'wrangler.json'), 'utf8')) as Record<string, unknown>;
  expect(config['name']).toBe('basic');
  const staging = (config['env'] as Record<string, Record<string, unknown>>)['staging']!;
  expect(staging).toMatchObject({
    vars: { STAGE: 'staging' },
    name: 'basic-staging',
    main: 'worker.mjs',
    compatibility_date: '2026-12-01',
    upload_source_maps: true,
    assets: { directory: 'assets', binding: 'ASSETS' },
    r2_buckets: [{ binding: 'FUDIC_UPLOADS', bucket_name: 'basic-uploads-staging' }],
  });
  expect(staging['compatibility_flags']).toContain('nodejs_compat');
});

test('Wrangler packs the environment: deploy --dry-run --outdir --env staging', async ({ page }) => {
  await page.goto('/');
  const out = mkdtempSync(join(tmpdir(), 'fudic-basic-staging-'));
  try {
    const run = spawnSync(process.execPath, [WRANGLER, 'deploy', '--dry-run', '--outdir', out, '--config', join(PREPARED, 'wrangler.json'), '--env', 'staging'], {
      cwd: PREPARED,
      encoding: 'utf8',
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' },
    });
    const said = `${run.stdout}${run.stderr}`;
    expect(run.status, said).toBe(0);
    expect(said).toContain('basic-uploads-staging');
    expect(said).toContain('STAGE');
    expect(said).toMatch(/--dry-run: exiting now/u);
    expect(readdirSync(out).some((file) => file.endsWith('.js') || file.endsWith('.mjs'))).toBe(true);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
