/**
 * The files with a hash in their name, kept in a KV namespace before a version is published. Each
 * version of a Worker serves only its own files, and for a while after a deploy both versions answer;
 * a page open since before goes on asking for the old ones. The Worker of either gives them from here.
 *
 * It is a help and not a condition: when it cannot be done, the deploy goes on without it.
 */

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, relative } from 'node:path';
import type { DeployIo } from '@fudic/deploy';
import { FILES_BINDING, isHashed } from '../hashed.js';
import { runWrangler, wranglerError } from './wrangler.js';

const DAY = 24 * 60 * 60;
/** How long a file is kept once no version has it: a page open for longer is loaded again. */
const KEPT = 30 * DAY;

const TYPES: Readonly<Record<string, string>> = {
  '.js': 'text/javascript',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

/** The namespace of a Worker's files. */
export const namespaceOf = (worker: string): string => `${worker}-files`;

/** The files of `assets` to keep, by the path they are asked at. */
export function hashedFiles(assets: string): readonly string[] {
  return readdirSync(assets, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `/${relative(assets, join(entry.parentPath, entry.name)).replace(/\\/gu, '/')}`)
    .filter(isHashed)
    .sort();
}

/** The list Wrangler prints as JSON, whatever it says around it. */
function listIn<T>(text: string): readonly T[] {
  const from = text.indexOf('[');
  return from < 0 ? [] : (JSON.parse(text.slice(from, text.lastIndexOf(']') + 1)) as T[]);
}

/** `config` with the namespace bound, in its environment when there is one. */
export function withFiles(config: Readonly<Record<string, unknown>>, id: string, env?: string): Record<string, unknown> {
  if (env !== undefined) {
    const environments = config['env'] as Readonly<Record<string, Readonly<Record<string, unknown>>>>;
    return { ...config, env: { ...environments, [env]: withFiles(environments[env]!, id) } };
  }
  const own = Array.isArray(config['kv_namespaces']) ? (config['kv_namespaces'] as { readonly binding?: unknown }[]) : [];
  return { ...config, kv_namespaces: [...own.filter((one) => one.binding !== FILES_BINDING), { binding: FILES_BINDING, id }] };
}

/** Keeps the hashed files prepared in `dir`, and gives the id of their namespace; `undefined` when it cannot. */
export async function keepFiles(io: DeployIo, bin: string, dir: string, worker: string, now = Date.now()): Promise<string | undefined> {
  const wrangler = async (...args: string[]): Promise<string> => {
    const result = await runWrangler(io, bin, ['kv', ...args], dir);
    if (result.code !== 0) throw new Error(wranglerError(result));
    return result.stdout;
  };
  const title = namespaceOf(worker);
  const find = async (): Promise<string | undefined> =>
    listIn<{ readonly id: string; readonly title: string }>(await wrangler('namespace', 'list')).find((one) => one.title === title)?.id;
  const temp = mkdtempSync(join(tmpdir(), 'fudic-files-'));
  try {
    let id = await find();
    if (id === undefined) {
      await wrangler('namespace', 'create', title);
      io.log(`  created KV namespace ${title}`);
      id = await find();
      if (id === undefined) throw new Error(`the KV namespace "${title}" was not created`);
    }
    const at = ['--namespace-id', id, '--remote'];
    // One halfway to its end is written again: this version still has it.
    const enough = now / 1000 + KEPT / 2;
    const there = new Set(
      listIn<{ readonly name: string; readonly expiration?: number }>(await wrangler('key', 'list', ...at)).flatMap((key) => ((key.expiration ?? 0) > enough ? [key.name] : [])),
    );
    const assets = join(dir, 'assets');
    const missing = hashedFiles(assets).filter((path) => !there.has(path));
    if (missing.length > 0) {
      const file = join(temp, 'files.json');
      const entries = missing.map((key) => ({
        key,
        value: readFileSync(join(assets, key)).toString('base64'),
        base64: true,
        expiration_ttl: KEPT,
        metadata: { type: TYPES[extname(key)] ?? 'application/octet-stream' },
      }));
      writeFileSync(file, JSON.stringify(entries));
      await wrangler('bulk', 'put', file, ...at);
      io.log(`  kept ${missing.length} files for the pages of other versions`);
    }
    return id;
  } catch (error) {
    io.log(`  the files of this version are not kept, and a page may miss some while it spreads: ${(error as Error).message}`);
    return undefined;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
