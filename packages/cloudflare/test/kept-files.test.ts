/** The files with a hash in their name, kept for the pages of other versions before one is published. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CommandResult, DeployIo } from '@fudic/deploy';
import { hashedFiles, keepFiles, withFiles } from '../src/connector/kept-files.js';
import { isHashed } from '../src/hashed.js';

const DAY = 24 * 60 * 60;
const NOW = Date.UTC(2026, 11, 29);

function assets(...files: readonly string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'fudic-cf-kept-'));
  mkdirSync(join(dir, 'assets'));
  for (const file of files) {
    mkdirSync(dirname(join(dir, 'assets', file)), { recursive: true });
    writeFileSync(join(dir, 'assets', file), `the bytes of ${file}`);
  }
  return dir;
}

interface Entry {
  readonly key: string;
  readonly value: string;
  readonly expiration_ttl: number;
  readonly metadata: { readonly type: string };
}

/** Cloudflare's KV as Wrangler shows it: its namespaces and what each has. */
function cloudflare(namespaces: { id: string; title: string }[], keys: readonly { name: string; expiration?: number }[] = [], creates = true) {
  const asked: string[] = [];
  const logged: string[] = [];
  const put: Entry[] = [];
  let file = '';
  const ok = (stdout = ''): CommandResult => ({ code: 0, stdout, stderr: '' });
  const io = {
    root: '/',
    log: (line: string) => void logged.push(line),
    run: async (_node: string, args: readonly string[]) => {
      const [, , group, what, name] = args;
      asked.push(`${group} ${what}`);
      if (group === 'namespace' && what === 'list') return ok(` ⛅️ wrangler\n${JSON.stringify(namespaces, null, 2)}\n`);
      if (group === 'namespace') {
        if (creates) namespaces.push({ id: 'new', title: name! });
        return ok();
      }
      expect(args.slice(-3)).toEqual(['--namespace-id', namespaces.at(-1)!.id, '--remote']);
      if (group === 'key') return ok(keys.length === 0 ? '' : JSON.stringify(keys));
      file = name!;
      put.push(...(JSON.parse(readFileSync(file, 'utf8')) as Entry[]));
      return ok();
    },
  } as unknown as DeployIo;
  return { io, asked, logged, put, file: () => file };
}

describe('the files of a version, kept for the pages of the others', () => {
  it('are the ones whose name changes with what they hold', () => {
    for (const path of ['/_fudic/0.1.1-aa/core/signal.js', '/assets/font-a1.woff2', '/shop/assets/h/en/x-1.js', '/fudic-main-ab-cd.js', '/shop/fudic-main-ab.js']) expect(isHashed(path), path).toBe(true);
    for (const path of ['/', '/about.html', '/robots.txt', '/_fudic/fn/components/x/save', '/_fudic/error/404', '/assets/x-1.js.map', '/_headers', '/sitemap.xml']) expect(isHashed(path), path).toBe(false);
    expect(hashedFiles(join(assets('index.html', 'assets/b.css', 'assets/a.js', 'assets/a.js.map'), 'assets'))).toEqual(['/assets/a.js', '/assets/b.css']);
  });

  it('go up with their type and an end, in a namespace made the first time', async () => {
    const { io, asked, logged, put, file } = cloudflare([]);
    expect(await keepFiles(io, 'wrangler', assets('assets/a.js', 'assets/x.bin', 'index.html'), 'shop', NOW)).toBe('new');
    expect(asked).toEqual(['namespace list', 'namespace create', 'namespace list', 'key list', 'bulk put']);
    expect(put.map((entry) => [entry.key, Buffer.from(entry.value, 'base64').toString(), entry.metadata.type, entry.expiration_ttl])).toEqual([
      ['/assets/a.js', 'the bytes of assets/a.js', 'text/javascript', 30 * DAY],
      ['/assets/x.bin', 'the bytes of assets/x.bin', 'application/octet-stream', 30 * DAY],
    ]);
    expect(logged).toEqual(['  created KV namespace shop-files', '  kept 2 files for the pages of other versions']);
    expect(existsSync(file())).toBe(false);
  });

  it('go up once: again only when their end is near', async () => {
    const at = (days: number): number => NOW / 1000 + days * DAY;
    const keys = [{ name: '/assets/new.js', expiration: at(29) }, { name: '/assets/old.js', expiration: at(3) }, { name: '/assets/odd.js' }];
    const { io, asked, put } = cloudflare([{ id: 'one', title: 'shop-files' }], keys);
    expect(await keepFiles(io, 'wrangler', assets('assets/new.js', 'assets/old.js', 'assets/odd.js'), 'shop', NOW)).toBe('one');
    expect(put.map((entry) => entry.key)).toEqual(['/assets/odd.js', '/assets/old.js']);
    const all = cloudflare([{ id: 'one', title: 'shop-files' }], [{ name: '/assets/new.js', expiration: at(29) }]);
    await keepFiles(all.io, 'wrangler', assets('assets/new.js'), 'shop', NOW);
    expect(asked).toContain('bulk put');
    expect(all.asked).not.toContain('bulk put');
  });

  it('are left out, and it is said, when the namespace is not there', async () => {
    const { io, logged } = cloudflare([], [], false);
    expect(await keepFiles(io, 'wrangler', assets('assets/a.js'), 'shop')).toBeUndefined();
    expect(logged.at(-1)).toContain('the KV namespace "shop-files" was not created');
  });

  it('are bound beside the namespaces of the developer', () => {
    const mine = { binding: 'CACHE', id: 'c' };
    expect(withFiles({ kv_namespaces: [mine, { binding: 'FUDIC_FILES', id: 'before' }] }, 'now')).toEqual({ kv_namespaces: [mine, { binding: 'FUDIC_FILES', id: 'now' }] });
  });
});
