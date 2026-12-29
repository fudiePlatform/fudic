/** A file another version of the Worker had, given by this one: in `workerd`, with its KV. */

import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { createWorker, type KvNamespaceLike } from '../../src/worker/index.js';

const kept = env['FUDIC_FILES'] as KvNamespaceLike & { put(key: string, value: string, options: { metadata: unknown }): Promise<void> };
const PATH = '/_fudic/0.1.1-old/core/signal.js';

describe('a file this version does not have', () => {
  const ask = (path: string, init?: RequestInit, files: KvNamespaceLike = kept): Promise<Response> =>
    createWorker([], { FUDIC_FILES: files }).fetch(new Request(`https://shop.test${path}`, init));

  it('is given as Cloudflare would, when it is kept', async () => {
    await kept.put(PATH, 'export {};', { metadata: { type: 'text/javascript' } });
    const answer = await ask(PATH);
    expect(answer.status).toBe(200);
    expect(await answer.text()).toBe('export {};');
    expect(Object.fromEntries(answer.headers)).toMatchObject({
      'content-type': 'text/javascript',
      'cache-control': 'public, max-age=31536000, immutable',
      'cross-origin-resource-policy': 'same-origin',
      'x-content-type-options': 'nosniff',
    });
    const head = await ask(PATH, { method: 'HEAD' });
    expect([head.status, await head.text()]).toEqual([200, '']);
  });

  it('goes on to its 404 when it is not, when it is no file with a hash, or when KV fails', async () => {
    const broken: KvNamespaceLike = { getWithMetadata: () => Promise.reject(new Error('over the limit')) };
    const asked: string[] = [];
    const spy: KvNamespaceLike = {
      getWithMetadata: async (key) => {
        asked.push(key);
        return { value: null, metadata: null };
      },
    };
    expect((await ask('/_fudic/0.1.1-old/core/none.js')).status).toBe(404);
    expect((await ask(PATH, {}, broken)).status).toBe(404);
    for (const [path, init] of [['/about', {}], [PATH, { method: 'POST' }]] as const) expect((await ask(path, init, spy)).status).toBe(404);
    expect(asked).toEqual([]);
    expect((await createWorker([], {}).fetch(new Request(`https://shop.test${PATH}`))).status).toBe(404);
  });
});
