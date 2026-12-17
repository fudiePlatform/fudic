/** `fudic preview` of a group: the prepared folder, served by its own `serve.mjs`, as it will be once published. */

import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import type { DeployIo, Prepared, RunningPreview } from '@fudic/deploy';

/** A `FUDIC_SECRET` for a preview: it signs the CSRF token. */
export const randomSecret = (): string => randomBytes(32).toString('base64url');

/** Resolves with `url` once something answers there; rejects when `exited` settles first. */
export async function answering(url: string, exited: Promise<number>, wait = 100): Promise<string> {
  let gone = false;
  void exited.then(() => {
    gone = true;
  });
  for (;;) {
    if (gone) throw new Error('the server stopped before it answered');
    try {
      await fetch(url, { method: 'HEAD' });
      return url;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

export function previewUnit(prepared: Prepared, port: number, io: DeployIo): RunningPreview {
  const running = io.start(process.execPath, [join(prepared.dir, 'serve.mjs')], {
    cwd: prepared.dir,
    // Served over http, as fudic preview serves on Node: cookies without `Secure`.
    env: { PORT: String(port), FUDIC_SECRET: randomSecret(), FUDIC_SECURE_COOKIES: 'false' },
    line: io.log,
  });
  return {
    ready: answering(`http://127.0.0.1:${port}/`, running.exited),
    close: async () => {
      await running.stop();
    },
  };
}
