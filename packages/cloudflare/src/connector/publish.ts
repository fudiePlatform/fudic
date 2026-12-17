/**
 * `fudic deploy` of a group (SDD-92 §4.8, §4.9): the uploads bucket when an app receives files, the
 * secret when the Worker has none, and `wrangler deploy` of what was prepared. The session is
 * Wrangler's (`wrangler login`, or `CLOUDFLARE_API_TOKEN`).
 */

import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { shownPath, type DeployIo, type DeployResult, type Prepared } from '@fudic/deploy';
import { FUD1619 } from '@fudic/diagnostics';
import { randomSecret } from './preview.js';
import { bucketOf } from './wrangler-config.js';
import { runWrangler, wranglerBin, wranglerError } from './wrangler.js';

/** Every URL Wrangler printed: the `workers.dev` one and the routes of the developer's file. */
export const urlsOf = (text: string): readonly string[] => [...new Set(text.match(/https:\/\/[^\s"'<>]+/gu) ?? [])];

/** How many files `dir` holds, `_headers` aside. */
const fileCount = (dir: string): number =>
  readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && entry.name !== '_headers').length;

export async function publishUnit(prepared: Prepared, io: DeployIo, options: { readonly dryRun: boolean }): Promise<DeployResult> {
  const { unit, dir } = prepared;
  const group = unit.name;
  const uploads = unit.apps.some((app) => app.uploads);
  if (options.dryRun) {
    io.log(`  Worker "${group}": ${unit.apps.map((app) => app.base).join(' ')} · ${fileCount(join(dir, 'assets'))} files${uploads ? ` · uploads in R2 "${bucketOf(group)}"` : ''}`);
    io.log(`  nothing published: wrangler deploy --config ${shownPath(io.root, join(dir, 'wrangler.json'))}`);
    return { urls: [], diagnostics: [] };
  }
  const bin = wranglerBin(unit.apps[0]!.root)!;
  const failed = (message: string): DeployResult => ({ urls: [], diagnostics: [FUD1619({ group, message })] });

  if (uploads) {
    const buckets = await runWrangler(io, bin, ['r2', 'bucket', 'list'], dir);
    if (buckets.code !== 0) return failed(wranglerError(buckets));
    if (!buckets.stdout.includes(bucketOf(group))) {
      const created = await runWrangler(io, bin, ['r2', 'bucket', 'create', bucketOf(group)], dir);
      if (created.code !== 0) return failed(wranglerError(created));
      io.log(`  created R2 bucket ${bucketOf(group)}`);
    }
  }

  // A secret that exists is never touched: changing it would sign out every open session.
  const secrets = await runWrangler(io, bin, ['secret', 'list', '--name', group], dir);
  const hasSecret = secrets.code === 0 && secrets.stdout.includes('FUDIC_SECRET');
  const temp = hasSecret ? undefined : mkdtempSync(join(tmpdir(), 'fudic-secret-'));
  try {
    const args = ['deploy', '--config', join(dir, 'wrangler.json')];
    if (temp !== undefined) {
      const file = join(temp, 'secrets.json');
      writeFileSync(file, JSON.stringify({ FUDIC_SECRET: randomSecret() }));
      args.push('--secrets-file', file);
      io.log('  FUDIC_SECRET: a new one, with this deploy');
    }
    const result = await runWrangler(io, bin, args, dir, true);
    if (result.code !== 0) return failed(wranglerError(result));
    return { urls: urlsOf(result.stdout), diagnostics: [] };
  } finally {
    if (temp !== undefined) rmSync(temp, { recursive: true, force: true });
  }
}
