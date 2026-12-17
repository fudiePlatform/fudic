/**
 * `fudic preview` of a group (SDD-92 §4.9): `wrangler dev` with what was prepared, as Cloudflare
 * would serve it — its files first, the Worker for the rest, R2 simulated.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { DeployIo, Prepared, RunningPreview } from '@fudic/deploy';
import { wranglerFileOf } from '../wrangler-file.js';
import { WRANGLER_ENV, wranglerBin } from './wrangler.js';

/** 32 random bytes, base64url: a `FUDIC_SECRET` for a preview that has none. */
export function randomSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/u, '');
}

/**
 * `.dev.vars` beside the prepared `wrangler.json`: the developer's, beside their Wrangler file; a
 * `FUDIC_SECRET` when it has none — the CSRF token is signed with it; and, unless it says
 * otherwise, cookies without `Secure`: the preview is served over http, as on Node.
 */
export function devVars(prepared: Prepared): string {
  const file = wranglerFileOf(prepared.unit.apps[0]!.root);
  const own = file === undefined ? undefined : join(dirname(file), '.dev.vars');
  const text = own !== undefined && existsSync(own) ? readFileSync(own, 'utf8') : '';
  let lines = text === '' || text.endsWith('\n') ? text : `${text}\n`;
  if (!/^FUDIC_SECRET\s*=/mu.test(lines)) lines += `FUDIC_SECRET=${randomSecret()}\n`;
  if (!/^FUDIC_SECURE_COOKIES\s*=/mu.test(lines)) lines += 'FUDIC_SECURE_COOKIES=false\n';
  return lines;
}

/** Resolves once something answers on `port`; rejects when `exited` settles first. */
async function answering(port: number, exited: Promise<number>): Promise<string> {
  const url = `http://127.0.0.1:${port}/`;
  let gone = false;
  void exited.then(() => {
    gone = true;
  });
  for (;;) {
    if (gone) throw new Error('wrangler dev stopped before it answered');
    try {
      await fetch(url, { method: 'HEAD' });
      return url;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

export function previewUnit(prepared: Prepared, port: number, io: DeployIo): RunningPreview {
  writeFileSync(join(prepared.dir, '.dev.vars'), devVars(prepared));
  const bin = wranglerBin(prepared.unit.apps[0]!.root)!;
  const args = [bin, 'dev', '--config', join(prepared.dir, 'wrangler.json'), '--port', String(port), '--ip', '127.0.0.1', '--show-interactive-dev-session=false'];
  const running = io.start(process.execPath, args, { cwd: prepared.dir, env: WRANGLER_ENV, line: io.log });
  return {
    ready: answering(port, running.exited),
    close: async () => {
      await running.stop();
    },
  };
}
