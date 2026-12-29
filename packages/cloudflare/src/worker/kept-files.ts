/**
 * A file of another version of the Worker. While a deploy spreads, a page of the new version may ask
 * a server that still has the old one, and a page open since before asks for files the new one no
 * longer has. Neither version serves them as files, so the request comes here.
 */

import { isHashed } from '../hashed.js';

/** What `FUDIC_FILES` is: a KV namespace. */
export interface KvNamespaceLike {
  getWithMetadata(key: string, type: 'stream'): Promise<{ readonly value: ReadableStream | null; readonly metadata: unknown }>;
}

/** The file `request` asks for, as Cloudflare would serve it; `null` when it is not kept. */
export async function keptFile(kept: KvNamespaceLike, request: Request): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  if ((request.method !== 'GET' && request.method !== 'HEAD') || !isHashed(path)) return null;
  // A namespace that fails is one without the file: the request goes on to its 404.
  const found = await kept.getWithMetadata(path, 'stream').catch(() => null);
  if (found === null || found.value === null) return null;
  return new Response(request.method === 'HEAD' ? null : found.value, {
    headers: {
      'content-type': (found.metadata as { readonly type: string }).type,
      'cache-control': 'public, max-age=31536000, immutable',
      'cross-origin-resource-policy': 'same-origin',
      'x-content-type-options': 'nosniff',
    },
  });
}
