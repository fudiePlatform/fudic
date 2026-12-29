/**
 * `fudic deploy` of a group (SDD-92 §4.8, §4.9; SDD-94 §3.4): the uploads bucket when an app
 * receives files, the files other versions may be asked for, the secret when the Worker has none, and `wrangler deploy` of what was prepared.
 * With `env`, the same for the Worker of that environment of the Wrangler file, `<group>-<env>`.
 * The session is Wrangler's (`wrangler login`, or `CLOUDFLARE_API_TOKEN`).
 */

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { shownPath, type DeployIo, type DeployOptions, type DeployResult, type Prepared } from '@fudic/deploy';
import { FUD1619, FUD1631 } from '@fudic/diagnostics';
import { wranglerFileOf } from '../wrangler-file.js';
import { keepFiles, withFiles } from './kept-files.js';
import { randomSecret } from './preview.js';
import { bucketOf, environmentsOf, workerOf } from './wrangler-config.js';
import { runWrangler, wranglerBin, wranglerError } from './wrangler.js';

/**
 * Every URL Wrangler printed: the `workers.dev` one, the routes of the developer's file, and each
 * custom domain, which it prints as `shop.example.com (custom domain)`.
 */
export const urlsOf = (text: string): readonly string[] => [
  ...new Set([
    ...(text.match(/https:\/\/[^\s"'<>]+/gu) ?? []),
    ...[...text.matchAll(/([\w.-]+\.[a-z]{2,})\s+\(custom domain\)/giu)].map((m) => `https://${m[1]!}`),
  ]),
];

/** The id of the version Wrangler published, as it prints it. */
export const versionOf = (text: string): string | undefined => /Current Version ID:\s*([\w-]+)/u.exec(text)?.[1];

/** The command that puts back the version a Worker had before. */
export const undoOf = (worker: string): string => `npx wrangler rollback --name ${worker}`;

/** Whether Wrangler's list of buckets names `bucket` as a whole word, not inside a longer name. */
export const listsBucket = (text: string, bucket: string): boolean =>
  text.split(/\s+/u).includes(bucket);

/** How many files `dir` holds, `_headers` aside. */
const fileCount = (dir: string): number =>
  readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && entry.name !== '_headers').length;

/** `env` when the prepared configuration declares it; else `FUD1631`, naming the developer's file. */
function unknownEnv(prepared: Prepared, env: string, io: DeployIo): DeployResult | undefined {
  const config = JSON.parse(readFileSync(join(prepared.dir, 'wrangler.json'), 'utf8')) as Readonly<Record<string, unknown>>;
  const declared = Object.keys(environmentsOf(config));
  if (declared.includes(env)) return undefined;
  const root = prepared.unit.apps[0]!.root;
  const file = shownPath(io.root, wranglerFileOf(root) ?? join(root, 'wrangler.jsonc'));
  return { urls: [], diagnostics: [FUD1631({ env, file, declared })] };
}

export async function publishUnit(prepared: Prepared, io: DeployIo, options: DeployOptions): Promise<DeployResult> {
  const { unit, dir } = prepared;
  const group = unit.name;
  const { env } = options;
  if (env !== undefined) {
    const unknown = unknownEnv(prepared, env, io);
    if (unknown !== undefined) return unknown;
  }
  const worker = workerOf(group, env);
  const bucket = bucketOf(group, env);
  const uploads = unit.apps.some((app) => app.uploads);
  const envArgs = env === undefined ? [] : ['--env', env];
  if (options.dryRun) {
    io.log(`  Worker "${worker}": ${unit.apps.map((app) => app.base).join(' ')} · ${fileCount(join(dir, 'assets'))} files${uploads ? ` · uploads in R2 "${bucket}"` : ''}`);
    io.log(`  nothing published: wrangler deploy --config ${shownPath(io.root, join(dir, 'wrangler.json'))}${envArgs.map((arg) => ` ${arg}`).join('')}`);
    return { urls: [], diagnostics: [] };
  }
  const bin = wranglerBin(unit.apps[0]!.root)!;
  const failed = (message: string): DeployResult => ({ urls: [], diagnostics: [FUD1619({ group, message })] });

  if (uploads) {
    const buckets = await runWrangler(io, bin, ['r2', 'bucket', 'list'], dir);
    if (buckets.code !== 0) return failed(wranglerError(buckets));
    if (!listsBucket(buckets.stdout, bucket)) {
      const created = await runWrangler(io, bin, ['r2', 'bucket', 'create', bucket], dir);
      if (created.code !== 0) return failed(wranglerError(created));
      io.log(`  created R2 bucket ${bucket}`);
    }
  }

  // Before the version that needs them: the Worker that answers now can give them already.
  const files = await keepFiles(io, bin, dir, worker);
  if (files !== undefined) {
    const config = join(dir, 'wrangler.json');
    const bound = withFiles(JSON.parse(readFileSync(config, 'utf8')) as Readonly<Record<string, unknown>>, files, env);
    writeFileSync(config, `${JSON.stringify(bound, null, 2)}\n`);
  }

  // A secret that exists is never touched: changing it would sign out every open session.
  const secrets = await runWrangler(io, bin, ['secret', 'list', '--name', worker], dir);
  const hasSecret = secrets.code === 0 && secrets.stdout.includes('FUDIC_SECRET');
  const temp = hasSecret ? undefined : mkdtempSync(join(tmpdir(), 'fudic-secret-'));
  try {
    const args = ['deploy', '--config', join(dir, 'wrangler.json'), ...envArgs];
    if (temp !== undefined) {
      const file = join(temp, 'secrets.json');
      writeFileSync(file, JSON.stringify({ FUDIC_SECRET: randomSecret() }));
      args.push('--secrets-file', file);
      io.log('  FUDIC_SECRET: a new one, with this deploy');
    }
    const result = await runWrangler(io, bin, args, dir, true);
    if (result.code !== 0) return failed(wranglerError(result));
    const version = versionOf(result.stdout);
    return { urls: urlsOf(result.stdout), ...(version === undefined ? {} : { version }), undo: undoOf(worker), diagnostics: [] };
  } finally {
    if (temp !== undefined) rmSync(temp, { recursive: true, force: true });
  }
}
